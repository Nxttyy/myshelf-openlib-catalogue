/* The watchlist (films) and wishlist (books), from folio/pick.jsx: the
   sheet with both lists (opened by ?list=film|book, so Back closes it), the
   profile view that shows a list as a shelf, the save toggle in record
   drawers, the bookmark on your own shelf cards, and the navbar button with
   its count. Anything on a list is off the shelf until it comes back. */

import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import {
  itemId, itemsOf, LIST_NAME, useListed, useLists, useRemoveFromList, useSaveToList, useShelveFromList, type ListKind,
} from '../api/lists'
import { useMe } from '../api/me'
import type { Book, Film, ListItem } from '../api/types'
import { coverFromBook } from '../lib/covers'
import { mediaPath, type Media } from '../lib/media'
import { useOverlay } from '../lib/overlay'
import { useToast } from '../lib/toast'
import { Cover } from './Cover'
import { Icon } from './Icon'
import { useOverlayBehaviour } from './Overlay'
import { Poster } from './Poster'

const buzz = (n = 8) => { try { navigator.vibrate?.(n) } catch { /* not supported */ } }
const hm = (m?: number | null) => (m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : null)
const yearOf = (s?: string | null) => s?.match(/\d{4}/)?.[0] ?? null

function view(it: ListItem) {
  if (it.film) {
    const f = it.film
    return { title: f.title, by: f.director ?? null, year: f.year ?? null, meta: hm(f.runtime_min) }
  }
  const b = it.book!
  return { title: b.title, by: b.authors?.[0]?.name ?? null, year: yearOf(b.publish_date), meta: b.number_of_pages ? `${b.number_of_pages} pages` : null }
}

export function ListArt({ it, w }: { it: ListItem; w: number }) {
  return it.film ? <Poster f={it.film} w={w} hover={false} /> : <Cover b={coverFromBook(it.book!)} w={w} tilt={false} />
}

/** Open the sheet on one list. */
export function useOpenList() {
  const { open } = useOverlay('list')
  return (kind: ListKind) => open(kind)
}

/** After "Watched" / "Got it" the record scrolls to your entry (the log,
    once it shows), so you can write it up right away. Asked for through the
    history state (from the list sheet) or by calling focus() (in the drawer).
    Put the ref just before the entry editor; `ready` once it's there. */
export function useFocusEntry(ready: boolean) {
  const location = useLocation()
  const [want, setWant] = useState(() => (location.state as { focus?: string } | null)?.focus === 'entry')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!want || !ready || !ref.current) return
    ref.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    setWant(false)
  }, [want, ready])
  return { ref, focus: () => setWant(true) }
}

/** Back to Explore on the matching shelf: where saving starts. */
function useGoExplore() {
  const navigate = useNavigate()
  return (kind: ListKind) => navigate(mediaPath('/explore', kind === 'film' ? 'films' : 'books'))
}

// ── the sheet: watchlist + wishlist in one place ──────────────────────────

