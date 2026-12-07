/* The trailer theater's open film (folio/trailer.jsx DoraTrailer). One
   theater for the whole app, addressed by ?trailer=<imdb id> so the phone's
   Back closes it like any other overlay; the film's display fields ride in
   this store because the URL only carries the ID. */

import { useSyncExternalStore } from 'react'
import type { Film } from '../api/types'
import { useOverlay } from './overlay'

export type TrailerItem = {
  imdbId: string
  title: string
  year: string | null
  mins: number | null
  by: string | null
  src: string | null // poster
  rating: number | null // IMDb
  film: Film // for the watchlist toggle
  own: boolean // on the viewer's shelf: the toggle bookmarks instead
}

let current: TrailerItem | null = null
const subs = new Set<() => void>()

const set = (it: TrailerItem | null) => { current = it; subs.forEach((f) => f()) }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }

export const useTrailerItem = () => useSyncExternalStore(subscribe, () => current)

export const trailerItem = (f: Film, own = false): TrailerItem => ({
  imdbId: f.imdb_id, title: f.title, year: f.year ?? null, mins: f.runtime_min ?? null,
  by: f.director ?? null, src: f.poster_url ?? null, rating: f.imdb_rating ?? null, film: f, own,
})

/** Opens the theater on a film. */
export function useOpenTrailer() {
  const { open } = useOverlay('trailer')
  return (it: TrailerItem) => { set(it); open(it.imdbId) }
}

export const youtubeSearch = (it: Pick<TrailerItem, 'title' | 'year'>) =>
  'https://www.youtube.com/results?search_query=' + encodeURIComponent(`${it.title} ${it.year ?? ''} trailer`.replace(/\s+/g, ' '))

export const hm = (m: number | null) => (m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : null)
