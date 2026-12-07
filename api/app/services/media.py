"""
Our own copies of catalogue images: book covers (Open Library, Google, NYT)
and film posters (OMDb's, on Amazon), kept in the public media bucket and
served from MEDIA_PUBLIC_URL, so pages don't load images from the providers.

Copied when a book or film is saved (copy_soon, in the background, so the
save isn't slowed down), with a daily sweep (services/jobs.py) retrying the
few copies that failed; or all at once with `python -m scripts.mirror_media`.

The provider URLs stay in books.covers / films.poster_url, untouched by
this: they're what merging sources and OMDb refreshes write. `media` records
which URL was copied, under which keys. The API (schemas BookRead/FilmRead)
hands out our copy while it's a copy of the current URL; if a provider
changes its image, the old copy is ignored and the sweep copies the new one.
Covers people uploaded themselves are in our own storage already and are
left alone.
"""

import asyncio
import hashlib
import re
from datetime import datetime, timedelta

import httpx
from sqlalchemy import func, literal_column, or_, text
from sqlalchemy.orm.attributes import flag_modified
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.config import settings
from app.db import engine
from app.models.book import Book
from app.models.film import Film
from app.services import storage

TIMEOUT = 20.0
PARALLEL = 6
RETRY_AFTER = timedelta(days=1)  # after a failed copy
MIN_BYTES = 1000  # Open Library answers a missing cover with a tiny blank image
POSTER_WIDTH = 600
_AMAZON_SIZE = re.compile(r"\._V1_[^/]*\.jpg$")
_EXT = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif"}


def _log(msg: str) -> None:
    print(f"[media] {msg}", flush=True)


# ── Reading: which URL to hand out ───────────────────────────────────────────


def cover_origin(covers: list[dict] | None) -> str | None:
    """The provider URL a book's cover copy is made from (its largest)."""
    c = (covers or [{}])[0] or {}
    url = c.get("large") or c.get("medium") or c.get("small")
    return url if isinstance(url, str) and url.startswith("http") else None


def covers_for(covers: list[dict] | None, media: dict | None) -> list[dict] | None:
    """The covers to show: our copy when it's of the current cover, else as is."""
    m = (media or {}).get("cover") or {}
    if not (storage.media_configured() and m.get("l") and m.get("from") and m["from"] == cover_origin(covers)):
        return covers
    medium, large = storage.media_url(m.get("m") or m["l"]), storage.media_url(m["l"])
    return [{"small": medium, "medium": medium, "large": large}, *(covers or [])[1:]]


def poster_for(poster_url: str | None, media: dict | None) -> str | None:
    m = (media or {}).get("poster") or {}
    if storage.media_configured() and m.get("key") and poster_url and m.get("from") == poster_url:
        return storage.media_url(m["key"])
    return poster_url


class Swapped:
    """An ORM row seen with some attributes replaced, for the read schemas:
    they validate from attributes, and changing the row itself would write
    our URLs into the provider columns."""

    def __init__(self, row, **over):
        self._row, self._over = row, over

    def __getattr__(self, name):
        over = self.__dict__["_over"]
        return over[name] if name in over else getattr(self.__dict__["_row"], name)


def for_read(row):
    """A Book or Film as the API shows it: images from our copies when there are."""
    media = getattr(row, "media", None)
    if not media or not storage.media_configured():
        return row
    if isinstance(row, Book):
        return Swapped(row, covers=covers_for(row.covers, media))
    if isinstance(row, Film):
        return Swapped(row, poster_url=poster_for(row.poster_url, media))
    return row


# ── Copying ──────────────────────────────────────────────────────────────────


def _key(prefix: str, origin: str, suffix: str, content_type: str) -> str:
    """A key that changes when the source does, so copies can be cached forever."""
    h = hashlib.sha1(origin.encode()).hexdigest()[:10]
    return f"{prefix}/{h}{suffix}.{_EXT.get(content_type, 'jpg')}"


async def _download(client: httpx.AsyncClient, url: str) -> tuple[bytes, str] | None:
    try:
        r = await client.get(url)
    except httpx.HTTPError:
        return None
    ctype = r.headers.get("content-type", "").split(";")[0].strip()
    if r.status_code != 200 or not ctype.startswith("image/") or len(r.content) < MIN_BYTES:
        return None
    return r.content, ctype


async def _store(key: str, data: bytes, ctype: str) -> None:
    await asyncio.to_thread(storage.put_media, key, data, ctype)


async def copy_cover(client: httpx.AsyncClient, book: Book) -> bool:
    """Copy a book's current cover (large, and medium when it's a separate
    image). Records the outcome in book.media; the caller commits."""
    origin = cover_origin(book.covers)
    if not origin:
        return False
    c = book.covers[0]
    large = await _download(client, origin)
    if large is None:
        book.media = {**book.media, "cover": {"from": origin, "failed": datetime.utcnow().isoformat(timespec="seconds")}}
        return False
    prefix = f"covers/{book.id}"
    entry = {"from": origin, "l": _key(prefix, origin, "-l", large[1])}
    await _store(entry["l"], *large)
    medium_url = c.get("medium")
    if medium_url and medium_url != origin:
        medium = await _download(client, medium_url)
        if medium is not None:
            entry["m"] = _key(prefix, origin, "-m", medium[1])
            await _store(entry["m"], *medium)
    book.media = {**book.media, "cover": entry}
    return True


