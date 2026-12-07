"""
What the swipe deck learns, without a model to train: every time a deck is
dealt, each person's taste is worked out again from what they've already
done, so an undone swipe simply drops out.

Taste: for every tag (genre, decade, "world", a director or author),

    yes = saved to the list (right swipes, bookmarks) + shelved, by status
    no  = passed (left swipes); half as much for a card the deck dealt as
          "far" after a left swipe, since passing on that says less
    affinity = log((yes + 1) / (no + 1))

each count fading with age, so tastes can change and old passes are
forgiven. A right swipe on a "new taste" or "wild card" card counts extra:
liking a surprise says more than liking another of the same.

New tastes: which tags go together across the whole catalogue (lift: how
much more often two tags share an item than chance), so someone who saves
crime can be offered noir or heist films before they've ever seen one.
Worked out per process, at most every few hours.
"""

import math
import time
from collections import Counter, defaultdict
from datetime import date, datetime
from typing import Literal

from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models.book import Book
from app.models.film import Film

Kind = Literal["books", "films"]

# Item weights in the yes / no tallies.
WANT_WEIGHT = 1.0  # saved to the list: the right swipe
SURPRISE_BONUS = 0.5  # extra for a saved "new taste" / "wild card" card
SHELF_WEIGHT = {"read": 0.5, "reading": 0.4, "unread": 0.2}  # owning says less than choosing from the deck
PASS_WEIGHT = 1.0
FAR_PASS_WEIGHT = 0.5
MAKER_FACTOR = 1.0  # a director / author counts like a whole tag
# Fading: full weight for a month, then down to FLOOR at half a year.
FRESH_DAYS, OLD_DAYS, FLOOR = 30, 180, 0.3

EXPLORE_BONUS = 0.6  # for tags they've hardly seen: shrinks as 1/sqrt(1 + seen)
NEIGHBOURS = 8  # per tag
MIN_PAIR = 3  # items two tags must share to count as related
COOC_TTL = 6 * 3600


def today() -> int:
    return date.today().toordinal()


def fade(day: int | None) -> float:
    """Weight of a signal from `day` (date ordinal); undated counts as fresh."""
    if day is None:
        return 1.0
    age = today() - day
    if age <= FRESH_DAYS:
        return 1.0
    if age >= OLD_DAYS:
        return FLOOR
    return 1.0 - (1.0 - FLOOR) * (age - FRESH_DAYS) / (OLD_DAYS - FRESH_DAYS)


def ordinal(dt: datetime | None) -> int | None:
    return dt.date().toordinal() if dt else None


class Taste:
    """One person's learned taste for one kind."""

    def __init__(self) -> None:
        self.yes: Counter = Counter()
        self.no: Counter = Counter()

    def add(self, tags: list[str], makers: list[str], weight: float, positive: bool) -> None:
        bucket = self.yes if positive else self.no
        for t in tags:
            bucket[t] += weight
        for m in makers:
            bucket["by:" + m] += weight * MAKER_FACTOR

    def affinity(self, tag: str) -> float:
        return math.log((self.yes[tag] + 1) / (self.no[tag] + 1))

    def seen(self, tag: str) -> float:
        return self.yes[tag] + self.no[tag]

    def empty(self) -> bool:
        return not self.yes and not self.no

    def liked(self, n: int = 12) -> list[tuple[str, float]]:
        """Their strongest positive tags (not makers), best first."""
        scored = [(t, self.affinity(t)) for t in self.yes if not t.startswith("by:")]
        return sorted([s for s in scored if s[1] > 0], key=lambda s: -s[1])[:n]

    def score(self, tags: list[str], makers: list[str]) -> float:
        """How well an item fits: the mean affinity of its tags, plus its makers'."""
        if not tags and not makers:
            return 0.0
        s = sum(self.affinity(t) for t in tags) / max(1, len(tags))
        return s + sum(self.affinity("by:" + m) for m in makers)

    def explore_bonus(self, tag: str) -> float:
        return EXPLORE_BONUS / math.sqrt(1 + self.seen(tag))


# ── Which tags go together ───────────────────────────────────────────────────

_cooc: dict[str, tuple] = {}


async def neighbours(session: AsyncSession, kind: Kind, film_tags_of) -> tuple[dict, dict, dict]:
    """tag → [(related tag, lift)], strongest first; for films, each
    lower-cased genre's spelling in the films table (for SQL); and each
    tag's share of the catalogue (most films are dramas, say).
    `film_tags_of(genres, year, country)` is picks.film_tags_of."""
    cached = _cooc.get(kind)
    if cached and cached[0] > time.time():
        return cached[1:]
    if kind == "films":
        rows = (await session.exec(
            select(Film.genres, Film.year, Film.country).where(Film.type == "movie", Film.poster_url.is_not(None))
        )).all()
        items = [film_tags_of(g, y, c) for g, y, c in rows]
        spelling = {g.lower(): g for g, _, _ in rows for g in g or []}
    else:
        rows = (await session.exec(select(Book.genres).where(Book.genres.is_not(None)))).all()
        items = [list(g or []) for g in rows]
        spelling = {}
    single: Counter = Counter()
    pair: Counter = Counter()
    for tags in items:
        tags = sorted(set(tags))
        single.update(tags)
        for i, a in enumerate(tags):
            for b in tags[i + 1:]:
                pair[(a, b)] += 1
    n = max(1, len(items))
    near: dict[str, list[tuple[str, float]]] = defaultdict(list)
    for (a, b), c in pair.items():
        if c < MIN_PAIR:
            continue
        lift = c * n / (single[a] * single[b])
        if lift > 1.0:
            near[a].append((b, lift))
            near[b].append((a, lift))
    out = {t: sorted(v, key=lambda x: -x[1])[:NEIGHBOURS] for t, v in near.items()}
    share = {t: c / n for t, c in single.items()}
    _cooc[kind] = (time.time() + COOC_TTL, out, spelling, share)
    return out, spelling, share
