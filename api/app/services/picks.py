"""
The swipe deck on Explore (folio/pick.jsx PickDeck): a pool of films or
books the person doesn't have, drawn from our own catalogue, each with the
tags the deck matches on. The deck itself orders the cards as you swipe
(right: close to this one, left: far from it); this picks the pool.

A deck is three kinds of card, so it never circles the same few kinds of
thing:

    taste  ~60%  what fits what they've saved, shelved and passed on
                 (services/pick_model.py works that out afresh each deal)
    new    ~25%  a tag next to one they like that they've hardly seen
                 ("Something new: noir"), from which tags go together
                 across the catalogue
    wild   ~15%  anything well regarded, at random ("A wild card")

When their recent saves sit in one or two genres, new and wild get more
room. Across the deck: two cards at most by one director or author, no
genre on more than a third of it (unless the catalogue is mostly that genre), no decade on more than 40%.

Left swipes are kept in users.rec_state["passed"] (with the day, and
whether the card was dealt as "far"), saved new / wild cards in
rec_state["loved"]; right swipes themselves are the watchlist / wishlist
rows, and "already seen" goes to the library.
"""

import math
import random
import re
from collections import Counter
from typing import Literal
from uuid import UUID

from sqlalchemy import and_, func, not_, or_
from sqlalchemy.dialects.postgresql import array
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models.book import Book
from app.models.film import Film
from app.models.user import User
from app.models.user_book import UserBook
from app.models.user_film import UserFilm
from app.services import lists
from app.services import pick_model
from app.services.lists import WANT, owned
from app.services.pick_model import Taste, fade, ordinal

Kind = Literal["books", "films"]

POOL = 40  # cards per deck (a batch: the deck asks for more as it runs low)
GUEST_MAX = 80  # cards a guest is dealt in one visit, across batches, before only signing in gets more
SHARES = {"taste": 0.60, "new": 0.25, "wild": 0.15}
SHARES_NARROW = {"taste": 0.45, "new": 0.35, "wild": 0.20}  # their saves sit in one or two genres
SHARES_COLD = {"taste": 0.50, "new": 0.15, "wild": 0.35}  # nothing to go on yet
NARROW_AT = 0.6  # one genre on this share of their recent saves
RECENT_SAVES = 20
CANDIDATES = 400  # read from the catalogue per kind of card, before scoring
EXPLORE_TAGS = 10  # new tags tried per deck
DISLIKED = -0.7  # a card whose tags they've mostly passed on isn't dealt, even as a wild card
MAX_PER_MAKER = 2
MAX_GENRE_SHARE = 1 / 3  # or a little over the genre's share of the catalogue, if more
MAX_DECADE_SHARE = 0.4
KEEP = 2000  # passes / loves remembered per kind; the oldest are forgotten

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


def film_tags_of(genres, year, country) -> list[str]:
    """Genres, the decade ("d1990") and "world" for films made outside the US,
    as the design's deck tags them."""
    tags = [g.strip().lower() for g in genres or [] if g and g.strip()]
    if d := _decade(year):
        tags.append(d)
    c = (country or "").split(",")[0].strip()
    if c and c != "United States":
        tags.append("world")
    return tags


def film_tags(f: Film) -> list[str]:
    return film_tags_of(f.genres, f.year, f.country)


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


# ── What the deck remembers: rec_state {"passed"|"loved": {kind: [[id, day, x]]}} ──


def _entries(user: User, field: str, kind: Kind) -> list[list]:
    """[[id, day, extra]]. Passes from before days were kept are bare ids."""
    raw = ((user.rec_state or {}).get(field) or {}).get(kind) or []
    return [e if isinstance(e, list) else [e, None, 0] for e in raw]


def passed(user: User, kind: Kind) -> list[str]:
    return [e[0] for e in _entries(user, "passed", kind)]


async def _remember(session: AsyncSession, user: User, field: str, kind: Kind, item_id: UUID, extra) -> None:
    """Add (extra is not None) or drop an item from rec_state[field][kind]."""
    rows = [e for e in _entries(user, field, kind) if e[0] != str(item_id)]
    if extra is not None:
        rows = (rows + [[str(item_id), pick_model.today(), extra]])[-KEEP:]
    state = dict(user.rec_state or {})
    state[field] = {**(state.get(field) or {}), kind: rows}
    user.rec_state = state  # a new dict, so the JSONB column is marked dirty
    session.add(user)
    await session.commit()


async def set_passed(session: AsyncSession, user: User, kind: Kind, item_id: UUID, on: bool, far: bool = False) -> None:
    """Left swipe (or its undo). `far`: the card was dealt as far from the last one."""
    await _remember(session, user, "passed", kind, item_id, (1 if far else 0) if on else None)


async def set_loved(session: AsyncSession, user: User, kind: Kind, item_id: UUID, slot: str | None) -> None:
    """A saved "new" or "wild" card (or its undo, slot None)."""
    await _remember(session, user, "loved", kind, item_id, slot)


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


