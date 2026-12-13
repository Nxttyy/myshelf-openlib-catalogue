"""
The swipe deck on Explore: its pool, and the two swipes that aren't list
moves (left: not for me, up: already seen). Right swipes use /lists.
See services/picks.py.
"""

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException

from app.auth import get_current_user, require_user
from app.db import SessionDep
from app.models.book import Book
from app.models.film import Film
from app.models.user import User
from app.schemas.book import BookRead
from app.schemas.film import FilmRead
from app.schemas.picks import ClaimIn, ClaimRead, NextIn, PickCard, PicksRead
from app.services import picks

router = APIRouter(prefix="/picks", tags=["Picks"])

Kind = Literal["books", "films"]


def _read(kind: Kind, cards: list[dict]) -> PicksRead:
    return PicksRead(cards=[
        PickCard(
            film=FilmRead.model_validate(c["item"]) if kind == "films" else None,
            book=BookRead.model_validate(c["item"]) if kind == "books" else None,
            tags=c["tags"], shelf=c["shelf"], trailer=c["trailer"], slot=c["slot"], new_tag=c["new_tag"],
        )
        for c in cards
    ])


@router.get("/{kind}", response_model=PicksRead)
async def pick_deck(kind: Kind, session: SessionDep, me: User | None = Depends(get_current_user)):
    """Guests get the deck too (a new account's cold deck). Their swipes stay
    in the browser until they sign in, then come through /claim."""
    return _read(kind, await picks.deck(session, me, kind))


@router.post("/{kind}/next", response_model=PicksRead)
async def pick_more(kind: Kind, body: NextIn, session: SessionDep, me: User | None = Depends(get_current_user)):
    """The next batch, as the deck runs low: none of the cards it already
    holds. Empty when there's nothing left (or a guest has had their share)."""
    return _read(kind, await picks.deck(session, me, kind, body.exclude))


@router.post("/{kind}/claim", response_model=ClaimRead)
async def claim_picks(kind: Kind, body: ClaimIn, session: SessionDep, me: User = Depends(require_user)):
    """Swipes made before signing in: saves, passes and "already seen"."""
    saved, seen = await picks.claim(session, me, kind, body.swipes)
    return ClaimRead(saved=saved, seen=seen)


async def _exists(session: SessionDep, kind: Kind, item_id: UUID) -> None:
    if await session.get(Book if kind == "books" else Film, item_id) is None:
        raise HTTPException(status_code=404, detail="Not found")


@router.put("/{kind}/{item_id}/pass")
async def pass_pick(kind: Kind, item_id: UUID, session: SessionDep, far: bool = False, me: User = Depends(require_user)):
    """Left swipe: not for me. It won't be dealt again. `far`: the card was
    dealt as far from the one before (after a left swipe), so passing on it
    says less about taste."""
    await _exists(session, kind, item_id)
    await picks.set_passed(session, me, kind, item_id, True, far)
    return {"ok": True}


@router.delete("/{kind}/{item_id}/pass")
async def unpass_pick(kind: Kind, item_id: UUID, session: SessionDep, me: User = Depends(require_user)):
    await picks.set_passed(session, me, kind, item_id, False)
    return {"ok": True}


@router.put("/{kind}/{item_id}/love")
async def love_pick(kind: Kind, item_id: UUID, slot: Literal["new", "wild"], session: SessionDep, me: User = Depends(require_user)):
    """A right swipe on a "new taste" or "wild card" card. The save itself
    goes through /lists; this only notes it was a surprise, which counts extra."""
    await _exists(session, kind, item_id)
    await picks.set_loved(session, me, kind, item_id, slot)
    return {"ok": True}


@router.delete("/{kind}/{item_id}/love")
async def unlove_pick(kind: Kind, item_id: UUID, session: SessionDep, me: User = Depends(require_user)):
    await picks.set_loved(session, me, kind, item_id, None)
    return {"ok": True}


@router.put("/{kind}/{item_id}/seen")
async def seen_pick(kind: Kind, item_id: UUID, session: SessionDep, me: User = Depends(require_user)):
    """Up swipe: already seen / read, into the library as such."""
    await _exists(session, kind, item_id)
    await picks.mark_seen(session, me, kind, item_id)
    return {"ok": True}


@router.delete("/{kind}/{item_id}/seen")
async def unseen_pick(kind: Kind, item_id: UUID, session: SessionDep, me: User = Depends(require_user)):
    await picks.unmark_seen(session, me, kind, item_id)
    return {"ok": True}
