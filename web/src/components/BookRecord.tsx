/* A book's catalogue record, opened from any cover via ?book=<id>: the
   design's DetailDrawer (folio/desktop-v2.jsx), a right-hand drawer on
   desktop and a full-screen sheet on phones, headed by the blurred cover.
   On your own copy the editable branch adds your log (once you're reading
   or have read it), status, visibility, note and photos, with an explicit
   Save (photos save as they upload) and Remove from library. On someone's
   public profile, their log, note and photos show read-only. */

import { useState } from 'react'
import { Link, useLocation, useMatch, useSearchParams } from 'react-router'
import { useListed, useShelveFromList } from '../api/lists'
import { useMe } from '../api/me'
import { useAddToShelf, useBookEntry, usePublicProfile } from '../api/queries'
import { useRemoveShelfEntry, useUpdateShelfEntry } from '../api/shelf'
import type { BookEntryRead, ShelfEntry } from '../api/types'
import { coverFromBook } from '../lib/covers'
import { editionLinks } from '../lib/links'
import { useOverlay } from '../lib/overlay'
import { shareTitle, usePhotoLinks, useShareLink, type ShareLink } from '../lib/share'
import { useToast } from '../lib/toast'
import { fromLog, showsLog, toWrite } from '../lib/diary'
import { bookTags } from '../lib/tagFilter'
import { OnShelfBadge } from './CatalogGrid'
import { PhotoNotes } from './PhotoNotes'
import { ShareButton } from './Share'
import { Cover } from './Cover'
import { DiaryLog, LogSummary, SaveRow } from './DiaryLog'
import { Icon } from './Icon'
import { DetailHero } from './DetailHero'
import { Drawer } from './Overlay'
import { RecordTags } from './RecordTags'
import { ListToggle, useFocusEntry } from './Lists'
import { StatusBadge, type ReadingStatus } from './StatusBadge'

export function BookOverlay() {
  const { value: id, close } = useOverlay('book')
  if (!id) return null
  return <BookRecord key={id} id={id} onClose={close} />
}

function BookRecord({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, isError } = useBookEntry(id)
  const theirs = useProfileEntry(id)
  return (
    <Drawer label="Catalog record" onClose={onClose} hero={!!data}>
      {data
        ? <RecordBody entry={data} theirs={theirs} onClose={onClose} />
        : <div style={{ padding: '40px 0', textAlign: 'center', color: 'var(--ink-faint)', fontSize: 14 }}>
            {isError ? "We couldn't find that book." : 'Loading…'}
          </div>}
    </Drawer>
  )
}

/** On /u/:handle, that person's shelf entry for this book (note, photos). */
function useProfileEntry(bookId: string): { handle: string; entry: ShelfEntry } | null {
  const match = useMatch('/u/:handle')
  const handle = match?.params.handle ?? ''
  const { data } = usePublicProfile(handle, !!match)
  const entry = data?.entries.find((e) => e.book.id === bookId)
  return entry ? { handle, entry } : null
}

const notSet = 'Not set'
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n).trimEnd() + '…' : s)

type BodyProps = {
  entry: BookEntryRead
  theirs: { handle: string; entry: ShelfEntry } | null; onClose: () => void
}

