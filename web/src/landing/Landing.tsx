/* The landing page, from the design's folio/landing.jsx: hero with the cover
   fan and a sample verdict, the Ask demo, the rating shape, the pasted film
   list (films only), the catalogue card, questions, and the closing call.

   Markup only, with no React state: the same tree renders inside the app
   (routes/Home.tsx) and is prerendered to the static landing page
   (scripts/build-landing.mjs). What moves (picking a sample title, dragging
   the shape, the films hint) is landing/behavior.ts, plain DOM code both
   share. Links go through `A`, so the app can use its router and the static
   page plain <a>s. */

import type { ReactElement, ReactNode } from 'react'
import { Poly } from '../components/DiaryLog'
import { Icon } from '../components/Icon'
import { Logo } from '../components/Logo'
import { CFG, WORD, average } from '../lib/diary'
import { CARD, COPY, MATCHED, PASTE, ART, faq, type Art, type Ask, type Item, type Media } from './content'

export type LinkComponent = (p: { href: string; className?: string; children: ReactNode }) => ReactElement

/** `onCta`: the app opens its add dialog; the static page leaves it out and
    behavior.ts follows the page's data-cta-href instead. */
export type LandingProps = { media: Media; onCta?: () => void; A: LinkComponent }

function Rich({ s }: { s: string }) {
  return <>{s.split('**').map((p, i) => (i % 2 ? <b key={i}>{p}</b> : p))}</>
}

function Dots({ n }: { n: number }) {
  return <span className="t-dots" aria-label={n + ' out of 5'}>{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= n ? 'on' : ''} />)}</span>
}

/** The design's ImgCover. Only the hero's images load at once. */
function ImgCover({ item, w, eager }: { item: Pick<Item, 'title' | 'src'>; w: number; eager?: boolean }) {
  return (
    <div className="ld-img" style={{ width: w, height: w * 1.5 }}>
      <img src={item.src} alt={item.title + ' cover'} loading={eager ? 'eager' : 'lazy'} decoding="async" />
    </div>
  )
}

function Statue({ art, cls, eager }: { art: Art; cls: string; eager?: boolean }) {
  return <img className={'ld-statue ' + cls} src={art.src} width={art.w} height={art.h} alt="" aria-hidden="true" loading={eager ? 'eager' : 'lazy'} decoding="async" />
}

function Cta({ media, onCta }: { media: Media; onCta?: () => void }) {
  const c = COPY[media]
  return <button className="f-btn f-btn--amber" data-cta onClick={onCta}><Icon name={c.ctaIcon} size={18} sw={1.8} /> {c.cta}</button>
}

