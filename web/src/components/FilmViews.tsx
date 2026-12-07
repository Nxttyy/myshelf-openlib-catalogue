/* Films on a shelf and in the catalogue (folio/films.jsx). FilmShelf: the
   poster grid with pin-on-hover and note bubbles. FilmList: the table
   (poster, title and status only on phones).
   FilmCatalogGrid: Explore and Home. Grids run two across on phones. */

import type { KeyboardEvent } from 'react'
import type { FilmCatalogEntry, FilmShelfEntry } from '../api/types'
import { credit, runtime } from '../lib/films'
import { OnShelfBadge } from './CatalogGrid'
import { Icon } from './Icon'
import { BookmarkBtn } from './Lists'
import { Poster } from './Poster'
import { StatusBadge, type ReadingStatus } from './StatusBadge'

const status = (e: FilmShelfEntry) => e.status as ReadingStatus

function activate(onOpen: () => void) {
  return {
    role: 'button' as const, tabIndex: 0, onClick: onOpen,
    onKeyDown: (ev: KeyboardEvent) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onOpen() } },
  }
}

// `markable`: your own shelf, where each card can be bookmarked onto the watchlist.
type ShelfProps = { entries: FilmShelfEntry[]; onOpen: (e: FilmShelfEntry) => void; onPin?: (e: FilmShelfEntry) => void; markable?: boolean }

export function FilmShelf({ entries, onOpen, onPin, markable }: ShelfProps) {
  return (
    <div className="d-grid">
      {entries.map((e) => {
        const f = e.film
        const photos = e.images.length
        return (
          <div className="d-cell" key={e.id} aria-label={f.title} {...activate(() => onOpen(e))}>
            {onPin && (
              <button className={'d-pin' + (e.is_pinned ? ' on' : '')}
                title={e.is_pinned ? 'Remove from top' : 'Move to top'} aria-label={e.is_pinned ? 'Remove from top' : 'Move to top'}
                aria-pressed={e.is_pinned} onClick={(ev) => { ev.stopPropagation(); onPin(e) }}>
                <Icon name="pin" size={16} sw={1.6} />
              </button>
            )}
            {markable && <BookmarkBtn kind="film" item={f} solo={!onPin} />}
            {(e.comment || photos > 0) && (
              <div className="d-bubble">
                {e.comment && <span className="txt">{e.comment}</span>}
                {photos > 0 && (
                  <span className="prints">
                    <span className="fan"><i /><i /><i /></span>
                    {photos} {photos === 1 ? 'photo' : 'photos'}
                  </span>
                )}
              </div>
            )}
            <Poster f={f} w={168} />
            <div className="meta">
              <div className="row" style={{ marginBottom: 6 }}>
                {e.is_pinned
                  ? <span className="pinflag"><Icon name="pin" size={10} sw={1.6} /> On top</span>
                  : <span className="f-label" style={{ fontSize: 9 }}>{runtime(f)}</span>}
                <StatusBadge status={status(e)} film />
              </div>
              <div className="ttl">{f.title}</div>
              <div className="aut">{credit(f)}{f.year ? ' · ' + f.year : ''}</div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function FilmList({ entries, onOpen }: ShelfProps) {
  return (
    <div className="d-flist">
      <div className="hd" aria-hidden="true"><span /><span>Title</span><span>Year</span><span>Runtime</span><span>IMDb</span><span>Status</span><span /></div>
      {entries.map((e) => {
        const f = e.film
        return (
          <button className="rw" key={e.id} onClick={() => onOpen(e)} aria-label={f.title}>
            <Poster f={f} w={34} hover={false} />
            <span className="t"><b>{f.title}</b><i>{credit(f)}{f.genres[0] ? ' · ' + f.genres[0] : ''}</i></span>
            <span className="m">{f.year ?? ''}</span>
            <span className="m">{runtime(f)}</span>
            <span className="m">{f.imdb_rating?.toFixed(1) ?? '·'}</span>
            <span><StatusBadge status={status(e)} film /></span>
            <span className="v" title={e.is_public ? 'Public' : 'Only me'}><Icon name={e.is_public ? 'eye' : 'lock'} size={14} /></span>
          </button>
        )
      })}
    </div>
  )
}

type CatalogProps = { entries: FilmCatalogEntry[]; onOpen: (e: FilmCatalogEntry) => void }

export function FilmCatalogGrid({ entries, onOpen }: CatalogProps) {
  return (
    <div className="d-grid">
      {entries.map((e) => (
        <div className="d-cell" key={e.film.id} aria-label={e.film.title} {...activate(() => onOpen(e))}>
          <Poster f={e.film} w={168} />
          <div className="meta">
            <div className="row" style={{ marginBottom: 6, minHeight: 14.5 }}>
              <span className="f-label" style={{ fontSize: 9 }}>{runtime(e.film)}</span>
              {e.on_shelf && <OnShelfBadge />}
            </div>
            <div className="ttl">{e.film.title}</div>
            <div className="aut">{credit(e.film)}{e.film.year ? ' · ' + e.film.year : ''}</div>
          </div>
        </div>
      ))}
    </div>
  )
}
