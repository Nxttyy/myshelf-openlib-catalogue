"""
The watchlist (films) and wishlist (books): read both, save to one, take
off, or move into the library. See services/lists.py for how they're kept.
"""

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import select

from app.auth import require_user
from app.db import SessionDep
from app.models.book import Book
from app.models.film import Film
from app.models.user import User
from app.models.user_book import UserBook
from app.models.user_film import UserFilm
from app.schemas.book import BookRead
from app.schemas.film import FilmRead
from app.schemas.lists import ListItem, ListsRead
from app.services import lists

router = APIRouter(prefix="/lists", tags=["Lists"])

Kind = Literal["books", "films"]


@router.get("", response_model=ListsRead)
async def my_lists(session: SessionDep, me: User = Depends(require_user)):
    """Both lists, newest first."""
    books = (await session.exec(
        select(UserBook, Book).join(Book, UserBook.book_id == Book.id)
        .where(UserBook.user_id == me.id, UserBook.listed.is_not(None))
        .order_by(UserBook.listed_at.desc().nulls_last())
    )).all()
    films = (await session.exec(
        select(UserFilm, Film).join(Film, UserFilm.film_id == Film.id)
        .where(UserFilm.user_id == me.id, UserFilm.listed.is_not(None))
        .order_by(UserFilm.listed_at.desc().nulls_last())
    )).all()
    return ListsRead(
        books=[ListItem(entry_id=ub.id, own=ub.listed == lists.MARK, listed_at=ub.listed_at, book=BookRead.model_validate(b))
               for ub, b in books],
        films=[ListItem(entry_id=uf.id, own=uf.listed == lists.MARK, listed_at=uf.listed_at, film=FilmRead.model_validate(f))
               for uf, f in films],
    )


async def _exists(session: SessionDep, kind: Kind, item_id: UUID) -> None:
    if await session.get(Book if kind == "books" else Film, item_id) is None:
        raise HTTPException(status_code=404, detail="Not found")


@router.put("/{kind}/{item_id}")
async def save_to_list(kind: Kind, item_id: UUID, session: SessionDep, me: User = Depends(require_user)):
    """Save to the list. Something you own gets bookmarked instead."""
    await _exists(session, kind, item_id)
    entry = await lists.add(session, kind, me.id, item_id)
    return {"ok": True, "own": entry.listed == lists.MARK}


@router.delete("/{kind}/{item_id}")
async def remove_from_list(kind: Kind, item_id: UUID, session: SessionDep, me: User = Depends(require_user)):
    await lists.remove(session, kind, me.id, item_id)
    return {"ok": True}


@router.post("/{kind}/{item_id}/shelve")
async def shelve_from_list(kind: Kind, item_id: UUID, session: SessionDep, me: User = Depends(require_user)):
    """"Watched" / "Got it": off the list, into the library."""
    await lists.shelve(session, kind, me.id, item_id)
    return {"ok": True}