function Verdict({ a, big, hidden }: { a: Ask; big?: boolean; hidden?: boolean }) {
  return (
    <div className={'ld-verdict' + (big ? ' big' : '')} hidden={hidden}>
      <div className="ld-v-top">
        <span className={'ld-v-kind ' + a.kind}><span className="vdot" />{a.verdict}</span>
        {a.rate && <span className="ld-v-rate">You'd likely rate it <b>{a.rate}/10</b></span>}
      </div>
      {big ? (
        <div className="ld-v-meters">
          {([['Close to your taste', a.close], ['Good stretch for you', a.stretch]] as const).map(([l, n]) => (
            <div className="ld-meter" key={l}>
              <div className="lb">{l}</div>
              <div className="bar">{[1, 2, 3, 4, 5].map((k) => <b key={k} className={k <= n ? 'on' : ''} />)}</div>
              <div className="num">{n}<i>/5</i></div>
            </div>
          ))}
        </div>
      ) : (
        <div className="ld-v-scores"> <div className="t-srow"><span>Close to your taste</span><Dots n={a.close} /></div> <div className="t-srow"><span>Good stretch for you</span><Dots n={a.stretch} /></div> </div>
      )}
      <p className="ld-v-why"><Rich s={a.why} /></p>
    </div>
  )
}

function Hero({ media, onCta }: { media: Media; onCta?: () => void }) {
  const c = COPY[media], a = c.asks[0]
  return (
    <section className="d-hero ld-hero" aria-labelledby="ld-h1">
      <Statue art={c.statue} cls="ld-statue--hero" eager />
      <div>
        <h1 id="ld-h1">{c.h1}</h1>
        <p className="ld-sub">{c.sub}</p>
        <div className="ld-ctas">
          <Cta media={media} onCta={onCta} />
          <button className="f-btn f-btn--ghost" data-ld-how>See how Dora decides</button>
        </div>
        <div className="ld-fine">Free and open source. No feed, no ads.</div>
      </div>
      <div className="ld-heroart">
        <div className="d-fan" aria-hidden="true">
          {c.picks.map((p, i) => {
            const rot = [-12, 2, 13][i], x = [-40, 90, 220][i], y = [40, 0, 60][i], z = i === 1 ? 3 : 1
            return <div key={i} style={{ position: 'absolute', left: x, top: y, transform: `rotate(${rot}deg)`, zIndex: z }}><ImgCover item={p} w={196} eager /></div>
          })}
        </div>
        <div className="ld-heroask">
          <div className="ld-q"><Logo size={11} /><span>{a.item.title}</span><em>{c.q}</em></div>
          <Verdict a={a} />
        </div>
      </div>
    </section>
  )
}

function AskDemo({ media }: { media: Media }) {
  const c = COPY[media]
  return (
    <section className="ld-sec" id="ld-ask" aria-labelledby="ld-ask-h" data-ld-ask>
      <div className="ld-hd">
        <h2 id="ld-ask-h">Ask about any {c.noun}.</h2>
      </div>
      <div className="ld-demo">
        <div className="ld-list" role="listbox" aria-label={'Sample ' + c.nouns}>
          {c.asks.map((x, i) => (
            <button key={i} role="option" aria-selected={i === 0} className={'ld-row' + (i === 0 ? ' on' : '')} data-i={i}>
              <ImgCover item={x.item} w={44} />
              <span className="m"><span className="t">{x.item.title}</span><span className="a">{x.item.by}</span></span>
              <span className="t-ask">Ask <Logo size={9} /></span>
            </button>
          ))}
        </div>
        <div className="ld-answer" aria-live="polite">
          <div className="ld-stage">
            {c.asks.map((x, i) => <Verdict key={i} a={x} big hidden={i !== 0} />)}
            <div className="ld-think" aria-hidden="true"><i /><i /><i /><span className="tx">Reading your shelf</span></div>
          </div>
        </div>
      </div>
    </section>
  )
}

const wordClass = (avg: number) => 'w ' + (avg >= 7 ? 'good' : avg >= 5 ? 'mid' : 'low')

function Rating({ media }: { media: Media }) {
  const films = media === 'films', c = COPY[media], a = c.asks[0]
  const crit = CFG[films ? 'film' : 'book'].crit.map(([, l]) => l)
  const vals = c.vals, avg = average(vals)
  return (
    <section className="ld-sec ld-rate ld-reads-sec" aria-labelledby="ld-rate-h" data-ld-rate={vals.join(',')}>
      <Statue art={c.rateStatue} cls="ld-statue--reads" />
      <div className="ld-rate-copy">
        <div className="ld-hd">
          <h2 id="ld-rate-h">A score with a shape.</h2>
          <p>Rate {crit.slice(0, 5).join(', ').toLowerCase()} and {crit[5].toLowerCase()} from 1 to 10. The shape is your rating, and every one sharpens Dora's next answer.</p>
        </div>
        <div className="ld-rate-card">
          <ImgCover item={a.item} w={64} />
          <div className="m"><div className="t">{a.item.title}</div><div className="a">{a.item.by}</div><div className={wordClass(avg)} data-ld-word>{WORD(avg)}</div></div>
          <div className="sc" data-ld-score>{avg.toFixed(1)}<i>/10</i></div>
        </div>
      </div>
      <div className="ld-rate-poly dl">
        <Poly crit={crit} vals={vals} avg={avg} live />
        <div className="ld-drag"><Icon name="arrow_right" size={13} sw={2} /> Drag any point</div>
        <ul className="ld-rate-facts">
          <li><Icon name="history" size={16} sw={1.8} /> {films ? 'Rewatches' : 'Rereads'} counted, never overwritten</li>
          <li><Icon name="edit" size={16} sw={1.8} /> Logged with the date, where, and who with</li>
        </ul>
      </div>
    </section>
  )
}

function PasteList({ onCta }: { onCta?: () => void }) {
  return (
    <section className="ld-sec" aria-labelledby="ld-paste-h">
      <div className="ld-hd">
        <h2 id="ld-paste-h">A messy list in. Real films out.</h2>
        <p>Notes, the text from a screenshot, years, alternate titles, IMDb IDs. Dora turns each line into a proper title matched to a real film, and marks any it had to guess.</p>
      </div>
      <div className="ld-paste">
        <div className="ld-paste-in"><div className="f-label">Pasted</div><pre>{PASTE}</pre></div>
        <div className="ld-paste-arrow" aria-hidden="true"><Icon name="arrow_right" size={20} sw={1.8} /></div>
        <div className="ld-paste-out">
          <div className="f-label">Matched · {MATCHED.length}</div>
          {MATCHED.map(([f, guess], i) => (
            <div className="ld-prow" key={i}>
              <ImgCover item={f} w={26} />
              <span className="t">{f.title}<i>{' ' + f.by.split(' · ')[1]}</i></span>
              {guess ? <span className="ld-guess">Guessed</span> : null}
            </div>
          ))}
          <button className="t-ask wide" data-cta onClick={onCta}>Ask <Logo size={9} />: about all of them</button>
        </div>
      </div>
    </section>
  )
}

function Row({ n, note, children }: { n: number; note: string; children: ReactNode }) {
  return <div className="ld-crow"><div className="body">{children}</div><div className="note"><span className="n">{n + 1}</span>{note}</div></div>
}

function Record({ media }: { media: Media }) {
  const k = CARD[media]
  return (
    <section className="ld-sec ld-cat" aria-labelledby="ld-rec-h">
      <div className="ld-hd"><h2 id="ld-rec-h">{k.h}</h2></div>
      <div className="ld-card">
        <div className="ld-card-hole" aria-hidden="true" />
        <Row n={0} note={k.notes[0]}>
          <div className="ld-card-head">
            <ImgCover item={k} w={74} />
            <div><h3>{k.title}</h3><div className="sub">{k.sub}</div><div className="by">{k.by}</div><span className="ld-st"><span className="vdot" />{k.status}</span></div>
          </div>
        </Row>
        <Row n={1} note={k.notes[1]}><div className="ld-tags">{k.tags.map((t) => <span key={t}><i>#</i>{t}</span>)}</div></Row>
        <Row n={2} note={k.notes[2]}><dl className="ld-meta">{k.meta.map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{v}</dd></div>)}</dl></Row>
        <Row n={3} note={k.notes[3]}><div className="ld-foot">{k.foot.map((f, i) => <span key={f}><Icon name={(['eye', 'image', 'pin'] as const)[i]} size={14} sw={1.8} />{f}</span>)}</div></Row>
      </div>
    </section>
  )
}

function Faq({ media }: { media: Media }) {
  return (
    <section className="ld-sec ld-faqsec" aria-labelledby="ld-faq-h">
      <div className="ld-hd"><h2 id="ld-faq-h">Asked often.</h2></div>
      <div className="ld-faq">
        {faq(media === 'films').map(([q, a], i) => (
          <details key={q} open={i === 0}><summary><h3>{q}</h3><Icon name="plus" size={16} sw={1.8} /></summary><p>{a}</p></details>
        ))}
      </div>
    </section>
  )
}

/** The design's Footer, less its preview-only "A mis-shelved page" link. */
export function Footer({ A }: { A: LinkComponent }) {
  return (
    <div className="d-footer">
      <div>
        <Logo size={19} />
        <div className="fine" style={{ marginTop: 14 }}>A record of the books you own and the films you watch. Free and open source.</div>
      </div>
      <div className="cols">
        <div className="col">
          <div className="f-label" style={{ marginBottom: 4 }}>Dora</div>
          <A href="/">Home</A>
          <A href="/explore">Explore</A>
          <A href="/guide">User guide</A>
        </div>
        <div className="col">
          <div className="f-label" style={{ marginBottom: 4 }}>Built on</div>
          <a href="https://openlibrary.org" target="_blank" rel="noreferrer">Open Library <Icon name="external" size={12} /></a>
          <a href="https://nty.et" target="_blank" rel="noreferrer">nty.et <Icon name="external" size={12} /></a>
        </div>
      </div>
    </div>
  )
}

export function Landing({ media, onCta, A }: LandingProps) {
  const films = media === 'films', c = COPY[media]
  return (
    <div className="f-rise ld" data-ld-root>
      <Hero media={media} onCta={onCta} />
      <AskDemo media={media} />
      <Rating media={media} />
      {films && <PasteList onCta={onCta} />}
      <Record media={media} />
      <Faq media={media} />
      <section className="ld-end" aria-label="Get started">
        <Statue art={ART.antaeus} cls="ld-statue--end" />
        <h2>{c.end}</h2>
        <Cta media={media} onCta={onCta} />
      </section>
      <Footer A={A} />
    </div>
  )
}

/** The design's FilmsHint: a dismissable pointer at the Films switch, on the
    books home page. It sits inside .d-nav; behavior.ts places it under the
    switch, shows it, and remembers a dismissal. */
export function FilmsHint() {
  return (
    <div className="ld-hint" role="status" style={{ visibility: 'hidden' }} data-ld-hint>
      <span className="arw" />
      <button className="x" aria-label="Dismiss"><Icon name="close" size={14} sw={2} /></button>
      <b>Films live here too.</b>
      <span>Ask Dora if a film is worth your evening.</span>
      <button className="f-btn f-btn--amber go"><Icon name="film" size={15} sw={1.8} /> Show films</button>
    </div>
  )
}
