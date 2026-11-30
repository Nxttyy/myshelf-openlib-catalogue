/* What moves on the landing page (landing/Landing.tsx), as plain DOM code so
   the app and the static page (no React there) share it. From the design's
   folio/landing.jsx: AskDemo (pick a sample, "Reading your shelf" for
   850ms, then its verdict), Rating (drag the shape), the hero's "See how
   Dora decides", and FilmsHint. */

import { WORD, average, cl } from '../lib/diary'

/** Wire up a rendered <Landing>. `ctaHref`: where the call-to-action buttons
    go when there's no app to open the add dialog (the static page).
    Returns a cleanup for the app's unmount. */
export function initLanding(root: HTMLElement, { ctaHref }: { ctaHref?: string } = {}) {
  const timers: number[] = []

  if (ctaHref) root.querySelectorAll('[data-cta]').forEach((b) => b.addEventListener('click', () => { location.href = ctaHref }))

  // See how Dora decides: the Ask demo, 24px under the sticky header.
  root.querySelector('[data-ld-how]')?.addEventListener('click', () => {
    const el = root.querySelector<HTMLElement>('#ld-ask')
    if (!el) return
    const header = document.querySelector('.app-top')?.getBoundingClientRect().bottom ?? 0
    window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - header - 24, behavior: 'smooth' })
  })

  // Ask demo
  const ask = root.querySelector<HTMLElement>('[data-ld-ask]')
  if (ask) {
    const rows = [...ask.querySelectorAll<HTMLElement>('.ld-row')]
    const stage = ask.querySelector<HTMLElement>('.ld-stage')!
    const verdicts = [...stage.querySelectorAll<HTMLElement>('.ld-verdict')]
    const think = stage.querySelector<HTMLElement>('.ld-think')!
    let sel = 0, busy = false
    rows.forEach((row, i) => row.addEventListener('click', () => {
      if (i === sel && !busy) return
      sel = i
      rows.forEach((r, j) => { r.classList.toggle('on', j === i); r.setAttribute('aria-selected', String(j === i)) })
      verdicts.forEach((v, j) => { v.hidden = j !== i })
      busy = true
      stage.classList.add('busy')
      think.setAttribute('aria-hidden', 'false')
      timers.forEach(clearTimeout)
      // dropping .busy restarts the verdict's rise-in animation, as the
      // design's remount does
      timers.push(window.setTimeout(() => { busy = false; stage.classList.remove('busy'); think.setAttribute('aria-hidden', 'true') }, 850))
    }))
  }

  // Rating shape: the same geometry as components/DiaryLog.tsx Poly.
  const rate = root.querySelector<HTMLElement>('[data-ld-rate]')
  const svg = rate?.querySelector<SVGSVGElement>('svg.dl-poly')
  if (rate && svg) {
    const vals = rate.dataset.ldRate!.split(',').map(Number)
    const n = vals.length, W = 340, C = 170, R = 112
    const ang = (i: number) => (-90 + i * 360 / n) * Math.PI / 180
    const pt = (i: number, v: number) => [C + Math.cos(ang(i)) * R * v / 10, C + Math.sin(ang(i)) * R * v / 10]
    const shapes = svg.querySelectorAll('polygon.dl-anim'), dots = svg.querySelectorAll('circle'), nums = svg.querySelectorAll('text.dl-axv')
    const ctr = svg.querySelector('text.dl-ctr')!
    const labels = [...svg.querySelectorAll('text.dl-axl')].map((t) => t.textContent!.charAt(0) + t.textContent!.slice(1).toLowerCase())
    const word = rate.querySelector<HTMLElement>('[data-ld-word]')!, score = rate.querySelector<HTMLElement>('[data-ld-score]')!
    function draw() {
      const avg = average(vals)
      const points = vals.map((v, i) => pt(i, v).join(',')).join(' ')
      shapes.forEach((s) => s.setAttribute('points', points))
      dots.forEach((d, i) => { const [x, y] = pt(i, vals[i]); d.setAttribute('cx', String(x)); d.setAttribute('cy', String(y)) })
      nums.forEach((t, i) => { t.textContent = String(vals[i]) })
      ctr.textContent = avg.toFixed(1)
      svg!.setAttribute('aria-label', labels.map((l, i) => `${l} ${vals[i]}`).join(', '))
      word.textContent = WORD(avg)
      word.className = 'w ' + (avg >= 7 ? 'good' : avg >= 5 ? 'mid' : 'low')
      score.firstChild!.textContent = avg.toFixed(1)
    }
    let axis = 0
    function on(e: PointerEvent, start: boolean) {
      const r = svg!.getBoundingClientRect(), dx = (e.clientX - r.left) * W / r.width - C, dy = (e.clientY - r.top) * W / r.height - C
      if (start) {
        // the axis nearest the pointer is the one being dragged
        const a = Math.atan2(dy, dx)
        let bd = 9
        for (let i = 0; i < n; i++) { const df = Math.abs(Math.atan2(Math.sin(a - ang(i)), Math.cos(a - ang(i)))); if (df < bd) { bd = df; axis = i } }
      }
      const v = cl(Math.round((dx * Math.cos(ang(axis)) + dy * Math.sin(ang(axis))) / R * 10))
      if (v !== vals[axis]) { vals[axis] = v; draw() }
    }
    svg.addEventListener('pointerdown', (e) => { svg.setPointerCapture(e.pointerId); on(e, true) })
    svg.addEventListener('pointermove', (e) => { if (e.buttons) on(e, false) })
  }

  return () => timers.forEach(clearTimeout)
}

const HINT_KEY = 'dora-hint-films'

/** FilmsHint: place it under the navbar's Films switch, or drop it if it
    was dismissed before. Returns a cleanup. */
export function initFilmsHint(hint: HTMLElement, onFilms: () => void) {
  let off = false
  try { off = localStorage.getItem(HINT_KEY) === '1' } catch { /* private mode: show it */ }
  // hidden rather than removed: in the app, React owns the node
  if (off) { hint.style.display = 'none'; return () => {} }
  const nav = hint.closest<HTMLElement>('.d-nav') ?? hint.parentElement!, arw = hint.querySelector<HTMLElement>('.arw')!
  function place() {
    const btn = nav.querySelector('.m-switch button:last-child')
    if (!btn) return
    const n = nav.getBoundingClientRect(), r = btn.getBoundingClientRect(), k = n.width / nav.offsetWidth || 1
    const cx = (r.left + r.width / 2 - n.left) / k, w = Math.min(280, nav.offsetWidth - 24)
    const left = Math.max(12, Math.min(cx - w / 2, nav.offsetWidth - w - 12))
    Object.assign(hint.style, { left: left + 'px', top: (r.bottom - n.top) / k + 12 + 'px', width: w + 'px', visibility: '' })
    arw.style.left = cx - left + 'px'
  }
  function close() {
    hint.style.display = 'none'
    try { localStorage.setItem(HINT_KEY, '1') } catch { /* this visit only */ }
  }
  const go = () => { close(); onFilms() }
  const x = hint.querySelector('.x')!, goBtn = hint.querySelector('.go')!
  x.addEventListener('click', close)
  goBtn.addEventListener('click', go)
  place()
  const t = window.setTimeout(place, 400)
  window.addEventListener('resize', place)
  return () => {
    clearTimeout(t)
    window.removeEventListener('resize', place)
    x.removeEventListener('click', close)
    goBtn.removeEventListener('click', go)
  }
}
