// Builds the static landing page: dist/landing/index.html (books) and
// dist/landing/films.html, one file each with the stylesheet and script
// inlined, so a first visit costs one HTML request plus fonts and images.
//
// Runs after `vite build` (it reuses the app's built CSS):
//   node scripts/build-landing.mjs
// LANDING_APP_URL sets where the app lives when the landing is hosted on
// another domain (default: same origin). The page also needs /fonts, /icons,
// /landing/img and /manifest.webmanifest from dist next to it.
//
// The API serves these to signed-out visitors at / (api/app/spa.py).

import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, createServer } from 'vite'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const out = join(dist, 'landing')
const app = (process.env.LANDING_APP_URL ?? '').replace(/\/$/, '')

// ── render the pages (React only at build time) ────────────────────────────
const server = await createServer({ root, configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom' })
const { head, body } = await server.ssrLoadModule('/src/landing/static.tsx')
const pages = Object.fromEntries(['books', 'films'].map((m) => [m, { head: head(m), ...body(m, app) }]))
await server.close()

// ── the script ──────────────────────────────────────────────────────────────
const bundle = await build({
  root, configFile: false, logLevel: 'error',
  build: {
    write: false, minify: true, target: 'es2020',
    lib: { entry: join(root, 'src/landing/static-entry.ts'), formats: ['iife'], name: 'DoraLanding' },
  },
})
const js = [bundle].flat()[0].output[0].code.trim()

// ── the stylesheet: the app's, less the rules this page can't use ─────────
const cssFile = readdirSync(join(dist, 'assets')).find((f) => /^index-.*\.css$/.test(f))
if (!cssFile) throw new Error('Run `vite build` first: no dist/assets/index-*.css')
const appCss = readFileSync(join(dist, 'assets', cssFile), 'utf8')

// Classes the scripts add later, beyond those in the markup.
const DYNAMIC = ['on', 'busy', 'mob', 'th-night', 'good', 'mid', 'low']

function classesIn(html) {
  const set = new Set(DYNAMIC)
  for (const [, v] of html.matchAll(/class="([^"]*)"/g)) v.split(/\s+/).forEach((c) => c && set.add(c))
  return set
}

/** Split `s` at top-level commas (not inside parentheses). */
function splitTop(s) {
  const parts = []
  let depth = 0, start = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '(') depth++
    else if (c === ')') depth--
    else if (c === ',' && depth === 0) { parts.push(s.slice(start, i)); start = i + 1 }
  }
  parts.push(s.slice(start))
  return parts
}

/** A selector can match when every class it requires is used. Classes under
    :not/:is/:where/:has are optional, so they never rule a selector out. */
function selectorUsed(sel, used) {
  let plain = sel, prev
  do { prev = plain; plain = plain.replace(/:(?:not|is|where|has)\([^()]*\)/g, '') } while (plain !== prev)
  return [...plain.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].every(([, c]) => used.has(c))
}

/** Keep the rules that can apply; recurse into @media and friends. */
function purge(css, used) {
  let outCss = '', i = 0
  while (i < css.length) {
    const open = css.indexOf('{', i)
    if (open === -1) break
    const prelude = css.slice(i, open).trim()
    let depth = 1, j = open + 1
    while (depth && j < css.length) { if (css[j] === '{') depth++; else if (css[j] === '}') depth--; j++ }
    const inner = css.slice(open + 1, j - 1)
    if (prelude.startsWith('@')) {
      if (/^@(media|supports|container|layer)\b/.test(prelude)) {
        const kept = purge(inner, used)
        if (kept) outCss += `${prelude}{${kept}}`
      } else outCss += `${prelude}{${inner}}` // @font-face, @keyframes, @property
    } else {
      const sels = splitTop(prelude).filter((s) => selectorUsed(s, used))
      if (sels.length) outCss += `${sels.join(',')}{${inner}}`
    }
    i = j
  }
  // statements without a block (@charset, @import) are dropped: none needed
  return outCss
}

// The app shows its bottom tabs only on phones by rendering them; the static
// page always has them, so hide them on desktop.
const EXTRA = '.d-app:not(.mob) .mob-tabs{display:none}'

mkdirSync(out, { recursive: true })
for (const [media, p] of Object.entries(pages)) {
  const css = purge(appCss, classesIn(p.html)) + EXTRA
  const data = Object.entries(p.data).map(([k, v]) => ` data-${k}="${v}"`).join('')
  const html = `<!doctype html>
<html lang="en" class="th-brand"${data}>
<head>
${p.head}
<style>${css}</style>
</head>
<body>
${p.html}
<script>${js}</script>
</body>
</html>
`
  const file = media === 'films' ? 'films.html' : 'index.html'
  writeFileSync(join(out, file), html)
  console.log(`landing/${file}: ${(html.length / 1024).toFixed(1)} KB (css ${(css.length / 1024).toFixed(1)} KB of ${(appCss.length / 1024).toFixed(1)} KB, js ${(js.length / 1024).toFixed(1)} KB)`)
}
