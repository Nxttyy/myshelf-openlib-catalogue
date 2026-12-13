/* The swipe deck's pool and its two own swipes (api/app/routers/picks.py).
   Right swipes are list saves (api/lists.ts). The first batch is fetched once
   per visit and never refetched behind the deck's back: the deck orders it as
   you swipe, so a refresh mid-deck would reshuffle what's under your thumb.
   Later batches (morePicks) are only ever added to the end of it. */

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { guestPicks, useGuestPicks } from '../lib/guestPicks'
import { useToast } from '../lib/toast'
import { api } from './client'
import type { ListKind } from './lists'
import type { ClaimRead, PicksRead } from './types'

const path = (kind: ListKind) => (kind === 'film' ? 'films' : 'books')

export function usePicks(kind: ListKind, enabled: boolean) {
  return useQuery({
    queryKey: ['picks', kind],
    queryFn: () => api.get<PicksRead>(`/picks/${path(kind)}`),
    enabled, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
}

/** The next batch, as the deck runs low: none of `exclude` (every card it
    holds). Empty when the catalogue has nothing left for them. */
export const morePicks = (kind: ListKind, exclude: string[]) =>
  api.post<PicksRead>(`/picks/${path(kind)}/next`, { exclude })

type Args = { kind: ListKind; id: string; on: boolean }

/** Left swipe ("not for me"), and its undo. `far`: the card was dealt as
    far from the last one, so passing on it says less about taste. */
export function usePass() {
  return useMutation({
    mutationFn: ({ kind, id, on, far }: Args & { far?: boolean }) =>
      on ? api.put(`/picks/${path(kind)}/${id}/pass${far ? '?far=true' : ''}`) : api.delete(`/picks/${path(kind)}/${id}/pass`),
  })
}

/** Notes that a right swipe was on a "new taste" or "wild card" card (the
    save itself is a list save), and its undo. Surprises count extra. */
export function useLove() {
  return useMutation({
    mutationFn: ({ kind, id, on, slot }: Args & { slot?: string }) =>
      on ? api.put(`/picks/${path(kind)}/${id}/love?slot=${slot}`) : api.delete(`/picks/${path(kind)}/${id}/love`),
  })
}

/** Up swipe ("already seen / read"): into the library as watched / read. */
export function useSeen() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ kind, id, on }: Args) =>
      on ? api.put(`/picks/${path(kind)}/${id}/seen`) : api.delete(`/picks/${path(kind)}/${id}/seen`),
    onSettled: (_d, _e, { kind }) => {
      qc.invalidateQueries({ queryKey: ['me'] })
      qc.invalidateQueries({ queryKey: ['lists'] })
      if (kind === 'film') qc.invalidateQueries({ queryKey: ['films'] })
      else for (const queryKey of [['shelf'], ['profile'], ['book'], ['recent']]) qc.invalidateQueries({ queryKey })
    },
  })
}

const KINDS: ListKind[] = ['film', 'book']
let claiming: Promise<void> | null = null // one at a time, across mounts
let failed = false // a failed claim keeps its moves for next visit, but doesn't hold up the deck

function refresh(qc: QueryClient) {
  for (const queryKey of [['me'], ['lists'], ['films'], ['shelf'], ['profile'], ['book'], ['recent']]) qc.invalidateQueries({ queryKey })
}

const counted = (n: number, kind: ListKind) => n + ' ' + (kind === 'film' ? 'film' : 'book') + (n === 1 ? '' : 's')

/** Once signed in, the moves they made on the deck as a guest
    (lib/guestPicks.ts) are saved to their account. True while that's
    happening: the deck waits, so it's dealt with them counted. */
export function useClaimGuestPicks(signedIn: boolean) {
  const qc = useQueryClient()
  const toast = useToast()
  const store = useGuestPicks()
  const [, rerender] = useState(0)
  const pending = KINDS.some((k) => store[k].some((m) => m.dir !== 'down'))
  useEffect(() => {
    if (!signedIn || !pending || failed) return
    claiming ??= (async () => {
      const said: string[] = []
      try {
        for (const kind of KINDS) {
          const moves = guestPicks.kept(kind)
          if (!moves.length) { guestPicks.clear(kind); continue }
          const r = await api.post<ClaimRead>(`/picks/${path(kind)}/claim`, {
            swipes: moves.map((m) => ({ id: m.id, dir: m.dir, slot: m.slot ?? null, far: !!m.far })),
          })
          guestPicks.clear(kind)
          if (r.saved) said.push(counted(r.saved, kind) + ' saved to your ' + (kind === 'film' ? 'watchlist' : 'wishlist'))
          if (r.seen) said.push(counted(r.seen, kind) + (kind === 'film' ? ' marked watched' : ' marked read'))
        }
      } catch {
        failed = true
        rerender((n) => n + 1)
        toast("Couldn't save your swipes yet. We'll try again next visit.")
      }
      if (said.length) toast(said.join('. ') + '.')
      refresh(qc)
    })().finally(() => { claiming = null })
  }, [signedIn, pending])
  return signedIn && pending && !failed
}
