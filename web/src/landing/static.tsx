// Build-time only (scripts/build-landing.mjs); never hot reloaded.
/* oxlint-disable react/only-export-components */
/* The static landing page: the app's guest shell (navbar, bottom tabs on
   phones) around <Landing>, rendered to HTML at build time by
   scripts/build-landing.mjs. No React in the browser: static-entry.ts wires
   up the links and behavior.ts.

   `app` is where the app lives: '' when the API serves this page at /, or a
   full origin if the landing moves to its own domain. */

import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { Icon } from '../components/Icon'
import { Logo } from '../components/Logo'
import { COPY, type Media } from './content'
import { FilmsHint, Landing } from './Landing'

export type Urls = { home: Record<Media, string>; explore: Record<Media, string>; guide: string; login: string; add: Record<Media, string> }

export function urls(app: string): Urls {
  return {
    home: { books: `${app}/`, films: `${app}/?m=films` },
    explore: { books: `${app}/explore`, films: `${app}/explore/films` },
    guide: `${app}/guide`,
    login: `${app}/login`,
    add: { books: `${app}/?add=scan`, films: `${app}/?m=films&addfilm=search` },
  }
}

const SITE = 'https://dora.you.et'

const DESCRIPTION = 'Dora is a free, open source app for the books you own and the films you watch. Ask Dora about any title and it reads your shelf and ratings to say get it, watch it or skip it.'

// The design's structured data (folio/Dora Desktop v2.html), on our domain.
const LD = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication', name: 'Dora', url: SITE + '/', applicationCategory: 'LifestyleApplication', operatingSystem: 'Web, iOS, Android', isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      description: "Dora keeps a record of the books you own and the films you watch. Ask Dora about a title you don't own yet and it reads your shelf, ratings and notes to say get it, watch it or skip it, with a short reason and two scores out of 5.",
      featureList: ['Ask Dora for books: get it or skip it', 'Ask Dora for films: watch it or skip it', 'Verdicts built from your ratings, notes, pins and reading status', 'Books inform film verdicts and films inform book verdicts', 'Paste a messy list of films and match each line to a real film', 'Barcode and ISBN scanning', 'Diary with 1 to 10 ratings across six criteria', 'Tags, pins, hauls and public or private shelves'],
    },
    {
      '@type': 'FAQPage',
      mainEntity: [
        ['What is Dora?', "Dora is a free, open source app for keeping a record of the books you own and the films you watch, with a diary for ratings and notes. Ask Dora tells you whether a title you don't own yet suits your taste."],
        ['How does Dora decide if I should buy a book or watch a film?', 'Dora reads your shelf: your ratings first, then your notes, pins and reading or watching status, what you own by the same author or director, and your other shelf. It judges the real catalogue record and gives a verdict, a short reason naming titles you own, and two scores out of 5.'],
        ['Does Dora recommend things on its own?', 'No. There is no feed and nothing is pushed to you. Dora only answers when you ask about a specific title.'],
        ['What if my shelf is empty?', 'Dora says so honestly instead of guessing. A likely rating only appears when Dora is fairly confident.'],
        ['Where does the data come from?', 'Book records come from Open Library and film records from IMDb data. Barcode scanning and search are ordinary lookups.'],
        ['Is Dora free?', 'Yes. Dora is free and open source.'],
      ].map(([name, text]) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } })),
    },
  ],
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** Everything in <head> but the stylesheet, which the build inlines. */
export function head(media: Media) {
  const title = COPY[media].title
  const url = media === 'films' ? SITE + '/?m=films' : SITE + '/'
  return `<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(DESCRIPTION)}" />
<link rel="canonical" href="${url}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Dora" />
<meta property="og:title" content="Dora: ask your shelf before you buy a book or watch a film" />
<meta property="og:description" content="Keep a record of your books and films. Ask Dora about any title and get a verdict built from your own ratings, notes and shelf." />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="${SITE}/icons/dora-512.png" />
<meta name="twitter:card" content="summary" />
<meta name="twitter:title" content="Dora: get it or skip it? Ask your shelf" />
<meta name="twitter:description" content="A free, open source record of your books and films that tells you if the next one is for you." />
<meta name="robots" content="index,follow" />
<meta name="theme-color" content="#0E0D0B" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-title" content="Dora" />
<link rel="manifest" href="/manifest.webmanifest" />
<link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png" />
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
<link rel="preload" href="/fonts/schibsted-grotesk-latin.woff2" as="font" type="font/woff2" crossorigin />
<link rel="preload" href="/fonts/big-shoulders-display-latin.woff2" as="font" type="font/woff2" crossorigin />
<link rel="preload" href="${COPY[media].picks[1].src}" as="image" fetchpriority="high" />
<script type="application/ld+json">${JSON.stringify(LD).replace(/</g, '\\u003c')}</script>
<script>
  // Before first paint, as the app does: the stored theme (lib/theme.ts) and
  // the phone layout below 900px (lib/theme.ts useMobileShell).
  (function () {
    var h = document.documentElement;
    try { if (localStorage.getItem('dora-theme') === 'dark') h.classList.add('th-night') } catch (e) {}
    if (!matchMedia('(min-width: 900px)').matches) h.classList.add('mob');
  })();
</script>`
}

