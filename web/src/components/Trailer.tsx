/* The trailer theater and its drawer banner (folio/trailer.jsx). One
   overlay for the whole app: a centred theater on desktop, a bottom sheet
   you swipe down to close on phones, tinted by the poster.

   The design embeds one YouTube video. Here the frame holds every video IMDb
   has for the film (trailers first, then clips) in a swipeable strip, played
   in our own <video> straight from IMDb's CDN. Only when IMDb has none does
   Play fall back to the design's YouTube search. */

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { useFilmVideos } from '../api/films'
import { useMe } from '../api/me'
import type { Film, FilmVideo } from '../api/types'
import { useOverlay } from '../lib/overlay'
import { toneVars, useTone } from '../lib/tone'
import { hm, trailerItem, useOpenTrailer, useTrailerItem, youtubeSearch, type TrailerItem } from '../lib/trailer'
import { useIsDesktop } from '../lib/useMediaQuery'
import { Icon } from './Icon'
import { ListToggle } from './Lists'

const PLAY = 'M8 5.5v13a1 1 0 0 0 1.5.86l10.6-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z'
const Play = ({ size }: { size: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path d={PLAY} fill="currentColor" /></svg>
)

// Phones get 720p to spare data; desktop the sharpest there is.
const PHONE = ['720p', '480p', 'sd', '1080p']
const DESKTOP = ['1080p', '720p', '480p', 'sd']
const pick = (v: FilmVideo, order: string[]) => order.map((q) => v.mp4[q]).find(Boolean)

const clock = (s: number | null | undefined) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : null)

/** Mounted once in the app shell while ?trailer= is set. */
export default function TrailerTheater() {
  const { value, close } = useOverlay('trailer')
  const it = useTrailerItem()
  const item = it && it.imdbId === value ? it : null
  // A reload or pasted link: the URL has the ID but not the film. Drop it.
  useEffect(() => { if (value && !item) close() }, [value, item])
  return item ? <Theater key={item.imdbId} it={item} onClose={close} /> : null
}

