/* The swipe deck on Explore (folio/pick.jsx PickDeck). Right: add to the
   watchlist / wishlist, and the next card is close to this one with one
   thing changed. Left: not for me, and the next card is as far from it as
   the pool allows. Up: already seen / read, into the library. Down: skip,
   not now; nothing is saved or learned, and it can come up again in a later
   deck. Tap turns the card over. The pool comes from our own catalogue (api/app/services/
   picks.py); the ordering below runs here, on its tags, as in the design.

   The deck doesn't end: as it runs low it asks for the next batch (morePicks),
   leaving out every card it already holds. When the catalogue has nothing
   new left, the cards they skipped come back once; after those, the end card.

   Guests get the deck too. Their moves wait in the browser (lib/guestPicks.ts)
   and a sign-in card comes up after their first save (can be put away) and
   again after HARD_AT decisions, skips not counted (can't); the server stops
   dealing to a guest after GUEST_MAX cards. Once they sign in, the moves are
   saved to their account (useClaimGuestPicks) before the deck is dealt again.

   Left out of the design: the "save right swipes?" prompt and the ask bar
   (right swipes always save, as the design's own default says), and card-
   back rows we have no data for (based on, original title, form). */

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react'
import { Link, useLocation } from 'react-router'
import { useMe } from '../api/me'
import { morePicks, useClaimGuestPicks, useLove, usePass, usePicks, useSeen } from '../api/picks'
import { itemsOf, LIST_NAME, useLists, useRemoveFromList, useSaveToList, type ListKind } from '../api/lists'
import type { Book, Film, ListItem, PickCard } from '../api/types'
import { guestPicks, useGuestPicks } from '../lib/guestPicks'
import { coverFromBook, jacketFor, PALETTES } from '../lib/covers'
import { hm } from '../lib/trailer'
import { useToast } from '../lib/toast'
import { toneVars, useTone } from '../lib/tone'
import { Cover } from './Cover'
import { Icon } from './Icon'
import { ListArt, useOpenList } from './Lists'
import { Logo } from './Logo'
import { Poster } from './Poster'
import { TrailerChip } from './Trailer'

type Card = {
  id: string
  kind: ListKind
  title: string
  by: string | null
  year: number | null
  mins: number | null
  rating: string | null
  plot: string | null
  tags: string[]
  src: string | null
  tone: string // the typographic jacket's colour, for when the image can't be read
  rows: [string, string][]
  shelf: string[]
  trailer: boolean
  slot: 'taste' | 'new' | 'wild'
  newTag: string | null
  film: Film | null
  book: Book | null
}

const TAG: Record<string, string> = { d1950: '1950s', d1960: '1960s', d1970: '1970s', d1980: '1980s', d1990: '1990s', d2000: '2000s', d2010: '2010s', d2020: '2020s', world: 'world cinema' }
const tagName = (t: string) => TAG[t] ?? (/^d\d{4}$/.test(t) ? t.slice(1) + 's' : t)
const yearOf = (s: string | null | undefined) => { const m = String(s ?? '').match(/\d{4}/); return m ? +m[0] : null }
// OMDb hands out 300px posters; Amazon serves any width from the same name.
const bigPoster = (u: string | null | undefined) => (u ? u.replace(/\._V1_[^/]*\.jpg$/, '._V1_QL75_UX680_.jpg') : null)
let langNames: Intl.DisplayNames | null = null
const langName = (code: string | null | undefined) => {
  if (!code) return null
  try { langNames ??= new Intl.DisplayNames(['en'], { type: 'language' }); return langNames.of(code) ?? code } catch { return code }
}

const slotOf = (c: PickCard): Card['slot'] => (c.slot === 'new' || c.slot === 'wild' ? c.slot : 'taste')

