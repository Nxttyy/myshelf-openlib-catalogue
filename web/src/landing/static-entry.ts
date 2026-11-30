/* The static landing page's only script (static.tsx renders the page; the
   build inlines this). The app's navbar buttons become links, B and F switch
   libraries as they do in the app, and the shell follows the 900px phone
   breakpoint. The rest is behavior.ts, shared with the app. */

import { initFilmsHint, initLanding } from './behavior'

const data = document.documentElement.dataset as { cta: string; books: string; films: string }
const go = (href: string) => { location.href = href }

initLanding(document.querySelector<HTMLElement>('[data-ld-root]')!, { ctaHref: data.cta })

document.querySelectorAll<HTMLElement>('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go!)))

const hint = document.querySelector<HTMLElement>('[data-ld-hint]')
if (hint) initFilmsHint(hint, () => go(data.films))

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
  const on = document.querySelector('.m-switch')?.getAttribute('data-on')
  if ((e.key === 'b' || e.key === 'B') && on !== 'books') go(data.books)
  else if ((e.key === 'f' || e.key === 'F') && on !== 'films') go(data.films)
})

const desktop = matchMedia('(min-width: 900px)')
desktop.addEventListener('change', () => {
  const mob = !desktop.matches
  document.documentElement.classList.toggle('mob', mob)
  document.querySelector('.d-app')?.classList.toggle('mob', mob)
})
