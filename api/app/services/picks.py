"""
The swipe deck on Explore (folio/pick.jsx PickDeck): a pool of films or
books the person doesn't have, drawn from our own catalogue, each with the
tags the deck matches on. The deck itself orders the cards as you swipe
(right: close to this one, left: far from it), so this only picks the pool
and puts the likeliest first.

The catalogue grows in the background (services/harvest.py), so candidates
are sampled: a few hundred sharing a genre the person has most of, and some
from anywhere. No model, no LLM: a candidate scores by how much its tags and makers overlap
what the person owns (weighted like services/taste.py: loved and finished
count more), plus a little for being well rated. A slice of the pool is
random so the deck never only shows more of the same.

Left swipes are kept in users.rec_state["passed"] and never come back; right
swipes go to the watchlist / wishlist and "already seen" goes to the library,
so both leave the pool through their user_films / user_books row.
"""

import random
import re
from collections import Counter
from typing import Literal
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.dialects.postgresql import array
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models.book import Book
from app.models.film import Film
from app.models.user import User
from app.models.user_book import UserBook
from app.models.user_film import UserFilm
from app.services import lists
from app.services.lists import owned

Kind = Literal["books", "films"]

POOL = 40  # cards per deck
RANDOM_SHARE = 0.3  # of the pool, drawn at random from the rest
CANDIDATES = 400  # near their taste, read before scoring (+ half as many from anywhere)
GENRES_NEAR = 6  # their most shelved genres, for the "near" candidates
PASSED_KEEP = 2000  # per kind; the oldest passes are forgotten
STATUS_WEIGHT = {"read": 1.0, "reading": 0.8, "unread": 0.4}

# Subjects that say nothing about a book: shelving and format noise.
_NOISE = re.compile(
    r"^(fiction|general|accessible book|protected daisy|in library|large type books|"
    r"lending library|overdrive|nyt:.*|series:.*|reading level.*|open library.*|"
    r"new york times .*|translations? .*|english .*|american .*)$"
)

_DECADE = re.compile(r"^d\d{4}$")


def _decade(year) -> str | None:
    m = re.search(r"\b(1[89]\d\d|20\d\d)\b", str(year or ""))
    return f"d{int(m.group(1)) // 10 * 10}" if m else None


def film_tags(f: Film) -> list[str]:
    """Genres, the decade ("d1990") and "world" for films made outside the US,
    as the design's deck tags them."""
    tags = [g.strip().lower() for g in f.genres or [] if g and g.strip()]
    if d := _decade(f.year):
        tags.append(d)
    country = (f.country or "").split(",")[0].strip()
    if country and country != "United States":
        tags.append("world")
    return tags


def book_tags(b: Book) -> list[str]:
    """The book's genres (services/genres.py), the words two books most often
    share, then its own subjects, cleaned: lower case, short, no shelving noise."""
    out: list[str] = list(b.genres or [])
    for s in b.subjects or []:
        name = (s.get("name") if isinstance(s, dict) else str(s or "")).strip().lower()
        name = re.sub(r"\s*\(.*?\)\s*", " ", name).strip()
        if not name or len(name) > 24 or "," in name or "--" in name or "/" in name or _NOISE.match(name):
            continue
        if name not in out:
            out.append(name)
        if len(out) >= 10:
            break
    return out


def film_makers(f: Film) -> list[str]:
    return [n.strip() for n in (f.director or "").split(",") if n.strip()]


def book_makers(b: Book) -> list[str]:
    return [a["name"] for a in b.authors or [] if isinstance(a, dict) and a.get("name")]


def passed(user: User, kind: Kind) -> list[str]:
    return list(((user.rec_state or {}).get("passed") or {}).get(kind) or [])


async def set_passed(session: AsyncSession, user: User, kind: Kind, item_id: UUID, on: bool) -> None:
    ids = [i for i in passed(user, kind) if i != str(item_id)]
    if on:
        ids = (ids + [str(item_id)])[-PASSED_KEEP:]
    state = dict(user.rec_state or {})
    state["passed"] = {**(state.get("passed") or {}), kind: ids}
    user.rec_state = state  # a new dict, so the JSONB column is marked dirty
    session.add(user)
    await session.commit()


async def mark_seen(session: AsyncSession, user: User, kind: Kind, item_id: UUID):
    """Swiped up, "already seen / read": into the library as watched / read."""
    entry = await lists.entry_for(session, kind, user.id, item_id)
    if entry is None:
        fk = {"book_id": item_id} if kind == "books" else {"film_id": item_id}
        entry = (UserBook if kind == "books" else UserFilm)(user_id=user.id, is_public=True, **fk)
    else:
        lists.take_off_list(entry)
    entry.status = "read"
    session.add(entry)
    await session.commit()