function toCard(c: PickCard): Card {
  if (c.film) {
    const f = c.film
    return {
      id: f.id, kind: 'film', title: f.title, by: f.director ?? null, year: yearOf(f.year), mins: f.runtime_min ?? null,
      rating: f.imdb_rating ? f.imdb_rating.toFixed(1) : null, plot: f.plot ?? null, tags: c.tags,
      src: bigPoster(f.poster_url), tone: PALETTES[jacketFor(f.imdb_id).palette][0],
      rows: ([
        ['Starring', f.actors], ['Written by', f.writer], ['Awards', f.awards],
        ['Country', f.country], ['Language', f.language],
      ] as [string, string | null | undefined][]).filter((r): r is [string, string] => !!r[1]),
      shelf: c.shelf ?? [], trailer: !!c.trailer, slot: slotOf(c), newTag: c.new_tag ?? null, film: f, book: null,
    }
  }
  const b = c.book!, cov = b.covers?.[0]
  return {
    id: b.id, kind: 'book', title: b.title, by: b.authors?.map((a) => a.name).join(', ') || null,
    year: yearOf(b.publish_date), mins: null, rating: null, plot: b.description || b.subtitle || null, tags: c.tags,
    src: cov?.large || cov?.medium || null, tone: PALETTES[jacketFor(b.id).palette][0],
    rows: ([
      ['Publisher', b.publishers?.[0]?.name], ['Pages', b.number_of_pages ? String(b.number_of_pages) : null],
      ['Language', langName(b.language)], ['ISBN', b.isbns?.[0]],
    ] as [string, string | null | undefined][]).filter((r): r is [string, string] => !!r[1]),
    shelf: c.shelf ?? [], trailer: false, slot: slotOf(c), newTag: c.new_tag ?? null, film: null, book: b,
  }
}

// ── matching: tag overlap, plus a little for the same maker ──
const shared = (a: Card, b: Card) => a.tags.filter((t) => b.tags.includes(t))
function sim(a: Card, b: Card) {
  const s = shared(a, b).length, u = a.tags.length + b.tags.length - s
  return (u ? s / u : 0) + (a.by && a.by === b.by ? 0.15 : 0)
}
// right: closest match, but never the same maker twice in a row; left: furthest away.
// Every EXPLORE_EVERY-th card comes from the deck's new-taste and wild cards,
// so a run of right swipes can't keep them out.
const EXPLORE_EVERY = 5
function pickNext(cur: Card | null, dir: Dir, seen: string[], pool: Card[]): Card | null {
  const unseen = pool.filter((x) => !seen.includes(x.id))
  const odd = seen.length % EXPLORE_EVERY === EXPLORE_EVERY - 1 ? unseen.filter((x) => x.slot !== 'taste') : []
  const left = odd.length ? odd : unseen
  if (!left.length || !cur) return left[0] ?? null
  const sc = left.map((x) => [x, sim(cur, x)] as const)
  if (dir !== 'left') {
    const best = [...sc].sort((a, b) => b[1] - a[1])
    const alt = best.find(([x]) => x.by !== cur.by && x.tags.some((t) => !cur.tags.includes(t)))
    return (alt ?? best[0])[0]
  }
  return [...sc].sort((a, b) => a[1] - b[1])[0][0]
}
type Dir = 'left' | 'right' | 'up' | 'down'
type Why = { dir: Dir | 'new' | 'wild'; text: string; sub?: string } | null
function whyOf(from: Card | null, to: Card | null, dir: Dir): Why {
  if (!from || !to) return null
  // Why it's in the deck at all, when that's the more telling thing
  if (to.slot === 'new' && to.newTag) return { dir: 'new', text: 'Something new: ' + tagName(to.newTag) }
  if (to.slot === 'wild') return { dir: 'wild', text: 'A wild card' }
  if (dir === 'left') return { dir, text: 'Far from ' + from.title }
  const sub = shared(from, to).slice(0, 2).map(tagName).join(', ')
  if (dir === 'down') return { dir, text: 'After ' + from.title }
  return { dir, text: (dir === 'up' ? 'After ' : 'Close to ') + from.title, sub }
}

const buzz = (n: number | number[] = 8) => { try { navigator.vibrate?.(n) } catch { /* no haptics */ } }

function Art({ c, w }: { c: Card; w: number }) {
  const [failed, setFailed] = useState(false)
  if (c.src && !failed) return <img src={c.src} alt={c.title} draggable={false} onError={() => setFailed(true)} />
  if (c.film) return <Poster f={{ ...c.film, poster_url: null }} w={w} hover={false} />
  return <Cover b={{ ...coverFromBook(c.book!), imageUrl: null }} w={w} tilt={false} flat />
}

const WHY_ICON = { right: 'heart', up: 'check', down: 'skip', left: 'close', new: 'sparkle', wild: 'zap' } as const

type FaceProps = {
  c: Card; why: Why; w: number; flip?: boolean; sx?: number; saved?: boolean
  onPass?: () => void; onLove?: () => void
}

