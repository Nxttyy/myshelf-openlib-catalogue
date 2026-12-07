"""
Growing the catalogue in the background, so the swipe deck (services/
picks.py) has more than what people happened to add. Run by services/jobs.py;
each function here is one job, safe to run again at any time.

Films: IMDb publishes its whole catalogue as daily dumps. Once a month the
movies with enough votes are ranked into a short ID list kept in object
storage (harvest/imdb-ranked.json, a few hundred KB), and every hour a few
of them are fetched from OMDb into `films`, within a daily budget of the
key's quota. Only movies with a poster are kept: a card needs its art.

Books: every hour, a page of the most read works on one subject from a
rotation (Open Library search), the new ones with covers saved with their
description; and once a day the New York Times best sellers, when there's a
key. Both go through the catalogue like any book someone adds.

Also: trailers looked up for films that have never been checked, and genres
worked out for books saved before the genres column.

What the jobs remember between runs (cursor into the IMDb list, the day's
OMDb spend, where each subject's paging is) is a small JSON next to the
list, harvest/state-<database>.json. Without object storage the film harvest is off and
the book harvest keeps its place in memory only.
"""

import asyncio
import hashlib
import json
import math
import zlib
from datetime import datetime, timedelta

import httpx
from sqlalchemy import cast, func
from sqlalchemy.engine import make_url
from sqlalchemy.dialects.postgresql import JSONB
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.config import settings
from app.db import engine
from app.models.book import Book
from app.models.film import Film
from app.services import catalogue, imdb_video, omdb, storage
from app.services.genres import genres_from
from app.services.sources import ProviderError, nyt, openlibrary

LIST_KEY = "harvest/imdb-ranked.json"
# One state per database: a dev machine sharing production's bucket must not
# move production's cursor. (The list itself is the same for everyone.)
_DB = make_url(settings.DATABASE_URL)
STATE_KEY = f"harvest/state-{hashlib.sha1(f'{_DB.host}:{_DB.port}/{_DB.database}'.encode()).hexdigest()[:10]}.json"
IMDB_RATINGS = "https://datasets.imdbws.com/title.ratings.tsv.gz"
IMDB_BASICS = "https://datasets.imdbws.com/title.basics.tsv.gz"
LIST_MAX_AGE = timedelta(days=30)
MIN_VOTES = 20_000  # ~10k movies: enough for a year of hydrating
RUNS_PER_DAY = 24  # the hourly jobs

# The book rotation: one subject a run, most read first, paging deeper each
# time round. Open Library subject names, as its search matches them.
SUBJECTS = [
    "fantasy", "science fiction", "mystery and detective stories", "thriller", "romance", "horror",
    "historical fiction", "literary fiction", "classic literature", "short stories", "poetry", "drama",
    "biography", "autobiography", "history", "philosophy", "psychology", "science", "politics",
    "economics", "business", "self-help", "travel", "humor", "young adult fiction", "graphic novels",
    "crime", "adventure", "war", "religion", "art", "music", "cooking", "nature", "essays",
    "african literature", "japanese literature", "russian literature", "french literature",
    "latin american literature", "magical realism", "dystopias", "space opera", "true crime",
]
BOOK_PAGE = 30
BOOK_MAX_OFFSET = 1000  # past this a subject's works are obscure: start it over
OL_PAUSE = 1.0  # seconds between Open Library requests, per their etiquette

_memory_state: dict = {}


def _log(msg: str) -> None:
    print(f"[harvest] {msg}", flush=True)


# ── State ────────────────────────────────────────────────────────────────────


async def _load_state() -> dict:
    if not storage.storage_configured():
        return _memory_state
    raw = await asyncio.to_thread(storage.get_bytes, STATE_KEY)
    try:
        return json.loads(raw) if raw else {}
    except ValueError:
        return {}


async def _save_state(state: dict) -> None:
    if not storage.storage_configured():
        _memory_state.clear()
        _memory_state.update(state)
        return
    data = json.dumps(state, separators=(",", ":")).encode()
    await asyncio.to_thread(storage.put_bytes, STATE_KEY, data, "application/json")


def _per_run(per_day: int) -> int:
    return max(1, math.ceil(per_day / RUNS_PER_DAY))


# ── The IMDb list ────────────────────────────────────────────────────────────


