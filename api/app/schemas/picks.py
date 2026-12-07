"""The swipe deck's pool (routers/picks.py)."""

from pydantic import BaseModel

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