function A({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return <a href={href} className={className}>{children}</a>
}

/** The app's guest navbar (layout/AppLayout.tsx) with plain links. */
function Shell({ media, u }: { media: Media; u: Urls }) {
  const prefixed = ({ href, ...p }: { href: string; className?: string; children: ReactNode }) =>
    <A href={(href === '/' ? u.home[media] : href.startsWith('/explore') ? u.explore[media] : href === '/guide' ? u.guide : href)} {...p} />
  return (
    <div className="d-app f-grain kc th-brand v2">
      {/* copies the classes the <head> script put on <html> onto the shell */}
      <script dangerouslySetInnerHTML={{ __html: "(function(a,h){['th-night','mob'].forEach(function(c){if(h.classList.contains(c))a.classList.add(c)})})(document.currentScript.parentElement,document.documentElement)" }} />
      <header className="app-top">
        <div className="d-nav">
          <a href={u.home[media]} aria-label="Dora home" className="home-link"><Logo size={21} /></a>
          <nav className="d-navlinks">
            <a href={u.home[media]} className="d-navlink on" aria-current="page">Home</a>
            <a href={u.explore[media]} className="d-navlink">Explore</a>
            <a href={u.guide} className="d-navlink">Guide</a>
          </nav>
          <div style={{ flex: 1 }} />
          <div className="m-switch" data-on={media} role="tablist" aria-label="Library">
            <span className="thumb" aria-hidden="true" />
            {([['books', 'Books', 'bookopen'], ['films', 'Films', 'film']] as const).map(([id, label, icon]) => (
              <button key={id} role="tab" aria-selected={media === id} className={media === id ? 'on' : ''} data-go={u.home[id]}
                title={`Show ${label.toLowerCase()} · press ${label[0]}`}>
                <Icon name={icon} size={15} sw={1.7} />{label}
              </button>
            ))}
          </div>
          {media === 'books' && <FilmsHint />}
          <button className="f-btn f-btn--amber d-addbtn" style={{ padding: '10px 16px' }} data-go={u.add[media]}>
            <Icon name="plus" size={18} sw={1.9} /> {media === 'films' ? 'Add film' : 'Add book'}
          </button>
          <a href={u.login} className="f-btn f-btn--ink">Sign in</a>
        </div>
      </header>
      <main className="d-scroll"><div className="d-wrap"><div className="f-swap"><Landing media={media} A={prefixed} /></div></div></main>
      <nav className="mob-tabs">
        <a href={u.home[media]} className="on" aria-current="page"><Icon name="home" size={21} sw={2} /><span>Home</span></a>
        <a href={u.explore[media]}><Icon name="compass" size={21} sw={1.6} /><span>Explore</span></a>
      </nav>
    </div>
  )
}

/** The page's <body> content, and the data the entry script reads from <html>. */
export function body(media: Media, app: string) {
  const u = urls(app)
  return {
    html: renderToStaticMarkup(<Shell media={media} u={u} />),
    data: { cta: u.add[media], books: u.home.books, films: u.home.films },
  }
}
