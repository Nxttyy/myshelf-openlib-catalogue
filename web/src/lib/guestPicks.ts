/* The swipe deck's moves made by a guest. The deck works signed out, but
   nothing it does can be saved yet, so the moves wait here, in localStorage
   so the Google round trip, a reload or a closed tab keeps them. Once they
   sign in, PickDeck sends them to /picks/{kind}/claim and clears them. */

import { useSyncExternalStore } from 'react'
import type { ListKind } from '../api/lists'
import type { Book, Film } from '../api/types'

export type GuestMove = {
  id: string
  dir: 'left' | 'right' | 'up' | 'down'
  slot?: 'taste' | 'new' | 'wild'
  far?: boolean
  // kept for right swipes, so the pile can show what's been saved
  film?: Film | null
  book?: Book | null
}

/** moves: oldest first. soft: the soft sign-in prompt has been shown. */
type State = Record<ListKind, GuestMove[]> & { soft: boolean }

const KEY = 'dora.guestPicks.v1'
const listeners = new Set<() => void>()

function load(): State {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { film: [], book: [], soft: false, ...JSON.parse(raw) }
  } catch { /* storage blocked or corrupt: start empty */ }
  return { film: [], book: [], soft: false }
}

let state: State = load()

function set(next: State) {
  state = next
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private mode */ }
  listeners.forEach((l) => l())
}

export const guestPicks = {
  get: () => state,
  add(kind: ListKind, m: GuestMove) {
    set({ ...state, [kind]: [...state[kind].filter((x) => x.id !== m.id), m] })
  },
  /** Undo: the last move on this card. */
  drop(kind: ListKind, id: string) { set({ ...state, [kind]: state[kind].filter((x) => x.id !== id) }) },
  sawSoft() { if (!state.soft) set({ ...state, soft: true }) },
  /** The moves worth keeping: skips aren't. */
  kept: (kind: ListKind) => state[kind].filter((m) => m.dir !== 'down'),
  clear(kind: ListKind) { set({ ...state, [kind]: [] }) },
  /** Decisions (not skips), both decks: the hard prompt comes after so many. */
  count: () => [...state.film, ...state.book].filter((m) => m.dir !== 'down').length,
  pending: (kind: ListKind) => state[kind].some((m) => m.dir !== 'down'),
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const useGuestPicks = () => useSyncExternalStore(subscribe, guestPicks.get)