export default function ListSheet() {
  const { value, open, close } = useOverlay('list')
  const kind: ListKind = value === 'book' ? 'book' : 'film'
  const { data } = useLists()
  const shelve = useShelveFromList()
  const remove = useRemoveFromList()
  const toast = useToast()
  const explore = useGoExplore()
  useOverlayBehaviour(close)
  const items = itemsOf(data, kind)

  const [, setParams] = useSearchParams()
  const location = useLocation()

  // Into the library, then straight to its record to log it. The record
  // takes the sheet's place in history, so Back goes where the sheet would.
  function done(it: ListItem) {
    const id = itemId(it)
    const inApp = (location.state as { overlay?: string } | null)?.overlay === 'list'
    shelve.mutate({ kind, id }, {
      onSuccess: () => setParams((p) => { p.delete('list'); p.set(kind, id); return p }, {
        replace: true, preventScrollReset: true, state: { ...(inApp ? { overlay: kind } : {}), focus: 'entry' },
      }),
      onError: () => toast("Couldn't change that. Try again.", 'err'),
    })
  }

  return (
    <>
      <div className="d-scrim" onClick={close} />
      <div className="d-drawer pk-sheet" role="dialog" aria-modal="true" aria-label={LIST_NAME[kind]}>
        <div className="pk-sheet-hd">
          <span className="grab" />
          <div className="seg">
            {(['film', 'book'] as ListKind[]).map((k) => (
              <button key={k} className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => open(k, { replace: true })}>
                {LIST_NAME[k]}<i>{itemsOf(data, k).length}</i>
              </button>
            ))}
          </div>
          <button className="f-iconbtn" onClick={close} aria-label="Close"><Icon name="close" size={20} /></button>
        </div>
        <div className="pk-sheet-body">
          {items.length === 0 ? (
            <div className="pk-empty">
              <div className="ghost"><span /><span /><span /></div>
              <p>{kind === 'film' ? 'Swipe right on a film, or save one from its record.' : 'Swipe right on a book, or save one from its record.'}</p>
              <button className="f-btn f-btn--ink" onClick={() => { close(); explore(kind) }}><Icon name="cards" size={16} /> Start swiping</button>
            </div>
          ) : (
            <div className="pk-rows">
              {items.map((it) => {
                const v = view(it)
                return (
                  <div className="pk-row" key={itemId(it)}>
                    <span className="th"><ListArt it={it} w={46} /></span>
                    <span className="t"><b>{v.title}</b><i>{[v.by, v.year, v.meta].filter(Boolean).join(' · ')}</i></span>
                    <button className="f-btn f-btn--ghost done" disabled={shelve.isPending} onClick={() => done(it)}>
                      <Icon name="check" size={14} sw={2} /> {kind === 'film' ? 'Watched' : 'Got it'}
                    </button>
                    <button className="x" onClick={() => remove.mutate({ kind, id: itemId(it) })} aria-label={it.own ? 'Back to your shelf' : 'Remove'}>
                      <Icon name="close" size={15} />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </>
  )
}

// ── profile view: a list as a shelf ───────────────────────────────────────

export function ListGrid({ kind }: { kind: ListKind }) {
  const { data } = useLists()
  const remove = useRemoveFromList()
  const { open: openRecord } = useOverlay(kind)
  const explore = useGoExplore()
  const items = itemsOf(data, kind)
  const name = LIST_NAME[kind]
  if (!items.length) return (
    <div className="pk-empty pk-empty--inline">
      <p>{name} is empty. Swipe right in Explore, or save from any record.</p>
      <button className="f-btn f-btn--ink" onClick={() => explore(kind)}><Icon name="cards" size={16} /> Start swiping</button>
    </div>
  )
  return (
    <div className="d-grid">
      {items.map((it) => {
        const v = view(it)
        return (
          <div className="d-cell pk-cell" key={itemId(it)} role="button" tabIndex={0} aria-label={v.title}
            onClick={() => openRecord(itemId(it))} onKeyDown={(e) => { if (e.key === 'Enter') openRecord(itemId(it)) }}>
            <button className="d-pin on" title={it.own ? 'Remove bookmark: back to your shelf' : 'Remove from ' + name.toLowerCase()}
              aria-label={`Remove ${v.title} from ${name.toLowerCase()}`}
              onClick={(e) => { e.stopPropagation(); remove.mutate({ kind, id: itemId(it) }); buzz(8) }}>
              <Icon name="bookmark" size={16} sw={1.8} />
            </button>
            <div className="pk-cellart"><ListArt it={it} w={168} /></div>
            <div className="meta"><div className="ttl">{v.title}</div><div className="aut">{[v.by, v.year].filter(Boolean).join(' · ')}</div></div>
          </div>
        )
      })}
    </div>
  )
}

// ── save toggle in a record drawer ────────────────────────────────────────

/** `bare` leaves out the row the drawers put it in (the trailer theater's
    actions style it themselves). Nothing for guests. */
export function ListToggle({ kind, item, own, bare }: { kind: ListKind; item: Film | Book; own: boolean; bare?: boolean }) {
  const { data: me } = useMe()
  const listed = useListed(kind, item.id)
  const save = useSaveToList()
  const remove = useRemoveFromList()
  const toast = useToast()
  const nm = LIST_NAME[kind].toLowerCase()
  const onError = () => toast("Couldn't change that. Try again.", 'err')
  function toggle() {
    if (listed) remove.mutate({ kind, id: item.id }, { onError })
    else save.mutate({ kind, item, own }, { onError })
    buzz(10)
  }
  if (!me) return null
  const button = (
    <button className={'pk-toggle' + (listed ? ' on' : '')} aria-pressed={!!listed} onClick={toggle}>
      <svg className="bm" viewBox="0 0 12 15" aria-hidden="true"><path d="M1.5 1.5h9v12L6 10.6 1.5 13.5z" /></svg>
      {listed ? 'In your ' + nm : own ? 'Bookmark' : 'Add to ' + nm}
    </button>
  )
  return bare ? button : <div className="pk-toggle-row">{button}</div>
}

// ── bookmark on your own shelf card: moves it to the list ─────────────────

export function BookmarkBtn({ kind, item, solo }: { kind: ListKind; item: Film | Book; solo: boolean }) {
  const listed = useListed(kind, item.id)
  const save = useSaveToList()
  const remove = useRemoveFromList()
  const nm = LIST_NAME[kind].toLowerCase()
  const label = listed ? 'Remove bookmark' : 'Bookmark to ' + nm
  return (
    <button className={'d-pin' + (solo ? '' : ' d-mark') + (listed ? ' on' : '')} title={label} aria-label={label} aria-pressed={!!listed}
      onClick={(e) => {
        e.stopPropagation()
        if (listed) remove.mutate({ kind, id: item.id })
        else save.mutate({ kind, item, own: true })
        buzz(10)
      }}>
      <Icon name="bookmark" size={16} sw={1.8} />
    </button>
  )
}

// ── navbar: bookmark with the list's count ────────────────────────────────

export function ListNavBtn({ media }: { media: Media }) {
  const { data } = useLists()
  const openList = useOpenList()
  const kind: ListKind = media === 'books' ? 'book' : 'film'
  const n = itemsOf(data, kind).length
  const [bump, setBump] = useState(0)
  const prev = useRef(n)
  useEffect(() => { if (n > prev.current) setBump((b) => b + 1); prev.current = n }, [n])
  return (
    <button className={'pk-navbtn' + (bump ? ' bump' : '')} key={bump} onClick={() => openList(kind)} aria-label={LIST_NAME[kind]} title={LIST_NAME[kind]}>
      <Icon name="bookmark" size={18} sw={1.8} />
      {n > 0 && <span className="n">{n}</span>}
    </button>
  )
}