function Theater({ it, onClose }: { it: TrailerItem; onClose: () => void }) {
  const desktop = useIsDesktop()
  const { data: me } = useMe()
  const tone = useTone(it.src)
  const { data, isPending } = useFilmVideos(it.imdbId)
  const videos = data?.videos ?? []
  const none = !isPending && videos.length === 0
  const [active, setActive] = useState(0)
  const [playing, setPlaying] = useState<number | null>(null)
  const [wantPlay, setWantPlay] = useState(false)
  const [dy, setDy] = useState(0)
  const [closing, setClosing] = useState(false)
  const drag = useRef<{ y: number } | null>(null)
  const track = useRef<HTMLDivElement>(null)

  function close() { setClosing(true); setTimeout(onClose, 220) }

  function play(i: number) {
    if (isPending) { setWantPlay(true); return }
    if (none) { window.open(youtubeSearch(it), '_blank', 'noopener'); return }
    setPlaying(i)
  }
  // Play pressed before the list arrived.
  useEffect(() => { if (wantPlay && !isPending) { setWantPlay(false); play(0) } })

  function go(i: number) {
    const el = track.current
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' })
  }
  function onScroll() {
    const el = track.current
    if (!el) return
    const i = Math.round(el.scrollLeft / el.clientWidth)
    if (i !== active) setActive(i)
    // Swiping away stops the one playing.
    if (playing !== null && playing !== i) setPlaying(null)
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Capture phase on window, so the film drawer underneath keeps its Escape.
      if (e.key === 'Escape') { e.stopPropagation(); close() }
      else if (e.key === ' ' && playing === null && !(e.target instanceof HTMLVideoElement)) { e.preventDefault(); play(active) }
      else if (e.key === 'ArrowRight' && playing === null) go(Math.min(active + 1, videos.length - 1))
      else if (e.key === 'ArrowLeft' && playing === null) go(Math.max(active - 1, 0))
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })

  const down = (e: PointerEvent) => { if (e.button > 0) return; drag.current = { y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId) }
  const move = (e: PointerEvent) => { if (drag.current) setDy(Math.max(0, e.clientY - drag.current.y)) }
  const up = () => { if (!drag.current) return; drag.current = null; if (dy > 110) close(); else setDy(0) }

  const meta = [it.year, hm(it.mins), it.by].filter(Boolean).join('  ·  ')
  const order = desktop ? DESKTOP : PHONE
  const cur = videos[active]

  return (
    <div className={'tr' + (closing ? ' out' : '')} style={toneVars(tone)}>
      <div className="tr-bg" onClick={close}>{it.src && <img src={it.src} alt="" />}</div>
      <div className="tr-sheet" style={{ transform: dy ? `translateY(${dy}px)` : undefined, transition: drag.current ? 'none' : undefined, opacity: 1 - Math.min(0.5, dy / 600) }}>
        <div className="tr-top" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <span className="grab" />
          <div className="who"><span className="lbl">{videos.length > 1 ? 'Videos' : cur?.kind ?? 'Trailer'}</span><b>{it.title}</b></div>
          <button className="tr-x" onPointerDown={(e) => e.stopPropagation()} onClick={close} aria-label="Close"><Icon name="close" size={20} /></button>
        </div>

        <div className="tr-frame">
          {videos.length > 0 ? (
            <>
              <div className="tr-track" ref={track} onScroll={onScroll}>
                {videos.map((v, i) => (
                  <div className="tr-slide" key={v.vi}>
                    {playing === i ? (
                      <video src={pick(v, order)} poster={v.thumb ?? undefined} controls autoPlay playsInline />
                    ) : (
                      <button className="tr-still" onClick={() => play(i)} aria-label={`Play ${v.name}`}>
                        {v.thumb
                          ? <img className="thumb" src={v.thumb} alt="" loading={i < 2 ? 'eager' : 'lazy'} />
                          : it.src && <><img className="blur" src={it.src} alt="" /><img className="poster" src={it.src} alt="" /></>}
                        <span className="play"><Play size={30} /></span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {videos.length > 1 && (
                <>
                  <button className="tr-nav prev" onClick={() => go(active - 1)} disabled={active === 0} aria-label="Previous video"><Icon name="chevron_left" size={18} /></button>
                  <button className="tr-nav next" onClick={() => go(active + 1)} disabled={active === videos.length - 1} aria-label="Next video"><Icon name="chevron_right" size={18} /></button>
                </>
              )}
            </>
          ) : (
            <button className="tr-still" onClick={() => play(0)} aria-label={`Play ${it.title} trailer`}>
              {it.src && <img className="blur" src={it.src} alt="" />}
              {it.src && <img className="poster" src={it.src} alt="" />}
              <span className="play"><Play size={30} /></span>
              {none && <span className="ext">Plays on YouTube <Icon name="external" size={12} /></span>}
            </button>
          )}
        </div>

        {cur && (
          <div className="tr-cap">
            <span className="k">{cur.kind}</span>
            <span className="n">{[cur.name, clock(cur.secs)].filter(Boolean).join('  ·  ')}</span>
            {videos.length > 1 && <span className="c">{active + 1} / {videos.length}</span>}
          </div>
        )}

        <div className="tr-info">
          <div className="tx">
            <h2>{it.title}</h2>
            <div className="m">{meta}</div>
          </div>
          {it.rating != null && <div className="sc"><b>{it.rating}</b><span>IMDb</span></div>}
        </div>

        {(me || none) && (
          <div className="tr-acts">
            <ListToggle kind="film" item={it.film} own={it.own} bare />
            {none && <a className="tr-yt" href={youtubeSearch(it)} target="_blank" rel="noreferrer"><Icon name="external" size={15} /> YouTube</a>}
          </div>
        )}
      </div>
    </div>
  )
}

/** The play chip on a swipe card (folio/trailer.jsx TrailerChip). Stops the
    pointer so pressing it doesn't start a drag. */
export function TrailerChip({ f }: { f: Film }) {
  const open = useOpenTrailer()
  return (
    <button className="tr-chip" aria-label={'Play the trailer for ' + f.title}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); open(trailerItem(f)) }}>
      <span className="pl"><Play size={12} /></span>Trailer
    </button>
  )
}

/** "Watch the trailer" under the film record's header. */
export function TrailerBanner({ f, own = false }: { f: Film; own?: boolean }) {
  const open = useOpenTrailer()
  return (
    <button className="tr-banner" onClick={() => open(trailerItem(f, own))}>
      <span className="still">{f.poster_url && <img src={f.poster_url} alt="" />}<span className="pl"><Play size={16} /></span></span>
      <span className="t"><b>Watch the trailer</b><i>{[f.year, f.director].filter(Boolean).join(' · ')}</i></span>
      <Icon name="arrow_right" size={16} />
    </button>
  )
}