async def claim(session: AsyncSession, user: User, kind: Kind, swipes) -> tuple[int, int]:
    """Swipes made as a guest, replayed in order once they've signed in, as
    if they'd been made signed in. Items gone from the catalogue are skipped.
    Returns (saved, seen)."""
    Item = Book if kind == "books" else Film
    ids = {s.id for s in swipes}
    known = set((await session.exec(select(Item.id).where(Item.id.in_(ids)))).all()) if ids else set()
    saved = seen = 0
    for s in swipes:
        if s.id not in known:
            continue
        await session.refresh(user)  # each move commits, which expires it
        if s.dir == "right":
            await lists.add(session, kind, user.id, s.id)
            if s.slot in ("new", "wild"):
                await session.refresh(user)
                await set_loved(session, user, kind, s.id, s.slot)
            saved += 1
        elif s.dir == "left":
            await set_passed(session, user, kind, s.id, True, s.far)
        elif s.dir == "up":
            entry = await lists.entry_for(session, kind, user.id, s.id)
            if entry is not None and entry.listed is None:
                continue  # already in their library: keep its status
            await mark_seen(session, user, kind, s.id)
            seen += 1
    return saved, seen


def _core(kind: Kind, it) -> list[str]:
    """The tags taste is learned on: films' genres, decade and "world"; books'
    genres (or, without any, their first few subjects)."""
    return film_tags(it) if kind == "films" else (list(it.genres or []) or book_tags(it)[:5])


