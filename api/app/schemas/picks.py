"""The swipe deck's pool (routers/picks.py)."""

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.book import BookRead
from app.schemas.film import FilmRead


class PickCard(BaseModel):
    film: FilmRead | None = None
    book: BookRead | None = None
    # What the deck matches on: genres / subjects, a decade ("d1990"),
    # "world" for films made outside the US.
    tags: list[str]
    # Titles you own by the same director / author.
    shelf: list[str] = []
    # Why it's in the deck: "taste" (fits what they like), "new" (a tag next
    # to one they like, new to them: new_tag), "wild" (a wild card).
    slot: str = "taste"
    new_tag: str | None = None
    # Films: whether to offer the trailer (False when IMDb has none).
    trailer: bool = False


class PicksRead(BaseModel):
    cards: list[PickCard]  # likeliest first


class NextIn(BaseModel):
    # Every card the deck holds: dealt, skipped and still to come.
    exclude: list[UUID] = Field(default=[], max_length=5000)


class GuestSwipe(BaseModel):
    """One swipe made before signing in, kept in the browser till now."""
    id: UUID
    dir: Literal["left", "right", "up"]  # skips aren't kept
    slot: str | None = None  # the card's slot, for right swipes on "new" / "wild"
    far: bool = False  # left swipes: dealt as far from the card before


class ClaimIn(BaseModel):
    swipes: list[GuestSwipe] = Field(max_length=200)


class ClaimRead(BaseModel):
    saved: int  # onto the watchlist / wishlist
    seen: int  # into the library as watched / read