async def unmark_seen(session: AsyncSession, user: User, kind: Kind, item_id: UUID) -> None:
    """Undo of a swipe up: the deck only shows what isn't yours, so the row
    it made is the whole of it."""
    entry = await lists.entry_for(session, kind, user.id, item_id)
    if entry is not None and entry.listed is None:
        await session.delete(entry)
        await session.commit()


async def deck(session: AsyncSession, user: User, kind: Kind) -> list[dict]:
    """The pool: [{"item": Film | Book, "tags": [...], "shelf": [titles by
    the same maker that the person owns]}], likeliest first."""
    if kind == "films":
        Item, Entry, fk, tags_of, makers_of = Film, UserFilm, UserFilm.film_id, film_tags, film_makers
    else:
        Item, Entry, fk, tags_of, makers_of = Book, UserBook, UserBook.book_id, book_tags, book_makers

    # What they have, with how much each counts.
    mine = (await session.exec(
        select(Item, Entry.status).join(Entry, fk == Item.id)
        .where(Entry.user_id == user.id, owned(Entry))
    )).all()
    tag_w: Counter = Counter()
    maker_w: Counter = Counter()
    by_maker: dict[str, list[str]] = {}
    for it, status in mine:
        w = STATUS_WEIGHT.get(status, 0.4)
        for t in tags_of(it):
            if not _DECADE.match(t):  # decades say little about taste alone
                tag_w[t] += w
        for m in makers_of(it):
            maker_w[m] += w
            by_maker.setdefault(m, []).append(it.title)

    # Candidates: not theirs in any way (shelf, list), not passed, with art.
    # Some near their taste (sharing a genre they have most of), some from
    # anywhere, so a big catalogue is sampled, not read whole.
    has_entry = select(fk).where(Entry.user_id == user.id)
    q = select(Item).where(Item.id.not_in(has_entry))
    skip = passed(user, kind)
    if skip:
        q = q.where(Item.id.not_in([UUID(i) for i in skip]))
    if kind == "films":
        q = q.where(Film.type == "movie", Film.poster_url.is_not(None))
        popular = Film.imdb_votes.desc().nulls_last()
    else:
        q = q.where(func.jsonb_array_length(Book.covers) > 0)
        popular = func.random()  # no popularity for books yet
    top = [g for g, _ in Counter(g for it, _ in mine for g in it.genres or []).most_common(GENRES_NEAR)]
    near = (await session.exec(
        q.where(Item.genres.op("?|")(array(top))).order_by(popular).limit(CANDIDATES)
    )).all() if top else (await session.exec(q.order_by(popular).limit(CANDIDATES))).all()
    anywhere = (await session.exec(q.order_by(func.random()).limit(CANDIDATES // 2))).all()
    cands = list({it.id: it for it in [*near, *anywhere]}.values())

    total_t = sum(tag_w.values()) or 1.0
    total_m = sum(maker_w.values()) or 1.0

    def score(it) -> float:
        tags = tags_of(it)
        s = sum(tag_w[t] for t in tags) / total_t + 0.5 * sum(maker_w[m] for m in makers_of(it)) / total_m
        if kind == "films" and it.imdb_rating:
            s += 0.02 * max(0.0, it.imdb_rating - 6)
        return s

    # The catalogue holds some books twice (two editions, two providers).
    seen_keys: set[tuple] = set()
    ranked = []
    for it in sorted(cands, key=score, reverse=True):
        key = (re.sub(r"\W+", " ", it.title.lower()).strip(), tuple(makers_of(it)[:1]))
        if key not in seen_keys:
            seen_keys.add(key)
            ranked.append(it)
    n_top = round(POOL * (1 - RANDOM_SHARE))
    top, rest = ranked[:n_top], ranked[n_top:]
    pool = top + random.sample(rest, min(len(rest), POOL - len(top)))
    if not mine:  # nothing to go on yet: a fair shuffle of the well known
        random.shuffle(pool)

    return [
        {
            "item": it,
            "tags": tags_of(it),
            "shelf": sorted({t for m in makers_of(it) for t in by_maker.get(m, [])}),
            # False only when IMDb was asked and has no videos for it.
            "trailer": kind == "films" and not ((it.videos or {}).get("checked_at") and not (it.videos or {}).get("items")),
        }
        for it in pool
    ]