function RecordBody({ entry, theirs, onClose }: BodyProps) {
  const b = entry.book
  const mine = entry.shelf
  // The badge follows the status select live, as in the design.
  const [draftStatus, setDraftStatus] = useState(mine?.status)
  const [pop, setPop] = useState(false)
  const { ref: entryRef, focus: focusEntry } = useFocusEntry(!!mine)
  const authors = b.authors?.map((a) => a.name).join(', ') || 'Unknown'
  const cover = coverFromBook(b)
  const meta: [string, string][] = [
    ['Published', b.publish_date || notSet],
    ['Pages', b.number_of_pages ? b.number_of_pages.toLocaleString() : notSet],
    ['Publisher', b.publishers?.map((p) => p.name).join(', ') || notSet],
    ['ISBN', b.isbns?.[0] || notSet],
  ]
  const status = (mine ? draftStatus ?? mine.status : theirs?.entry.status) as ReadingStatus | undefined
  const badge = status ? <StatusBadge status={status} animate={pop} /> : entry.on_shelf ? <OnShelfBadge /> : null
  const link = useShareLink('book', b.id, theirs?.handle ?? null, mine)
  const title = shareTitle(b.title, b.authors?.[0]?.name)
  const theirPhotos = usePhotoLinks('book', b.id, theirs?.handle ?? null, null)
  const myPhotos = usePhotoLinks('book', b.id, null, mine)

  return (
    <>
      <DetailHero onClose={onClose} cover={<Cover b={cover} w={208} />} blur={<Cover b={cover} w={640} flat />}>
        <div style={{ flex: 1, minWidth: 0, paddingTop: 4, position: 'relative' }}>
          <h2 style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.03em', lineHeight: 1.05, margin: '0 0 8px' }}>{b.title}</h2>
          {b.subtitle && <div style={{ fontSize: 14, color: 'var(--ink-soft)', marginBottom: 6 }}>{b.subtitle}</div>}
          <div style={{ fontSize: 14, color: 'var(--ink-soft)', marginBottom: 14 }}>{authors}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {badge}
            <ShareButton link={link} title={title} heading="Share this book" className="f-btn f-btn--ghost m-share-btn" label="Share" iconSize={14} inParent />
          </div>
        </div>
      </DetailHero>

      <ListToggle kind="book" item={b} own={!!mine} />

      <RecordTags tags={bookTags(b)} kind="book" />

      <div className="f-metagrid" style={{ marginBottom: 22 }}>
        {meta.map(([k, v]) => (
          <div className="f-metacell" key={k}>
            <div className="k">{k}</div>
            <div className="v" style={k === 'ISBN' ? { fontFamily: 'var(--font-mono)', fontSize: 12 } : undefined}>{v}</div>
          </div>
        ))}
      </div>

      {b.description && (
        <>
          <div className="f-label" style={{ marginBottom: 9 }}>About</div>
          <p style={{ fontSize: 13.5, color: 'var(--ink-soft)', lineHeight: 1.55, margin: '0 0 22px', textWrap: 'pretty' }}>{clip(b.description, 600)}</p>
        </>
      )}

      <div className="f-label" style={{ marginBottom: 9 }}>Find this edition</div>
      <div className="f-links" style={{ marginBottom: 24 }}>
        {editionLinks(b).map((l) => (
          <a key={l.label} href={l.href} target="_blank" rel="noreferrer" className="f-link">{l.label}<Icon name="external" size={11} /></a>
        ))}
      </div>

      {entry.added_by && <div className="f-label" style={{ marginBottom: entry.can_edit ? 8 : 18 }}>Added by @{entry.added_by}</div>}
      {entry.can_edit && <EditDetailsLink bookId={b.id} />}

      {theirs && !mine && theirs.entry.log && showsLog(theirs.entry.status) && (
        <>
          <div className="f-label" style={{ marginBottom: 12 }}>Log from @{theirs.handle}</div>
          <LogSummary kind="book" log={theirs.entry.log} />
        </>
      )}

      {theirs && !mine && (theirs.entry.comment || theirs.entry.images.length > 0) && (
        <div style={{ marginBottom: 22 }}>
          <div className="f-label" style={{ marginBottom: 9 }}>Note from @{theirs.handle}</div>
          {theirs.entry.comment && <p style={{ fontSize: 14, color: 'var(--ink)', lineHeight: 1.55, margin: 0, whiteSpace: 'pre-wrap' }}>{theirs.entry.comment}</p>}
          {theirs.entry.images.length > 0 && <PhotoNotes photos={theirs.entry.images} editable={false} context={b.title} share={theirPhotos} shareTitle={title} />}
        </div>
      )}

      <div ref={entryRef} style={{ scrollMarginTop: 16 }} />
      {mine
        ? <ShelfEditor key={mine.id} mine={mine} title={b.title} sharePhoto={myPhotos} linkTitle={title} onStatus={(s) => { setDraftStatus(s); setPop(true); setTimeout(() => setPop(false), 400) }} onSaved={onClose} />
        : <ShelfAction entry={entry} onShelved={focusEntry} />}
    </>
  )
}

/** Your copy: log, status, visibility, note (saved with the button) and
    photos (saved as they upload, like before). The log is only sent once
    you've changed something in it. */