def _tsv_lines(url: str):
    """Lines of a gzipped TSV, streamed: never all in memory, never on disk."""
    inflate = zlib.decompressobj(wbits=31)
    tail = b""
    with httpx.stream("GET", url, timeout=120.0, follow_redirects=True) as r:
        r.raise_for_status()
        for chunk in r.iter_bytes(1 << 20):
            lines = (tail + inflate.decompress(chunk)).split(b"\n")
            tail = lines.pop()
            for line in lines:
                yield line.decode("utf-8", "replace")
    tail += inflate.flush()
    if tail:
        yield tail.decode("utf-8", "replace")


def build_imdb_list() -> list[str]:
    """Movies with MIN_VOTES votes or more, most voted first, taking turns
    by decade so the first hydrated aren't all from the last twenty years.
    Blocking (a minute or so of download and parsing): run it in a thread."""
    votes: dict[str, int] = {}
    for i, line in enumerate(_tsv_lines(IMDB_RATINGS)):
        if i == 0:
            continue
        parts = line.split("\t")
        if len(parts) == 3 and parts[2].isdigit() and int(parts[2]) >= MIN_VOTES:
            votes[parts[0]] = int(parts[2])
    decades: dict[str, list[tuple[int, str]]] = {}
    for i, line in enumerate(_tsv_lines(IMDB_BASICS)):
        if i == 0:
            continue
        parts = line.split("\t", 6)
        if len(parts) < 6 or parts[0] not in votes or parts[1] != "movie" or parts[4] != "0":
            continue
        decade = parts[5][:3] if parts[5][:3].isdigit() else "?"
        decades.setdefault(decade, []).append((votes[parts[0]], parts[0]))
    queues = [sorted(v, reverse=True) for _, v in sorted(decades.items(), reverse=True)]
    ranked: list[str] = []
    for i in range(max((len(q) for q in queues), default=0)):
        ranked += [q[i][1] for q in queues if i < len(q)]
    return ranked


async def refresh_imdb_list(force: bool = False) -> None:
    """Rebuild the ranked list when it's missing or a month old."""
    if not storage.storage_configured():
        return
    head = await asyncio.to_thread(storage.head_object, LIST_KEY)
    if head and not force:
        age = datetime.now(head["LastModified"].tzinfo) - head["LastModified"]
        if age < LIST_MAX_AGE:
            return
    _log("building the IMDb list")
    ids = await asyncio.to_thread(build_imdb_list)
    if len(ids) < 1000:  # a broken download, not a real list: keep the old one
        _log(f"IMDb list came out with {len(ids)} movies, keeping the old one")
        return
    data = json.dumps({"built_at": datetime.utcnow().isoformat(timespec="seconds"), "ids": ids}).encode()
    await asyncio.to_thread(storage.put_bytes, LIST_KEY, data, "application/json")
    state = await _load_state()
    state["films"] = {**state.get("films", {}), "cursor": 0}
    await _save_state(state)
    _log(f"IMDb list: {len(ids)} movies")


# ── Films ────────────────────────────────────────────────────────────────────


async def harvest_films() -> int:
    """Fetch the next few listed movies we don't have. Returns how many were kept."""
    if not (storage.storage_configured() and omdb.omdb_configured()):
        return 0
    raw = await asyncio.to_thread(storage.get_bytes, LIST_KEY)
    if not raw:
        return 0
    ids: list[str] = json.loads(raw)["ids"]
    state = await _load_state()
    fs = state.setdefault("films", {})
    today = datetime.utcnow().date().isoformat()
    if fs.get("day") != today:
        fs["day"], fs["spent"] = today, 0
    budget = min(_per_run(settings.HARVEST_FILMS_PER_DAY), settings.HARVEST_FILMS_PER_DAY - fs["spent"])
    cursor, kept = fs.get("cursor", 0), 0
    skip = set(fs.get("skip", []))
    async with AsyncSession(engine) as session:
        while budget > 0 and cursor < len(ids):
            batch = [i for i in ids[cursor:cursor + 50] if i not in skip]
            held = set((await session.exec(select(Film.imdb_id).where(Film.imdb_id.in_(batch)))).all()) if batch else set()
            for imdb_id in ids[cursor:cursor + 50]:
                cursor += 1
                if imdb_id in held or imdb_id in skip:
                    continue
                if budget <= 0:
                    cursor -= 1
                    break
                budget -= 1
                fs["spent"] += 1
                try:
                    data = await omdb.fetch_film(imdb_id)
                except omdb.OmdbNotFound:
                    skip.add(imdb_id)
                    continue
                except omdb.OmdbUnavailable as exc:  # quota used up, or OMDb down: try next hour
                    _log(f"OMDb: {exc}")
                    budget = 0
                    cursor -= 1
                    break
                if data.get("Type") != "movie" or omdb._na(data.get("Poster")) is None:
                    skip.add(imdb_id)
                    continue
                await omdb.persist_film(session, data)
                kept += 1
    fs["cursor"], fs["skip"] = cursor, sorted(skip)
    await _save_state(state)
    if kept:
        _log(f"films: +{kept} (list position {cursor}/{len(ids)}, {fs['spent']} OMDb requests today)")
    return kept


