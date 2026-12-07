/* A cover's dominant colour as the theater's tint (folio/pick.jsx
   DoraTone). Drawn to a 20x30 canvas, saturated mid-light pixels weighted
   up. The design loads the image without crossOrigin, so real posters taint
   the canvas and it always falls back; here it asks for CORS (OMDb's Amazon
   posters allow it). */

import { useEffect, useState, type CSSProperties } from 'react'

export type Tone = { base: string; deep: string; glow: string; deep0: string }

const cache: Record<string, Tone> = {}

function mkTone([r, g, b]: number[]): Tone {
  const L = (0.299 * r + 0.587 * g + 0.114 * b) / 255, k = Math.min(1, 0.32 / Math.max(0.05, L))
  const d = [r, g, b].map((v) => Math.round(v * k * 0.55))
  return { base: `rgb(${r},${g},${b})`, deep: `rgb(${d})`, glow: `rgba(${r},${g},${b},.55)`, deep0: `rgba(${d},0)` }
}

const FALLBACK = mkTone([120, 100, 80])
const hexTone = (h: string) => { const n = parseInt(h.slice(1), 16); return mkTone([n >> 16 & 255, n >> 8 & 255, n & 255]) }

/** `fallback` (a hex colour, e.g. the typographic jacket's) stands in when
    there's no image or it can't be read. */
export function useTone(src: string | null, fallback?: string): Tone {
  const FALLBACK_ = fallback ? hexTone(fallback) : FALLBACK
  const [t, setT] = useState<Tone>(() => (src && cache[src]) || FALLBACK_)
  useEffect(() => {
    if (!src) { setT(FALLBACK_); return }
    if (cache[src]) { setT(cache[src]); return }
    let live = true
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = 20; c.height = 30
        const x = c.getContext('2d')!; x.drawImage(img, 0, 0, 20, 30)
        const d = x.getImageData(0, 0, 20, 30).data
        let r = 0, g = 0, bb = 0, w = 0
        for (let i = 0; i < d.length; i += 4) {
          const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2])
          const s = (mx - mn) / 255, l = mx / 255
          const wt = 0.08 + s * s * 4 * (l > 0.12 && l < 0.97 ? 1 : 0.1)
          r += d[i] * wt; g += d[i + 1] * wt; bb += d[i + 2] * wt; w += wt
        }
        cache[src] = mkTone([r / w, g / w, bb / w].map(Math.round))
        if (live) setT(cache[src])
      } catch { /* tainted canvas: keep the fallback */ }
    }
    img.src = src
    return () => { live = false }
  }, [src, fallback])
  return t
}

export const toneVars = (t: Tone) => ({ '--t': t.base, '--td': t.deep, '--tg': t.glow, '--td0': t.deep0 }) as CSSProperties
