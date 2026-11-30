/* Home: the landing page for books or films, the same for guests and
   signed-in users (landing/Landing.tsx, from the design's folio/landing.jsx).
   A first visit by a guest gets the prerendered static copy of this page
   from the server instead (scripts/build-landing.mjs); moving around inside
   the app renders it here, without a reload. */

import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router'
import { initLanding } from '../landing/behavior'
import { COPY } from '../landing/content'
import { Landing } from '../landing/Landing'
import { useMedia } from '../lib/media'
import { useOpenAdd } from '../lib/overlay'

const RouterLink = ({ href, className, children }: { href: string; className?: string; children: ReactNode }) =>
  <Link to={href} className={className}>{children}</Link>

export default function Home() {
  const media = useMedia()
  const onScan = useOpenAdd()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    document.title = COPY[media].title
    return () => { document.title = 'Dora' }
  }, [media])
  useEffect(() => initLanding(ref.current!.querySelector<HTMLElement>('[data-ld-root]')!), [media])
  return (
    <div className="f-swap" key={media} ref={ref}>
      <Landing media={media} onCta={onScan} A={RouterLink} />
    </div>
  )
}
