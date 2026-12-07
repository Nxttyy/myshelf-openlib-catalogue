"""
Watchlist (films) and wishlist (books), kept on the shelf tables as an
attribute rather than in tables of their own (folio/pick.jsx DoraLists):

    listed IS NULL   in the library: shows on the shelf
    listed = "want"  saved, not yours yet: shows on the list only
    listed = "mark"  yours, bookmarked: shows on the list only, and
                     unbookmarking sends it back to the shelf

Two filters for every query on user_books / user_films:
- on_shelf(): what the shelf grid, its counts and public profiles show.
- owned(): what the person has, for "on your shelf" badges, Ask Dora and
  taste profiles. A bookmarked book is still theirs; a wanted one isn't.
"""

from datetime import datetime
from typing import Literal
from uuid import UUID

from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models.user_book import UserBook
from app.models.user_film import UserFilm

Kind = Literal["books", "films"]
WANT, MARK = "want", "mark"


def on_shelf(Entry):
    return Entry.listed.is_(None)


def owned(Entry):
    return Entry.listed.is_distinct_from(WANT)


def _model(kind: Kind):
    return (UserBook, UserBook.book_id) if kind == "books" else (UserFilm, UserFilm.film_id)


async def entry_for(session: AsyncSession, kind: Kind, user_id: UUID, item_id: UUID):
    Entry, col = _model(kind)
    return (await session.exec(select(Entry).where(Entry.user_id == user_id, col == item_id))).first()


async def add(session: AsyncSession, kind: Kind, user_id: UUID, item_id: UUID):
    """Save to the list: a new "want" row, or a bookmark on one you own."""
    Entry, _ = _model(kind)
    entry = await entry_for(session, kind, user_id, item_id)
    if entry is None:
        fk = {"book_id": item_id} if kind == "books" else {"film_id": item_id}
        entry = Entry(user_id=user_id, status="unread", listed=WANT, listed_at=datetime.utcnow(), **fk)
    elif entry.listed is None:
        entry.listed, entry.listed_at = MARK, datetime.utcnow()
    session.add(entry)
    await session.commit()
    await session.refresh(entry)
    return entry


async def remove(session: AsyncSession, kind: Kind, user_id: UUID, item_id: UUID) -> None:
    """Off the list: a wanted item is forgotten, a bookmarked one goes back
    to the shelf."""
    entry = await entry_for(session, kind, user_id, item_id)
    if entry is None or entry.listed is None:
        return
    if entry.listed == WANT:
        await session.delete(entry)
    else:
        entry.listed = entry.listed_at = None
        session.add(entry)
    await session.commit()


async def shelve(session: AsyncSession, kind: Kind, user_id: UUID, item_id: UUID) -> None:
    """"Watched" / "Got it": off the list and into the library. A film you
    watched is marked watched; a book you got keeps its status."""
    entry = await entry_for(session, kind, user_id, item_id)
    if entry is None or entry.listed is None:
        return
    if entry.listed == WANT and kind == "films":
        entry.status = "read"
    entry.listed = entry.listed_at = None
    session.add(entry)
    await session.commit()


def take_off_list(entry) -> bool:
    """Adding something to the library that was only wanted: it's yours now.
    True when it was on the list as wanted (so it counts as newly added)."""
    if entry.listed == WANT:
        entry.listed = entry.listed_at = None
        return True
    return False
