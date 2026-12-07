/* The watchlist (films) and wishlist (books): one query for both, and the
   three moves (save, take off, into the library). Saved items live on the
   shelf tables with a flag (api/app/services/lists.py), so every change also
   touches the shelves, the record drawers and the library counts. */

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api } from './client'
import { useMe } from './me'
import type { Book, Film, ListItem, ListsRead } from './types'

export type ListKind = 'film' | 'book'
const path = (kind: ListKind) => (kind === 'film' ? 'films' : 'books')
const KEY = ['lists']

export const LIST_NAME: Record<ListKind, string> = { film: 'Watchlist', book: 'Wishlist' }

/** Both lists. Empty for guests. */
export function useLists() {
  const { data: me } = useMe()
  return useQuery({ queryKey: KEY, queryFn: () => api.get<ListsRead>('/lists'), enabled: !!me, staleTime: 60_000 })
}

export const itemsOf = (data: ListsRead | undefined, kind: ListKind) => (kind === 'film' ? data?.films : data?.books) ?? []
export const itemId = (it: ListItem) => (it.film?.id ?? it.book?.id)!

/** Whether a film or book is on its list, and whether it's one you own. */
export function useListed(kind: ListKind, id: string) {
  const { data } = useLists()
  return itemsOf(data, kind).find((it) => itemId(it) === id) ?? null
}

function refresh(qc: QueryClient, kind: ListKind) {
  qc.invalidateQueries({ queryKey: KEY })
  qc.invalidateQueries({ queryKey: ['me'] }) // library counts on the tabs
  if (kind === 'film') qc.invalidateQueries({ queryKey: ['films'] })
  else for (const queryKey of [['shelf'], ['profile'], ['book'], ['recent']]) qc.invalidateQueries({ queryKey })
}

/** Change the cached lists right away; the server's answer replaces it. */
function optimistic(qc: QueryClient, kind: ListKind, change: (items: ListItem[]) => ListItem[]) {
  const before = qc.getQueryData<ListsRead>(KEY)
  if (before) {
    const k = kind === 'film' ? 'films' : 'books'
    qc.setQueryData<ListsRead>(KEY, { ...before, [k]: change(before[k]) })
  }
  return { before }
}

type SaveArgs = { kind: ListKind; item: Film | Book; own: boolean }

export function useSaveToList() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ kind, item }: SaveArgs) => api.put(`/lists/${path(kind)}/${item.id}`),
    onMutate: async ({ kind, item, own }) => {
      await qc.cancelQueries({ queryKey: KEY })
      const placeholder: ListItem = {
        entry_id: '', own, listed_at: new Date().toISOString(),
        film: kind === 'film' ? (item as Film) : null, book: kind === 'book' ? (item as Book) : null,
      }
      return optimistic(qc, kind, (items) => [placeholder, ...items.filter((it) => itemId(it) !== item.id)])
    },
    onError: (_e, _v, ctx) => { if (ctx?.before) qc.setQueryData(KEY, ctx.before) },
    onSettled: (_d, _e, { kind }) => refresh(qc, kind),
  })
}

type ItemArgs = { kind: ListKind; id: string }

function useListMove(action: (a: ItemArgs) => Promise<unknown>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: action,
    onMutate: async ({ kind, id }: ItemArgs) => {
      await qc.cancelQueries({ queryKey: KEY })
      return optimistic(qc, kind, (items) => items.filter((it) => itemId(it) !== id))
    },
    onError: (_e, _v, ctx) => { if (ctx?.before) qc.setQueryData(KEY, ctx.before) },
    onSettled: (_d, _e, { kind }) => refresh(qc, kind),
  })
}

/** Off the list: a saved item is forgotten, a bookmarked one goes back to the shelf. */
export const useRemoveFromList = () => useListMove(({ kind, id }) => api.delete(`/lists/${path(kind)}/${id}`))

/** "Watched" / "Got it": into the library. */
export const useShelveFromList = () => useListMove(({ kind, id }) => api.post(`/lists/${path(kind)}/${id}/shelve`))