async def copy_poster(client: httpx.AsyncClient, film: Film) -> bool:
    """Copy a film's poster at POSTER_WIDTH (Amazon resizes on request: the
    size is part of the file name), or as OMDb has it."""
    origin = film.poster_url
    if not origin:
        return False
    sized = _AMAZON_SIZE.sub(f"._V1_QL80_UX{POSTER_WIDTH}_.jpg", origin)
    got = await _download(client, sized) if sized != origin else None
    got = got or await _download(client, origin)
    if got is None:
        film.media = {**film.media, "poster": {"from": origin, "failed": datetime.utcnow().isoformat(timespec="seconds")}}
        return False
    key = _key(f"posters/{film.imdb_id}", origin, "", got[1])
    await _store(key, *got)
    film.media = {**film.media, "poster": {"from": origin, "key": key}}
    return True


# ── On save ──────────────────────────────────────────────────────────────────

_pending: set[tuple[str, object]] = set()
_tasks: set[asyncio.Task] = set()  # held so they aren't garbage-collected mid-run
_sem: asyncio.Semaphore | None = None


def _client() -> httpx.AsyncClient:
    headers = {"User-Agent": f"Dora/0.1 (+mailto:{settings.CONTACT_EMAIL})"}
    return httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=True, headers=headers)


def _needs_copy(row) -> bool:
    if isinstance(row, Book):
        if row.cover_s3_key:  # their own upload, in our storage already
            return False
        origin, m = cover_origin(row.covers), (row.media or {}).get("cover") or {}
        return bool(origin) and not (m.get("from") == origin and m.get("l"))
    origin, m = row.poster_url, (row.media or {}).get("poster") or {}
    return bool(origin) and not (m.get("from") == origin and m.get("key"))


async def _copy_one(Model, row_id) -> None:
    global _sem
    _sem = _sem or asyncio.Semaphore(PARALLEL)
    async with _sem:
        async with AsyncSession(engine) as session:
            row = await session.get(Model, row_id)
            if row is None or not _needs_copy(row):
                return
            async with _client() as client:
                await (copy_cover if Model is Book else copy_poster)(client, row)
            flag_modified(row, "media")
            session.add(row)
            await session.commit()


def copy_soon(row) -> None:
    """Copy a just-saved book's cover or film's poster to our bucket, in the
    background. Call after the commit; does nothing when it's copied already.
    A failed copy is left for the daily sweep."""
    if not storage.media_configured() or not _needs_copy(row):
        return
    Model = Book if isinstance(row, Book) else Film
    key = (Model.__name__, row.id)
    if key in _pending:
        return
    _pending.add(key)

    async def run():
        try:
            await _copy_one(Model, key[1])
        except Exception as exc:
            _log(f"{key[0]} {key[1]}: {exc!r}")
        finally:
            _pending.discard(key)

    task = asyncio.get_running_loop().create_task(run())
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)


# ── The sweep ────────────────────────────────────────────────────────────────


def _due(field: str, current):
    """SQL: no copy of the current image yet, and no failed try in the last day."""
    retry = (datetime.utcnow() - RETRY_AFTER).isoformat(timespec="seconds")
    copied_from = literal_column(f"media->'{field}'->>'from'")
    failed = literal_column(f"media->'{field}'->>'failed'")
    return (
        func.coalesce(copied_from, "") != func.coalesce(current, ""),
        or_(failed.is_(None), failed < retry, copied_from != current),
    )


async def sweep(limit: int = 200) -> dict:
    """Copy up to `limit` covers and `limit` posters that need it."""
    if not storage.media_configured():
        return {"covers": 0, "posters": 0}
    done = {"covers": 0, "posters": 0}
    sem = asyncio.Semaphore(PARALLEL)
    async with _client() as client:
        for Model, field, current, copy, name in (
            (Book, "cover", literal_column("coalesce(covers->0->>'large', covers->0->>'medium', covers->0->>'small')"), copy_cover, "covers"),
            (Film, "poster", Film.poster_url, copy_poster, "posters"),
        ):
            async with AsyncSession(engine) as session:
                q = select(Model).where(current.is_not(None), *_due(field, current)).limit(limit)
                if Model is Book:  # their own uploads live in our storage already
                    q = q.where(Book.cover_s3_key.is_(None))
                rows = (await session.exec(q)).all()

                async def one(row):
                    async with sem:
                        try:
                            return await copy(client, row)
                        except Exception as exc:  # storage hiccup: try again next sweep
                            _log(f"{name}: {exc!r}")
                            return False

                results = await asyncio.gather(*(one(r) for r in rows))
                for row in rows:
                    flag_modified(row, "media")
                    session.add(row)
                await session.commit()
                done[name] = sum(results)
    if done["covers"] or done["posters"]:
        _log(f"copied {done['covers']} covers, {done['posters']} posters")
    return done