function Face({ c, why, w, flip = false, sx = 0, saved, onPass, onLove }: FaceProps) {
  const t = useTone(c.src, c.tone)
  const turned = useRef(false)
  if (flip) turned.current = true
  const chips = c.tags.filter((x) => !/^d\d/.test(x)).slice(0, 3)
  const rows = c.rows.slice(0, 5)
  const kindName = LIST_NAME[c.kind].toLowerCase()
  const stop = (fn: () => void) => ({
    onPointerDown: (e: RPointerEvent) => e.stopPropagation(),
    onClick: (e: React.MouseEvent) => { e.stopPropagation(); fn() },
  })
  return (
    <div className={'pk-flip' + (flip ? ' on' : turned.current ? ' off' : '')} style={toneVars(t)}>
      <div className="pk-face">
        <div className="pk-art"><Art c={c} w={w} /></div>
        <div className="pk-sheen" style={{ backgroundPosition: (50 - sx * 0.12) + '% 0' }} />
        {why && <div className={'pk-why ' + why.dir}><Icon name={WHY_ICON[why.dir]} size={11} /><span>{why.text}</span></div>}
        {c.rating && <div className="pk-score"><b>{c.rating}</b><span>IMDb</span></div>}
        <div className="pk-info">
          <div className="trow"><div className="tx"><h3>{c.title}</h3></div>{c.film && c.trailer && <TrailerChip f={c.film} />}</div>
          <div className="m">{(c.kind === 'film' ? [c.year, hm(c.mins), c.by] : [c.by, c.year]).filter(Boolean).join('  ·  ')}</div>
          <div className="ch">{chips.map((x) => <span key={x}>{tagName(x)}</span>)}</div>
        </div>
      </div>
      <div className="pk-back">
        <div className="in">
          <h3>{c.title}</h3>
          {c.plot && <p className="syn">{c.plot}</p>}
          {rows.length > 0 && <dl className="dt">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
          {c.shelf.length > 0 && <div className="because"><Icon name={c.kind === 'film' ? 'film' : 'book'} size={12} /> On your shelf by {c.by}: {c.shelf.slice(0, 2).join(', ')}{c.shelf.length > 2 ? ' +' + (c.shelf.length - 2) : ''}</div>}
          {why && why.dir === 'right' && why.sub && <div className="because"><Icon name="heart" size={12} /> Shares {why.sub} with {why.text.replace('Close to ', '')}</div>}
          <div className="acts">
            {onPass && <button className="seen" title="Not for me: show me something different" {...stop(onPass)}><Icon name="close" size={15} /> Pass</button>}
            {onLove && <button className={'save' + (saved ? ' on' : '')} title={'Save to your ' + kindName + ' and show me more like this'} {...stop(onLove)}>
              <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z" /></svg>
              Love
            </button>}
          </div>
        </div>
      </div>
    </div>
  )
}

const CardBack = () => <div className="pk-cardback"><Logo size={22} /></div>

function Ambient({ c }: { c: Card | null }) {
  const t = useTone(c?.src ?? null, c?.tone)
  return (
    <div className="pk-amb" style={toneVars(t)}>
      <div className="glow" />
      {c?.src && <img key={c.id} src={c.src} alt="" />}
    </div>
  )
}

const COACH = 'dora.pick.coach'
function Coach({ kind, onDone }: { kind: ListKind; onDone: () => void }) {
  const seen = kind === 'film' ? 'Already seen' : 'Already read'
  return (
    <div className="pk-coach" onClick={onDone}>
      <div className="finger" />
      <div className="tip r"><Icon name="heart" size={14} /> Right: add to {LIST_NAME[kind].toLowerCase()}</div>
      <div className="tip l"><Icon name="close" size={14} /> Left: not for me</div>
      <div className="tip u"><Icon name="eye" size={14} /> Up: {seen.toLowerCase()}</div>
      <div className="tip d"><Icon name="skip" size={14} /> Down: skip for now</div>
      <div className="tip t">Tap a card to turn it over</div>
      <button className="f-btn f-btn--amber go" onClick={(e) => { e.stopPropagation(); onDone() }}>Start</button>
    </div>
  )
}

/** The deck. Signed in, everything it does writes to their lists and
    library; signed out, it's kept in the browser till they sign in. */
export default function PickDeck({ kind }: { kind: ListKind }) {
  const { data: me, isPending: meLoading } = useMe()
  const claiming = useClaimGuestPicks(!!me)
  const { data, isPending, isError, dataUpdatedAt } = usePicks(kind, !meLoading && !claiming)
  const pool = useMemo(() => (data?.cards ?? []).map(toCard), [data])
  if (meLoading) return null
  if (isPending || isError) {
    return (
      <div className="pk">
        <div className="pk-hd"><h1>{kind === 'film' ? 'What to watch next' : 'What to read next'}</h1></div>
        <div className="pk-stage"><div className="pk-slot"><div className="pk-card pk-deep"><CardBack /></div></div></div>
      </div>
    )
  }
  return <Deck key={dataUpdatedAt} kind={kind} guest={!me} first={pool} />
}

type Hist = { card: Card; dir: Dir; added: boolean; loved: boolean; why: Why; far: boolean }
// far: the current card was dealt after a left swipe, as far from the last one
type St = { cur: Card | null; seen: string[]; hist: Hist[]; why: Why; far: boolean }
const TH = 96
const HARD_AT = 25 // guest decisions (skips don't count), both decks, before the sign-in card stays
const LOW = 10 // unseen cards left when the deck asks for the next batch

/** The sign-in card over a guest's deck. `onClose`: it can be put away. */
function Gate({ kind, saved, onClose }: { kind: ListKind; saved: ListItem[]; onClose?: () => void }) {
  const next = encodeURIComponent(useLocation().pathname)
  const n = saved.length, kn = LIST_NAME[kind].toLowerCase()
  const noun = (kind === 'film' ? 'film' : 'book') + (n === 1 ? '' : 's')
  const reason = n ? `Sign in to keep ${n} ${noun} on your ${kn}` : 'Sign in to keep your picks'
  return (
    <div className="pk-prompt pk-gate" onPointerDown={(e) => e.stopPropagation()}>
      {saved[0] && <div className="art"><ListArt it={saved[0]} w={60} /></div>}
      <h4>{!onClose ? 'Your next picks are waiting' : n ? 'Keep your ' + kn : 'Make it yours'}</h4>
      <p>Sign in to get personalized suggestions and not lose your progress.{n ? ` ${n} ${noun} saved so far.` : ''}</p>
      <div className="opts">
        <Link to={`/register?next=${next}`} state={{ reason }} className="f-btn f-btn--amber">Create a free account</Link>
        <Link to={`/login?next=${next}`} state={{ reason }} className="f-btn f-btn--ghost">Sign in</Link>
      </div>
      {onClose && <button className="lnk" onClick={onClose}>Keep swiping</button>}
    </div>
  )
}

function Deck({ kind, guest, first }: { kind: ListKind; guest: boolean; first: Card[] }) {
  const toast = useToast()
  const lists = useLists()
  const save = useSaveToList(), unsave = useRemoveFromList()
  const pass = usePass(), seenM = useSeen(), love = useLove()
  const openList = useOpenList()
  const [pool, setPool] = useState(first)
  const [st, setSt] = useState<St>(() => ({ cur: first[0] ?? null, seen: first[0] ? [first[0].id] : [], hist: [], why: null, far: false }))
  // more: new cards; again: nothing new left, so the skipped ones once more; done: nothing at all
  const [phase, setPhase] = useState<'more' | 'again' | 'done'>('more')
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const skipped = useRef<Set<string> | null>(null) // skipped before the "again" phase, not yet dealt back
  const nextR = useMemo(() => pickNext(st.cur, 'right', st.seen, pool), [st, pool])
  const nextL = useMemo(() => pickNext(st.cur, 'left', st.seen, pool), [st, pool])
  const [drag, setDrag] = useState<{ dx: number; dy: number; top: boolean } | null>(null)
  const [fly, setFly] = useState<Dir | null>(null)
  const [back, setBack] = useState<Dir | null>(null)
  const [flip, setFlip] = useState(false)
  const [pop, setPop] = useState(0)
  const [cw, setCw] = useState(320)
  const gp = useGuestPicks()
  // the sign-in card: 'soft' can be put away, 'hard' can't
  const [gate, setGate] = useState<'soft' | 'hard' | null>(() => (guest && guestPicks.count() >= HARD_AT ? 'hard' : null))
  const [coach, setCoach] = useState(() => { try { return !localStorage.getItem(COACH) } catch { return true } })
  const endCoach = () => { setCoach(false); try { localStorage.setItem(COACH, '1') } catch { /* private mode */ } }
  const slot = useRef<HTMLDivElement>(null)
  const g = useRef<{ x: number; y: number; top: boolean; h: [number, number, number][]; over: boolean } | null>(null)
  const busy = useRef(false)
  useEffect(() => {
    if (!slot.current) return
    const ro = new ResizeObserver(([e]) => setCw(Math.round(e.contentRect.width)))
    ro.observe(slot.current); return () => ro.disconnect()
  }, [])
  useEffect(() => {
    if (!back) return
    let r2 = 0
    const r = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => setBack(null)) })
    return () => { cancelAnimationFrame(r); cancelAnimationFrame(r2) }
  }, [back])

  // The next batch, when few unseen cards are left. In "again", the skipped
  // cards come back: only once the new ones are all gone.
  const left = pool.length - st.seen.length
  useEffect(() => {
    if (loading || failed || phase === 'done' || left >= LOW || gate === 'hard') return
    if (phase === 'again' && st.cur) return
    if (phase === 'again') {
      skipped.current ??= new Set(st.hist.filter((h) => h.dir === 'down').map((h) => h.card.id))
      if (!skipped.current.size) { setPhase('done'); return }
    }
    const back = skipped.current
    const exclude = pool.map((c) => c.id).filter((id) => !back?.has(id))
    setLoading(true)
    morePicks(kind, exclude).then((r) => {
      const cards = r.cards.map(toCard)
      if (!cards.length) { setPhase(phase === 'more' && !guest ? 'again' : 'done'); return } // a guest's cards are only left out by what the deck holds: no going round again
      cards.forEach((c) => back?.delete(c.id))
      const have = new Set(pool.map((c) => c.id))
      const next = [...pool, ...cards.filter((c) => !have.has(c.id))]
      const ids = new Set(cards.map((c) => c.id))
      setPool(next)
      setSt((s) => {
        const seen = s.seen.filter((id) => !ids.has(id) || id === s.cur?.id) // skipped ones can be dealt again
        if (s.cur) return { ...s, seen }
        const h = s.hist[s.hist.length - 1]
        const nx = pickNext(h?.card ?? null, h?.dir ?? 'right', seen, next)
        return { ...s, cur: nx, seen: nx ? [...seen, nx.id] : seen, why: h && nx ? whyOf(h.card, nx, h.dir) : null }
      })
    }, () => setFailed(true)).finally(() => setLoading(false))
  }, [left, loading, failed, phase, gate, !!st.cur])

  const mine: ListItem[] = guest
    ? gp[kind].filter((m) => m.dir === 'right').reverse()
      .map((m) => ({ entry_id: m.id, own: false, listed_at: null, film: m.film ?? null, book: m.book ?? null }))
    : itemsOf(lists.data, kind)
  const isSaved = (c: Card) => mine.some((it) => (it.film?.id ?? it.book?.id) === c.id)
  const item = (c: Card) => (c.film ?? c.book)!

  const commit = useCallback((dir: Dir) => {
    if (busy.current || !st.cur || gate) return
    if (coach) endCoach()
    busy.current = true; setFly(dir); setFlip(false); buzz(dir === 'up' ? [8, 40, 12] : dir === 'down' ? 6 : 10)
    const cur = st.cur, nx = dir === 'left' ? nextL : nextR
    setTimeout(() => {
      let added = false, loved = false
      if (guest) {
        guestPicks.add(kind, { id: cur.id, dir, slot: cur.slot, far: dir === 'left' && st.far, film: dir === 'right' ? cur.film : null, book: dir === 'right' ? cur.book : null })
        if (dir === 'right') { added = true; setPop((p) => p + 1); buzz(14) }
        if (dir === 'up') toast(cur.title + (kind === 'film' ? ' marked watched.' : ' marked read.'))
        if (guestPicks.count() >= HARD_AT) setGate('hard')
        else if ((dir === 'right' || dir === 'up') && !guestPicks.get().soft) { guestPicks.sawSoft(); setGate('soft') }
      } else if (dir === 'right' && !isSaved(cur)) {
        save.mutate({ kind, item: item(cur), own: false }); added = true
        setPop((p) => p + 1); buzz(14)
      }
      if (!guest && dir === 'right' && cur.slot !== 'taste') { love.mutate({ kind, id: cur.id, on: true, slot: cur.slot }); loved = true }
      // dealt as far from the card before it: passing on it says less
      if (!guest && dir === 'left') pass.mutate({ kind, id: cur.id, on: true, far: st.far })
      // down: skip, nothing saved or learned
      if (!guest && dir === 'up') {
        seenM.mutate({ kind, id: cur.id, on: true })
        toast(cur.title + (kind === 'film' ? ' marked watched.' : ' marked read.'))
      }
      setSt((s) => ({ cur: nx, seen: nx ? [...s.seen, nx.id] : s.seen, hist: [...s.hist, { card: cur, dir, added, loved, why: s.why, far: s.far }], why: whyOf(cur, nx, dir), far: dir === 'left' }))
      setFly(null); setDrag(null); busy.current = false
    }, dir === 'up' ? 360 : dir === 'down' ? 320 : 260)
  }, [st, nextR, nextL, coach, mine, gate, guest])

  function undo() {
    const h = st.hist[st.hist.length - 1]
    if (!h || busy.current || gate) return
    if (guest) guestPicks.drop(kind, h.card.id)
    else if (h.added) unsave.mutate({ kind, id: h.card.id })
    if (!guest && h.loved) love.mutate({ kind, id: h.card.id, on: false })
    if (!guest && h.dir === 'left') pass.mutate({ kind, id: h.card.id, on: false })
    if (!guest && h.dir === 'up') seenM.mutate({ kind, id: h.card.id, on: false })
    setFlip(false)
    setSt((s) => ({ cur: h.card, seen: s.cur ? s.seen.filter((id) => id !== s.cur!.id) : s.seen, hist: s.hist.slice(0, -1), why: h.why, far: h.far }))
    setBack(h.dir); buzz(6)
  }

  useEffect(() => {
    function k(e: KeyboardEvent) {
      const t = e.target as HTMLElement
      if (/input|textarea|select/i.test(t.tagName) || t.isContentEditable || e.metaKey || e.ctrlKey || e.altKey) return
      // a record, trailer, list or add sheet is open over the deck
      if (/[?&](film|book|trailer|list|add)=/.test(location.search) || document.querySelector('.d-drawer, .d-modal')) return
      if (e.key === 'ArrowRight') { e.preventDefault(); commit('right') }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); commit('left') }
      else if (e.key === 'ArrowUp') { e.preventDefault(); commit('up') }
      else if (e.key === 'ArrowDown') { e.preventDefault(); commit('down') }
      else if (e.key === ' ') { e.preventDefault(); setFlip((f) => !f); buzz(6) }
      else if (e.key === 'z' || e.key === 'Backspace') undo()
    }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  })

  function down(e: RPointerEvent<HTMLDivElement>) {
    if (busy.current || e.button > 0 || gate) return
    if (coach) endCoach()
    e.currentTarget.setPointerCapture(e.pointerId)
    const r = e.currentTarget.getBoundingClientRect()
    g.current = { x: e.clientX, y: e.clientY, top: e.clientY - r.top < r.height / 2, h: [[e.clientX, e.clientY, performance.now()]], over: false }
    setDrag({ dx: 0, dy: 0, top: g.current.top })
  }
  const dirOf = (dx: number, dy: number): Dir | null =>
    (dy < -14 && -dy > Math.abs(dx) * 1.1) ? 'up' : (dy > 14 && dy > Math.abs(dx) * 1.1) ? 'down' : dx > 14 ? 'right' : dx < -14 ? 'left' : null
  function move(e: RPointerEvent<HTMLDivElement>) {
    const G = g.current; if (!G) return
    const dx = e.clientX - G.x, dy = e.clientY - G.y
    G.h.push([e.clientX, e.clientY, performance.now()]); if (G.h.length > 6) G.h.shift()
    const d = dirOf(dx, dy), over = d === 'up' ? -dy > TH : d === 'down' ? dy > TH : Math.abs(dx) > TH
    if (over !== G.over) { G.over = over; if (over) buzz(6) }
    setDrag({ dx, dy, top: G.top })
  }
  function up(e: RPointerEvent<HTMLDivElement>) {
    const G = g.current; g.current = null; if (!G) return
    const dx = e.clientX - G.x, dy = e.clientY - G.y
    const [x0, y0, t0] = G.h[0], dt = Math.max(1, performance.now() - t0), vx = (e.clientX - x0) / dt, vy = (e.clientY - y0) / dt
    if (Math.abs(dx) < 6 && Math.abs(dy) < 6) { setDrag(null); setFlip((f) => !f); buzz(6); return }
    const d = dirOf(dx, dy)
    if (d === 'up' && (-dy > TH || (vy < -0.5 && -dy > 36))) commit('up')
    else if (d === 'down' && (dy > TH || (vy > 0.5 && dy > 36))) commit('down')
    else if ((d === 'left' || d === 'right') && (Math.abs(dx) > TH || (Math.abs(vx) > 0.5 && Math.abs(dx) > 36))) commit(d)
    else setDrag(null)
  }

  const dx = drag ? drag.dx : 0, dy = drag ? drag.dy : 0, sgn = drag && !drag.top ? -1 : 1
  const lean = fly || (drag ? dirOf(dx, dy) : null)
  const p = lean === 'up' ? Math.min(1, -dy / TH) : lean === 'down' ? Math.min(1, dy / TH) : Math.min(1, Math.abs(dx) / TH)
  let tf: string, tr: string
  if (fly === 'up') { tf = `translate(${dx * 0.4}px,${-cw * 2.2}px) scale(1.06) rotate(${dx * 0.02}deg)`; tr = 'transform 380ms cubic-bezier(.5,-0.25,.6,1), opacity 380ms' }
  else if (fly === 'down') { tf = `translate(${dx * 0.4}px,${cw * 2}px) scale(.96) rotate(${dx * 0.02}deg)`; tr = 'transform 320ms cubic-bezier(.5,0,.75,0), opacity 320ms' }
  else if (fly) { const d = fly === 'right' ? 1 : -1; tf = `translate(${d * cw * 1.7}px,${dy + 30}px) rotate(${d * 26 * sgn}deg)`; tr = 'transform 300ms cubic-bezier(.25,.6,.35,1)' }
  else if (back === 'up') { tf = `translateY(${-cw * 2}px) scale(1.06)`; tr = 'none' }
  else if (back === 'down') { tf = `translateY(${cw * 2}px) scale(.96)`; tr = 'none' }
  else if (back) { const d = back === 'right' ? 1 : -1; tf = `translate(${d * cw * 1.5}px,-20px) rotate(${d * 20}deg)`; tr = 'none' }
  else if (drag && lean === 'down') { tf = `translate(${dx * 0.5}px,${dy}px) scale(${1 - p * 0.03})`; tr = 'none' }
  else if (drag && lean === 'up') { tf = `translate(${dx * 0.5}px,${dy}px) scale(${1 + p * 0.05})`; tr = 'none' }
  else if (drag) { tf = `translate(${dx}px,${dy * 0.3}px) rotate(${dx * 0.065 * sgn}deg)`; tr = 'none' }
  else { tf = 'none'; tr = 'transform 460ms cubic-bezier(.3,1.45,.5,1)' }
  const under = fly ? 1 : 0.95 + 0.05 * p
  const kn = LIST_NAME[kind].toLowerCase()
  const peek = lean === 'left' ? nextL : lean ? nextR : null
  const seenWord = kind === 'film' ? 'Already seen' : 'Already read'
  const cur = st.cur

  return (
    <div className={'pk' + (lean ? ' lean-' + lean : '')} style={{ '--p': fly ? 1 : p } as CSSProperties}>
      <div className="pk-hd">
        <h1>{kind === 'film' ? 'What to watch next' : 'What to read next'}</h1>
      </div>
      <div className="pk-stage">
        <Ambient c={peek && p > 0.5 ? peek : cur} />
        <div className="pk-slot" ref={slot}>
          {cur ? <>
            <div className="pk-card pk-deep"><CardBack /></div>
            <div className="pk-card pk-under" style={{ transform: `translateY(${-(1 - under) * 260}px) scale(${under})` }}>
              <div className={'pk-layer' + (!lean ? ' on' : '')}><CardBack /></div>
              {nextR && <div className={'pk-layer' + (lean === 'right' || lean === 'up' || lean === 'down' ? ' on' : '')}><Face c={nextR} w={cw} why={whyOf(cur, nextR, lean === 'up' || lean === 'down' ? lean : 'right')} /></div>}
              {nextL && <div className={'pk-layer' + (lean === 'left' ? ' on' : '')}><Face c={nextL} w={cw} why={whyOf(cur, nextL, 'left')} /></div>}
            </div>
            <div key={cur.id} className={'pk-card pk-top' + (drag ? ' held' : '') + (fly === 'up' || fly === 'down' ? ' gone' : '') + (coach ? ' demo' : '')} style={{ transform: tf, transition: tr }}
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { g.current = null; setDrag(null) }}>
              <Face c={cur} w={cw} why={st.why} flip={flip} sx={dx} saved={isSaved(cur)} onPass={() => commit('left')} onLove={() => commit('right')} />
              <div className="pk-stamp l" style={{ opacity: lean === 'left' ? p : 0 }}>Not for me</div>
              <div className="pk-stamp r" style={{ opacity: lean === 'right' ? p : 0 }}>{LIST_NAME[kind]}</div>
              <div className="pk-stamp u" style={{ opacity: lean === 'up' ? p : 0 }}>{seenWord}</div>
              <div className="pk-stamp d" style={{ opacity: lean === 'down' ? p : 0 }}>Skip</div>
            </div>
            {coach && !gate && <Coach kind={kind} onDone={endCoach} />}
            {gate && <Gate kind={kind} saved={mine} onClose={gate === 'soft' ? () => setGate(null) : undefined} />}
          </> : !failed && phase !== 'done' && !(guest && gate === 'hard') ? (
            <div className="pk-card pk-deep"><CardBack /></div>
          ) : guest ? <Gate kind={kind} saved={mine} /> : (
            <div className="pk-card pk-end">
              <Logo size={26} />
              <h3>{failed ? "Couldn't deal more cards." : "You've seen everything we have."}</h3>
              <p>
                {mine.length ? mine.length + ' saved to your ' + kn + '. ' : ''}
                {failed ? 'Check your connection and try again.' : kind === 'film' ? 'New films come in every day.' : 'New books come in every day.'}
              </p>
              <div className="r">
                {failed && <button className="f-btn f-btn--ink" onClick={() => setFailed(false)}>Try again</button>}
                {mine.length > 0 && <button className="f-btn f-btn--ghost" onClick={() => openList(kind)}>Open {kn}</button>}
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="pk-ctl">
        <button className="pk-sm" onClick={undo} disabled={!st.hist.length || !!gate} aria-label="Undo"><Icon name="undo" size={18} /></button>
        <div className="mid">
          <button className="pk-big no" onClick={() => commit('left')} disabled={!cur || !!gate} aria-label="Not for me"><Icon name="close" size={26} /></button>
          <button className="pk-skip" onClick={() => commit('down')} disabled={!cur || !!gate} aria-label="Skip for now" title="Skip for now"><Icon name="skip" size={17} /></button>
          <button className="pk-mid seen" onClick={() => commit('up')} disabled={!cur || !!gate} aria-label={seenWord}><Icon name="eye" size={20} /></button>
          <button className="pk-big yes" onClick={() => commit('right')} disabled={!cur || !!gate} aria-label={'Add to ' + kn}><Icon name="heart" size={25} /></button>
        </div>
        <button className={'pk-pile' + (pop ? ' pop' : '')} key={pop} onClick={() => (guest ? setGate((g) => g ?? 'soft') : openList(kind))} aria-label={LIST_NAME[kind]}>
          <span className="st">
            {mine.slice(0, 3).reverse().map((it, i, a) => (
              <span key={it.film?.id ?? it.book?.id} className="th" style={{ '--r': [-8, 4, -2][a.length - 1 - i] + 'deg', '--i': a.length - 1 - i } as CSSProperties}><ListArt it={it} w={34} /></span>
            ))}
            {!mine.length && <span className="th empty"><Icon name="bookmark" size={14} /></span>}
          </span>
          <b>{mine.length}</b>
        </button>
      </div>
      <div className="pk-keys"><span><kbd>←</kbd> not for me</span><span><kbd>↑</kbd> {seenWord.toLowerCase()}</span><span><kbd>→</kbd> add to {kn}</span><span><kbd>↓</kbd> skip</span><span><kbd>space</kbd> details</span><span><kbd>z</kbd> undo</span></div>
    </div>
  )
}