async def prefetch_videos(limit: int = 30) -> int:
    """Look up trailers for films never checked, so the deck knows which have one."""
    n = 0
    async with AsyncSession(engine) as session:
        ids = (await session.exec(
            select(Film.id).where(Film.videos == cast({}, JSONB)).order_by(Film.created_at.desc()).limit(limit)
        )).all()
        for film_id in ids:  # one at a time: each check commits, which expires loaded rows
            await imdb_video.videos_for(session, await session.get(Film, film_id))
            n += 1
            await asyncio.sleep(1)
    return n


# ── Books ────────────────────────────────────────────────────────────────────


async def harvest_books() -> int:
    """Save the next few most read works with covers on the rotation's
    subjects. Returns how many books were new."""
    state = await _load_state()
    bs = state.setdefault("books", {})
    offsets: dict = bs.setdefault("offsets", {})
    budget, added, pages = _per_run(settings.HARVEST_BOOKS_PER_DAY), 0, 0
    async with AsyncSession(engine) as session:
        while added < budget and pages < 3:
            subject = SUBJECTS[bs.get("next", 0) % len(SUBJECTS)]
            offset = offsets.get(subject, 0)
            pages += 1
            try:
                records = await openlibrary.subject_works(subject, offset, BOOK_PAGE)
            except ProviderError as exc:
                _log(f"Open Library: {exc}")
                break
            await asyncio.sleep(OL_PAUSE)
            offsets[subject] = 0 if (not records or offset + BOOK_PAGE >= BOOK_MAX_OFFSET) else offset + BOOK_PAGE
            bs["next"] = bs.get("next", 0) + 1
            for record in records:
                if added >= budget:
                    break
                doc = record.payload
                if not doc.get("cover_i") or not doc.get("author_name"):
                    continue
                fields = catalogue.normalize(record.provider, record.kind, doc)
                if await catalogue.find_book_by_identifiers(session, catalogue._match_pairs(record, fields)):
                    continue
                try:
                    doc["description"] = await openlibrary.work_description(record.external_id)
                except ProviderError:
                    pass
                await asyncio.sleep(OL_PAUSE)
                await catalogue.save_records(session, [record])
                added += 1
    await _save_state(state)
    if added:
        _log(f"books: +{added}")
    return added


async def harvest_nyt() -> int:
    """This week's NYT best sellers we don't hold yet, with each one's Open
    Library / Google records where they have it."""
    if not nyt.configured():
        return 0
    try:
        entries = await nyt.best_sellers()
    except ProviderError as exc:
        _log(f"NYT: {exc}")
        return 0
    added = 0
    async with AsyncSession(engine) as session:
        for entry in entries:
            if await catalogue.find_book_by_isbn(session, entry.external_id):
                continue
            try:
                records = await catalogue.lookup_isbn(entry.external_id)
            except (catalogue.BookNotFound, catalogue.CatalogueUnavailable):
                records = []
            await catalogue.save_records(session, [*records, entry])
            added += 1
            await asyncio.sleep(OL_PAUSE)
    if added:
        _log(f"NYT: +{added}")
    return added


async def backfill_genres(batch: int = 500) -> int:
    """Work out genres for books saved before the column (genres IS NULL)."""
    n = 0
    async with AsyncSession(engine) as session:
        while True:
            books = (await session.exec(select(Book).where(Book.genres.is_(None)).limit(batch))).all()
            if not books:
                break
            for b in books:
                b.genres = genres_from(b.subjects)
                session.add(b)
            await session.commit()
            n += len(books)
    return n


async def counts() -> dict:
    """How big the pool is, for the logs."""
    async with AsyncSession(engine) as session:
        films = (await session.exec(select(func.count()).select_from(Film))).one()
        books = (await session.exec(select(func.count()).select_from(Book))).one()
    return {"films": films, "books": books}
