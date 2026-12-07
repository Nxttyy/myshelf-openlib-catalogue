"""The watchlist and wishlist (routers/lists.py)."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel

from app.schemas.book import BookRead
from app.schemas.film import FilmRead


class ListItem(BaseModel):
    entry_id: UUID  # the UserBook / UserFilm id
    # Already yours, bookmarked: taking it off sends it back to the shelf.
    own: bool
    listed_at: datetime | None = None
    book: BookRead | None = None
    film: FilmRead | None = None


class ListsRead(BaseModel):
    films: list[ListItem]  # the watchlist, newest first
    books: list[ListItem]  # the wishlist, newest first