function ShelfEditor({ mine, title, sharePhoto, linkTitle, onStatus, onSaved }: {
  mine: ShelfEntry; title: string; sharePhoto?: (photoId: string) => ShareLink; linkTitle: string
  onStatus: (s: string) => void; onSaved: () => void
}) {
  const [status, setStatus] = useState(mine.status)
  const [isPublic, setIsPublic] = useState(mine.is_public)
  const [comment, setComment] = useState(mine.comment ?? '')
  const [log, setLog] = useState(() => fromLog('book', mine.log))
  const [logDirty, setLogDirty] = useState(false)
  const update = useUpdateShelfEntry()
  const remove = useRemoveShelfEntry()
  const toast = useToast()

  function save() {
    const patch = { status, is_public: isPublic, comment, ...(logDirty && showsLog(status) ? { log: toWrite('book', log) } : {}) }
    update.mutate({ id: mine.id, patch }, {
      onSuccess: () => { toast('Saved.'); setTimeout(onSaved, 600) },
      onError: () => toast("Couldn't save. Try again.", 'err'),
    })
  }

  function removeIt() {
    remove.mutate(mine.id, {
      onSuccess: () => { toast(title + ' removed.'); onSaved() },
      onError: () => toast("Couldn't remove it. Try again.", 'err'),
    })
  }

  return (
    <>
      {showsLog(status) && (
        <>
          <div className="f-label" style={{ marginBottom: 12 }}>Your log</div>
          <DiaryLog kind="book" draft={log} touched={!!mine.log || logDirty} onChange={(d) => { setLog(d); setLogDirty(true) }} />
        </>
      )}
      <div className="f-label" style={{ marginBottom: 9 }}>Your shelf</div>
      <div className="f-editrow">
        <select className="f-select" aria-label="Reading status" value={status} onChange={(e) => { setStatus(e.target.value); onStatus(e.target.value) }}>
          <option value="unread">Unread</option><option value="reading">Reading</option><option value="read">Read</option>
        </select>
        <select className="f-select" aria-label="Visibility" value={isPublic ? 'public' : 'private'} onChange={(e) => setIsPublic(e.target.value === 'public')}>
          <option value="public">Public</option><option value="private">Only me</option>
        </select>
      </div>
      <textarea className="f-textarea" rows={3} placeholder="Add a note about this book…" aria-label="Your note"
        value={comment} onChange={(e) => setComment(e.target.value)} />
      <PhotoNotes photos={mine.images} entryId={mine.id} editable context={title} share={sharePhoto} shareTitle={linkTitle} />
      <SaveRow title={title} onSave={save} saving={update.isPending} onRemove={removeIt} removing={remove.isPending} />
    </>
  )
}

/** Books you typed in yourself can be corrected; this swaps the record for
    the add dialog's edit form (in place, so Back returns past both). */
function EditDetailsLink({ bookId }: { bookId: string }) {
  const [, setParams] = useSearchParams()
  return (
    <button className="m-inline-link" style={{ fontSize: 12.5, marginBottom: 18, display: 'block' }}
      onClick={() => setParams((p) => { p.delete('book'); p.set('add', 'edit:' + bookId); return p },
        { replace: true, preventScrollReset: true, state: { overlay: 'add' } })}>
      Edit details
    </button>
  )
}

/** The current drawer's "add to shelf" control, which the design leaves out. */
function ShelfAction({ entry, onShelved }: { entry: BookEntryRead; onShelved: () => void }) {
  const { data: me } = useMe()
  const add = useAddToShelf()
  const listed = useListed('book', entry.book.id)
  const shelve = useShelveFromList()
  const toast = useToast()
  const location = useLocation()

  if (entry.on_shelf) {
    return (
      <div className="f-btn f-btn--ghost f-btn--block" style={{ cursor: 'default' }}>
        <Icon name="check" size={17} sw={2} /> On your shelf
      </div>
    )
  }
  if (!me) {
    const next = encodeURIComponent(location.pathname + location.search)
    return <Link to={`/login?next=${next}`} className="f-btn f-btn--ink f-btn--block"><Icon name="lock" size={15} /> Sign in to add it to your shelf</Link>
  }
  // On your wishlist: "Got it" moves it into the library and the record
  // turns into your entry. (Kept while it saves: the list drops it first.)
  if ((listed && !listed.own) || shelve.isPending || shelve.isSuccess) {
    return (
      <button className="f-btn f-btn--amber f-btn--block" disabled={shelve.isPending}
        onClick={() => shelve.mutate({ kind: 'book', id: entry.book.id }, {
          onSuccess: onShelved,
          onError: () => toast("Couldn't change that. Try again.", 'err'),
        })}>
        <Icon name="check" size={18} sw={2} /> {shelve.isPending ? 'Saving…' : 'Got it'}
      </button>
    )
  }
  return (
    <button className="f-btn f-btn--amber f-btn--block" disabled={add.isPending}
      onClick={() => add.mutate(entry.book.id, {
        onSuccess: () => toast('Added to your shelf.'),
        onError: () => toast("Couldn't add it. Try again.", 'err'),
      })}>
      <Icon name="plus" size={18} sw={1.9} /> {add.isPending ? 'Adding…' : 'Add to your shelf'}
    </button>
  )
}
