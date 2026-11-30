/* The landing page's words and sample titles, verbatim from the design's
   folio/landing.jsx (COPY, FAQ, CARD, REAL, REALF, PASTE). The covers and
   posters are the design's own images (public/landing/img, WebP copies of
   folio/img), not live catalogue data, so the page looks the same for
   everyone and needs no API call. Fields the design defines but never
   renders (label, where, reads, record) are left out. */

import type { IconName } from '../components/icons'

export type Media = 'books' | 'films'
export type Kind = 'buy' | 'hold' | 'skip'

/** A cover or poster with the line under its title. */
export type Item = { title: string; by: string; src: string }

const IMG = '/landing/img/'

const book = (title: string, author: string, year: number, file: string): Item =>
  ({ title, by: `${author} · ${year}`, src: `${IMG}covers/${file}.webp` })
const film = (title: string, director: string, year: string, file: string): Item =>
  ({ title, by: `${director} · ${year}`, src: `${IMG}posters/${file}.webp` })

export const BOOKS = {
  candide: book('Candide', 'Voltaire', 1759, 'candide'),
  meditations: book('Meditations', 'Marcus Aurelius', 180, 'meditations'),
  marxism: book('Essential Works of Marxism', 'Arthur P. Mendel', 1961, 'marxism'),
  dona: book('Dona Perfecta', 'B. Perez Galdos', 1876, 'dona-perfecta'),
  electra: book('Electra and Other Plays', 'Sophocles', 2019, 'electra'),
}

export const FILMS = {
  cherry: film('Taste of Cherry', 'Abbas Kiarostami', '1997', 'taste-of-cherry'),
  thief: film('Thief', 'Michael Mann', '1981', 'thief'),
  happiness: film('Happiness', 'Todd Solondz', '1998', 'happiness'),
  irobot: film('I, Robot', 'Alex Proyas', '2004', 'i-robot'),
  flow: film('Flow', 'Gints Zilbalodis', '2024', 'flow'),
  shining: film('The Shining', 'Stanley Kubrick', '1980', 'the-shining'),
  jaws: film('Jaws', 'Steven Spielberg', '1975', 'jaws'),
  sponge: film('The SpongeBob Movie: Sponge Out of Water', 'Paul Tibbitt', '2015', 'spongebob'),
  hunt: film('The Hunt', 'Thomas Vinterberg', '2012', 'the-hunt'),
  gattaca: film('Gattaca', 'Andrew Niccol', '1997', 'gattaca'),
  batman: film('The Batman', 'Matt Reeves', '2022', 'the-batman'),
  heat: film('Heat', 'Michael Mann', '1995', 'heat'),
  gangster: film('American Gangster', 'Ridley Scott', '2007', 'american-gangster'),
}

/** The statue line drawings, with their pixel size: a lazy image with no
    size is 0px wide until it loads, so it would never scroll into view. */
export type Art = { src: string; w: number; h: number }
const art = (name: string, w: number, h: number): Art => ({ src: `${IMG}art-${name}.webp`, w, h })
export const ART = {
  aeneas: art('aeneas', 616, 868), quixote: art('quixote', 700, 875), cupid: art('cupid', 700, 1079),
  witches: art('witches', 560, 896), antaeus: art('antaeus', 700, 991),
}

export type Ask = { item: Item; kind: Kind; verdict: string; rate: number | null; close: number; stretch: number; why: string }

type Copy = {
  noun: string; nouns: string; h1: string; sub: string; cta: string; ctaIcon: IconName; q: string
  asks: Ask[]; picks: Item[]; end: string; title: string; statue: Art; rateStatue: Art; vals: number[]
}

export const COPY: Record<Media, Copy> = {
  books: {
    noun: 'book', nouns: 'books',
    h1: 'Get it or skip it? Ask your shelf.',
    sub: 'Dora keeps a record of the books you own. Before you buy the next one, ask Dora. It reads your shelf, your ratings and your notes, and tells you if the book is for you.',
    cta: 'Scan a book', ctaIcon: 'scan', q: 'Get it or skip it?',
    asks: [
      { item: BOOKS.candide, kind: 'buy', verdict: 'Get it', rate: 9, close: 4, stretch: 3, why: 'You rated **The Master and Margarita** 9/10 and **Pale Fire** 8/10. Sharp, funny satire sits right between them, and it is short enough not to sit unread.' },
      { item: BOOKS.meditations, kind: 'hold', verdict: 'Not sure', rate: null, close: 3, stretch: 4, why: '**The Order of Time** shows you like big questions, but there is no philosophy on your shelf yet, and **Gödel, Escher, Bach** is still unopened. Not enough to go on.' },
      { item: BOOKS.marxism, kind: 'skip', verdict: 'Skip it', rate: 4, close: 1, stretch: 2, why: 'The closest is **The Dispossessed**, and your notes say you loved it for the story, not the politics. The last theory book Dora said to get is still unread.' },
    ],
    picks: [BOOKS.dona, BOOKS.candide, BOOKS.electra],
    end: 'Never disappointed by a book again.',
    title: 'Dora: get it or skip it? Ask your book shelf',
    statue: ART.aeneas, rateStatue: ART.cupid,
    vals: [9, 8, 10, 7, 9, 8],
  },
  films: {
    noun: 'film', nouns: 'films',
    h1: 'Watch it or skip it? Ask your shelf.',
    sub: 'Dora keeps a record of the films you watch. Before you start the next one, ask Dora. It reads your shelf, your ratings and your notes, and tells you if the film is for you.',
    cta: 'Add films', ctaIcon: 'plus', q: 'Watch or skip?',
    asks: [
      { item: FILMS.cherry, kind: 'buy', verdict: 'Watch it', rate: 9, close: 4, stretch: 4, why: 'You rated **Perfect Days** 9/10 and **Paterson** 8/10. Same patient, quiet pull, and Iranian cinema is new on your shelf.' },
      { item: FILMS.irobot, kind: 'hold', verdict: 'Not sure', rate: null, close: 3, stretch: 3, why: 'You rated **Arrival** 9/10, but your notes praise its quiet parts. Big action science fiction is new for your shelf, so there is not enough to go on.' },
      { item: FILMS.gangster, kind: 'skip', verdict: 'Skip it', rate: 5, close: 1, stretch: 2, why: 'No crime epics on your shelf, and your notes on **In the Mood for Love** say you prefer small stories to big ones.' },
    ],
    picks: [FILMS.thief, FILMS.cherry, FILMS.happiness],
    end: 'Never disappointed by a film again.',
    title: 'Dora: watch it or skip it? Ask your film shelf',
    statue: ART.quixote, rateStatue: ART.witches,
    vals: [7, 8, 9, 10, 6, 8],
  },
}