async def deck(session: AsyncSession, user: User | None, kind: Kind, exclude: list[UUID] | None = None) -> list[dict]:
    """The pool: [{"item", "tags", "shelf", "slot", "new_tag", "trailer"}].
    With no user (a guest), the cold deck a new account gets: nothing to
    go on and nothing to leave out. `exclude`: cards the deck already holds
    (it asks for the next batch as it runs low), skips included, since those
    aren't kept anywhere else. A guest gets GUEST_MAX cards in all."""
    exclude = exclude or []
    size = POOL if user else max(0, min(POOL, GUEST_MAX - len(exclude)))
    if not size:
        return []
    films = kind == "films"
    Item, Entry, fk, makers_of = (Film, UserFilm, UserFilm.film_id, film_makers) if films else (Book, UserBook, UserBook.book_id, book_makers)

    # ── What they've done ──
    mine = (await session.exec(
        select(Item, Entry.status, Entry.created_at).join(Entry, fk == Item.id)
        .where(Entry.user_id == user.id, owned(Entry))
    )).all() if user else []
    wants = (await session.exec(
        select(Item, Entry.listed_at).join(Entry, fk == Item.id)
        .where(Entry.user_id == user.id, Entry.listed == WANT)
        .order_by(Entry.listed_at.desc().nulls_last())
    )).all() if user else []
    passes = {e[0]: e for e in _entries(user, "passed", kind)} if user else {}
    loved = {e[0]: e[2] for e in _entries(user, "loved", kind)} if user else {}
    passed_items = (await session.exec(select(Item).where(Item.id.in_([UUID(i) for i in passes])))).all() if passes else []

    taste = Taste()
    by_maker: dict[str, list[str]] = {}
    for it, status, created in mine:
        taste.add(_core(kind, it), makers_of(it), pick_model.SHELF_WEIGHT.get(status, 0.2) * fade(ordinal(created)), True)
        for m in makers_of(it):
            by_maker.setdefault(m, []).append(it.title)
    for it, at in wants:
        w = pick_model.WANT_WEIGHT + (pick_model.SURPRISE_BONUS if loved.get(str(it.id)) in ("new", "wild") else 0)
        taste.add(_core(kind, it), makers_of(it), w * fade(ordinal(at)), True)
    for it in passed_items:
        _, day, far = passes[str(it.id)]
        w = pick_model.FAR_PASS_WEIGHT if far else pick_model.PASS_WEIGHT
        taste.add(_core(kind, it), makers_of(it), w * fade(day), False)

    # ── How much room exploring gets ──
    if taste.empty():
        shares = SHARES_COLD
    else:
        recent = [g for it, _ in wants[:RECENT_SAVES] for g in _core(kind, it) if not _DECADE.match(g) and g != "world"]
        top = Counter(recent).most_common(1)
        n = min(len(wants), RECENT_SAVES)
        shares = SHARES_NARROW if n >= 5 and top and top[0][1] / n >= NARROW_AT else SHARES

    # ── Candidates ──
    near, spelling, share = await pick_model.neighbours(session, kind, film_tags_of)
    q = select(Item)
    if user:
        q = q.where(Item.id.not_in(select(fk).where(Entry.user_id == user.id)))
    if passes:
        q = q.where(Item.id.not_in([UUID(i) for i in passes]))
    if exclude:
        q = q.where(Item.id.not_in(exclude))
    if films:
        q = q.where(Film.type == "movie", Film.poster_url.is_not(None))
        popular = Film.imdb_votes.desc().nulls_last()
        quality = and_(Film.imdb_rating >= 7.0, Film.imdb_votes >= 50_000)
    else:
        q = q.where(func.jsonb_array_length(Book.covers) > 0)
        popular = func.random()  # no popularity for books yet
        quality = and_(Book.description.is_not(None), func.jsonb_array_length(Book.genres) > 0)

    def having(tags: list[str]):
        """SQL: the item has any of these tags."""
        conds = []
        genres = [spelling.get(t, t) if films else t for t in tags if not _DECADE.match(t) and t != "world"]
        if genres:
            conds.append(Item.genres.op("?|")(array(genres)))
        if films:
            conds += [Film.year.like(t[1:4] + "%") for t in tags if _DECADE.match(t)]
            if "world" in tags:
                conds.append(and_(Film.country.is_not(None), not_(Film.country.like("United States%"))))
        return or_(*conds) if conds else None

    liked = taste.liked()
    cond = having([t for t, _ in liked])
    taste_q = q.where(cond).order_by(popular) if cond is not None else q.order_by(popular)
    taste_c = (await session.exec(taste_q.limit(CANDIDATES))).all()

    # New tags: next to ones they like, hardly seen by them.
    explore: dict[str, float] = {}
    for t, a in liked[:6]:
        for n, lift in near.get(t, []):
            if taste.seen(n) < 2 and n not in dict(liked):
                explore[n] = max(explore.get(n, 0.0), a * math.log1p(lift))
    if not explore:  # nothing liked yet: any tag they haven't met, from the catalogue's best connected
        explore = {t: 0.1 * len(v) for t, v in near.items() if taste.seen(t) < 2}
    explore = dict(sorted(explore.items(), key=lambda e: -e[1])[:EXPLORE_TAGS])
    cond = having(list(explore))
    new_c = (await session.exec(q.where(cond).order_by(func.random()).limit(CANDIDATES))).all() if cond is not None else []

    wild_c = (await session.exec(q.where(quality).order_by(func.random()).limit(CANDIDATES // 2))).all()

    # ── Scores ──
    def fit(it) -> float:
        s = taste.score(_core(kind, it), makers_of(it))
        if films and it.imdb_rating:
            s += 0.05 * max(0.0, it.imdb_rating - 6.5)
        if films and taste.empty() and it.imdb_votes:
            s += 0.1 * math.log10(it.imdb_votes)
        return s

    def newness(it) -> tuple[float, str | None]:
        best, tag = 0.0, None
        for t in _core(kind, it):
            if t in explore:
                v = explore[t] + taste.explore_bonus(t)
                if v > best:
                    best, tag = v, t
        return best, tag

    taste_ranked = sorted(taste_c, key=fit, reverse=True)
    new_ranked = sorted(((it, *newness(it)) for it in new_c), key=lambda x: -x[1])
    new_ranked = [(it, tag) for it, v, tag in new_ranked if tag and fit(it) > DISLIKED]
    wild_ranked = [it for it in wild_c if fit(it) > DISLIKED]

    # ── The deck: each kind's share, under the variety caps ──
    picked: list[dict] = []
    ids: set = set()
    titles: set = set()
    makers: Counter = Counter()
    genres: Counter = Counter()
    decades: Counter = Counter()

    def take(it, slot: str, new_tag: str | None = None, strict: bool = True) -> bool:
        key = (re.sub(r"\W+", " ", it.title.lower()).strip(), tuple(makers_of(it)[:1]))
        if it.id in ids or key in titles:
            return False
        tags = _core(kind, it)
        gs = [t for t in tags if not _DECADE.match(t) and t != "world"]
        ds = [t for t in tags if _DECADE.match(t)]
        if strict and (
            any(makers[m] >= MAX_PER_MAKER for m in makers_of(it))
            or any(genres[g] >= size * max(MAX_GENRE_SHARE, 1.2 * share.get(g, 0)) for g in gs)
            or any(decades[d] >= size * MAX_DECADE_SHARE for d in ds)
        ):
            return False
        ids.add(it.id)
        titles.add(key)
        makers.update(makers_of(it))
        genres.update(gs)
        decades.update(ds)
        picked.append({
            "item": it, "slot": slot, "new_tag": new_tag, "tags": book_tags(it) if not films else tags,
            "shelf": sorted({t for m in makers_of(it) for t in by_maker.get(m, [])}),
            # False only when IMDb was asked and has no videos for it.
            "trailer": films and not ((it.videos or {}).get("checked_at") and not (it.videos or {}).get("items")),
        })
        return True

    queues = {
        "taste": [(it, None) for it in taste_ranked],
        "new": new_ranked,
        "wild": [(it, None) for it in wild_ranked],
    }
    quota = {slot: round(size * shares[slot]) for slot in queues}
    got = Counter()
    # Each kind to its share, under the caps; then, short of cards (a small
    # catalogue), each kind to its share without them; then anything left.
    for strict in (True, False):
        for slot, queue in queues.items():
            for it, tag in queue:
                if got[slot] >= quota[slot]:
                    break
                got[slot] += take(it, slot, tag, strict)
    for slot, queue in queues.items():
        for it, tag in queue:
            if len(picked) >= size:
                break
            take(it, slot, tag, False)
    # The best fit first: the deck opens on it.
    picked.sort(key=lambda c: c["slot"] != "taste")
    rest = picked[1:]
    random.shuffle(rest)
    return picked[:1] + rest
