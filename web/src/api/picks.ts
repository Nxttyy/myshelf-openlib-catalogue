/* The swipe deck's pool and its two own swipes (api/app/routers/picks.py).
   Right swipes are list saves (api/lists.ts). The pool is fetched once per
   visit and never refetched behind the deck's back: the deck orders it as
   you swipe, so a refresh mid-deck would reshuffle what's under your thumb. */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './client'
import type { ListKind } from './lists'
import type { PicksRead } from './types'

const path = (kind: ListKind) => (kind === 'film' ? 'films' : 'books')

export function usePicks(kind: ListKind, enabled: boolean) {
  return useQuery({
    queryKey: ['picks', kind],
    queryFn: () => api.get<PicksRead>(`/picks/${path(kind)}`),
    enabled, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
}

type Args = { kind: ListKind; id: string; on: boolean }

/** Left swipe ("not for me"), and its undo. */
export function usePass() {
  return useMutation({
    mutationFn: ({ kind, id, on }: Args) =>
      on ? api.put(`/picks/${path(kind)}/${id}/pass`) : api.delete(`/picks/${path(kind)}/${id}/pass`),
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