export const faq = (films: boolean): [string, string][] => [
  ['What is Dora?', 'Dora is a free, open source app for keeping a record of the books you own and the films you watch, with a diary for ratings and notes. Ask Dora tells you whether a title you don’t own yet suits your taste.'],
  [films ? 'How does Dora decide if I should watch a film?' : 'How does Dora decide if I should buy a book?', 'Dora reads your shelf: your ratings first, then your notes, pins and what you have or haven’t ' + (films ? 'watched' : 'read') + ', what you own by the same ' + (films ? 'director' : 'author') + ', and your other shelf. It judges the real catalogue record, not a memory of the title, and gives a verdict, a short reason naming titles you own, and two scores out of 5.'],
  ['Does Dora recommend things on its own?', 'No. There is no feed and nothing is pushed to you. Dora only answers when you ask about a specific title.'],
  ['Does it work for books and films?', 'Yes. Ask Dora works for books (get it or skip it) and films (watch it or skip it), and each shelf informs the other. You can also paste a messy list of films and Dora matches each line to a real film.'],
  ['What if my shelf is empty?', 'Dora says so honestly instead of guessing. The more you rate, the better its answers get. "You’d likely rate it" only appears when Dora is fairly confident.'],
  ['Where does the data come from?', 'Book records come from Open Library, film records from IMDb data. Barcode scanning and search are ordinary lookups.'],
  ['Is Dora free?', 'Yes. Dora is free and open source.'],
]

export const PASTE = 'the shining kubrick\nheat (1995)\n- Jaws\ntt0119177\nthat latvian cat one, no dialogue\njagten / the hunt w mads mikkelsen\nBatman 2022\nsponge bob out of water'

/** The paste demo's matches; `true` marks a guess. */
export const MATCHED: [Item, boolean][] = [
  [FILMS.shining, false], [FILMS.heat, false], [FILMS.jaws, false], [FILMS.gattaca, false],
  [FILMS.flow, true], [FILMS.hunt, false], [FILMS.batman, false], [FILMS.sponge, true],
]

type Card = {
  h: string; src: string; title: string; sub: string; by: string; status: string
  tags: string[]; meta: [string, string][]; notes: string[]; foot: string[]
}

export const CARD: Record<Media, Card> = {
  books: {
    h: 'Every book, properly catalogued.', src: `${IMG}covers/dona-perfecta.webp`, title: 'Dona Perfecta', sub: 'Dodo Press edition', by: 'B. Perez Galdos', status: 'Read',
    tags: ['Religion and politics', 'Fiction', 'History', 'Liberalism', 'Social conflict'],
    meta: [['Published', 'Feb 9, 2007'], ['Pages', '232'], ['Publisher', 'Dodo Press'], ['ISBN', '9781406517149']],
    notes: ['Scan the barcode. Cover, title and author fill in from Open Library.', 'Subjects become tags. Tap one to filter your shelf.', 'Pages, publisher and ISBN, straight from the catalogue.', 'Status, privacy and hauls are yours to set.'],
    foot: ['Public', 'Saturday market haul', 'Pinned'],
  },
  films: {
    h: 'Every film, properly catalogued.', src: `${IMG}posters/taste-of-cherry.webp`, title: 'Taste of Cherry', sub: "Ta'm e guilass", by: 'Abbas Kiarostami', status: 'Watched',
    tags: ['Drama', 'Iran', 'Palme d’Or', 'Abbas Kiarostami'],
    meta: [['Released', '1997'], ['Runtime', '95 min'], ['Country', 'Iran'], ['IMDb', 'tt0118849']],
    notes: ['Search a title or paste an IMDb ID. Poster, director and year fill in.', 'Genres and people become tags. Tap one to filter your shelf.', 'Runtime, country and IMDb ID, straight from the record.', 'Status, privacy and hauls are yours to set.'],
    foot: ['Public', 'Cannes winners haul', 'Pinned'],
  },
}
