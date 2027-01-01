import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { arrange, flat, inView, search, tagCounts, tree, webUrl, type Sort, type View } from '../core/library.ts'
import type { Library, SyncStatus } from '../core/types.ts'
import { CollectionDialog } from './CollectionDialog.tsx'
import { Details } from './Details.tsx'
import { Items } from './Items.tsx'
import { describe, Settings } from './Settings.tsx'
import { Sidebar, VIEWS } from './Sidebar.tsx'
import { reason, StoreContext, type Store, type Toast } from './store.ts'
import { Dialog, Icon, IconButton } from './ui.tsx'

const SORTS: Record<Sort, string> = { newest: 'Newest first', oldest: 'Oldest first', title: 'By title', site: 'By site' }

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && !!target.closest('input, textarea, select, dialog')

export function App() {
  const [library, setLibrary] = useState<Library>()
  const [view, setView] = useState<View>({ name: 'all' })
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [mode, setMode] = useState<'cards' | 'list'>(localStorage.mode === 'list' ? 'list' : 'cards')
  const [sort, setSort] = useState<Sort>(localStorage.sort in SORTS ? localStorage.sort : 'newest')
  const [dialog, setDialog] = useState<'add' | 'settings' | { id?: string; parentId: string | null }>()
  const [toast, setToast] = useState<Toast>()
  const [status, setStatus] = useState<SyncStatus>({ connected: false, running: false, last: null, error: null })
  const [checking, setChecking] = useState(0)
  const searchBox = useRef<HTMLInputElement>(null)
  const main = useRef<HTMLElement>(null)

  const select = useCallback((ids: string[]) => setSelected(new Set(ids)), [])
  const go = useCallback((next: View) => {
    setView(next)
    setQuery('')
    setSelected(new Set())
    main.current?.scrollTo(0, 0)
  }, [])
  const run = useCallback<Store['run']>((name, ...args) => window.api.call(name, ...args).catch((e) => void setToast({ text: reason(e) })), [])
  const trash = useCallback((ids: string[]) => {
    run('change', ids, { trashedAt: Date.now() })
    setSelected(new Set())
    setToast({ text: `Moved ${ids.length === 1 ? 'the bookmark' : `${ids.length} bookmarks`} to the trash.`, action: { label: 'Undo', run: () => void run('change', ids, { trashedAt: null }) } })
  }, [run])

  const show = (id: string) => {
    go({ name: 'all' })
    select([id])
  }

  useEffect(() => {
    const load = () => run('load').then((l) => l && setLibrary(l))
    const onSaved = ({ id, existed, show: open }: { id: string; existed: boolean; show: boolean }) => {
      if (open) show(id)
      setToast({ text: existed ? 'That page was already saved.' : 'Saved from your browser.', action: open ? undefined : { label: 'Show', run: () => show(id) } })
    }
    const stops = [
      window.api.on('changed', load),
      window.api.on('sync', setStatus),
      window.api.on('checking', setChecking),
      window.api.on('saved', (saved) => {
        run('missed') // it's here now
        onSaved(saved)
      })
    ]
    load()
    run('syncStatus').then((s) => s && setStatus(s))
    run('missed').then((saved) => saved && onSaved(saved))
    return () => stops.forEach((stop) => stop())
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(undefined), 7000)
    return () => clearTimeout(timer)
  }, [toast])

  const store = useMemo<Store | undefined>(() => {
    if (!library) return
    const nodes = tree(library.collections)
    return { library, nodes, collections: flat(nodes), tags: tagCounts(library), view, go, run, say: setToast, trash, editCollection: setDialog }
  }, [library, view, go, run, trash])
  const items = useMemo(() => (library ? arrange(search(inView(library, view), query), sort, view) : []), [library, view, query, sort])

  /** Adds the addresses in a text, as what's on screen: in this collection, with this tag, or as favorites. */
  const addText = async (text: string) => {
    const urls = [...new Set(text.split(/\s+/).flatMap((word) => webUrl(word) ?? []))]
    if (!urls.length) return setToast({ text: "There's no web address in that." })
    const as = {
      collectionId: view.name === 'collection' ? view.id : null,
      tags: view.name === 'tag' ? [view.tag] : [],
      favorite: view.name === 'favorites'
    }
    const added = []
    for (const url of urls) {
      const result = await run('add', { url, ...as })
      if (!result) return
      added.push(result)
    }
    const ids = added.map((a) => a.id)
    const known = added.filter((a) => a.existed).length
    // What was already here may not be in this view.
    if (known || !['all', 'collection', 'tag', 'favorites', 'unsorted'].includes(view.name)) go({ name: 'all' })
    setQuery('')
    select(ids)
    setToast({ text: known === ids.length ? 'Already saved.' : ids.length === 1 ? 'Saved.' : `Saved ${ids.length - known} pages${known ? `; ${known} already here` : ''}.` })
  }

  const chosen = useMemo(() => items.filter((b) => selected.has(b.id)), [items, selected])

  const onKeyDown = (e: KeyboardEvent) => {
    if (document.querySelector('dialog[open]')) return
    const ctrl = e.ctrlKey || e.metaKey
    const key = e.key.toLowerCase()
    if (ctrl && key === 'f') searchBox.current?.focus()
    else if (ctrl && key === 'n') setDialog('add')
    else if (isTyping(e.target)) return
    else if (ctrl && key === 'a') select(items.map((b) => b.id))
    else if (e.key === 'Delete' && chosen.length && view.name !== 'trash') trash(chosen.map((b) => b.id))
    else if (e.key === 'Escape') selected.size ? select([]) : setQuery('')
    else return
    e.preventDefault()
  }
  const onPaste = (e: ClipboardEvent) => {
    if (isTyping(e.target)) return
    e.preventDefault()
    addText(e.clipboardData?.getData('text/plain') ?? '')
  }
  const live = useRef({ onKeyDown, onPaste })
  live.current = { onKeyDown, onPaste }
  useEffect(() => {
    const key = (e: KeyboardEvent) => live.current.onKeyDown(e)
    const paste = (e: ClipboardEvent) => live.current.onPaste(e)
    window.addEventListener('keydown', key)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('paste', paste)
    }
  }, [])

  if (!store || !library) return null
  const collection = view.name === 'collection' ? library.collections[view.id] : undefined
  const heading = view.name === 'collection' ? collection?.name ?? 'Deleted collection' : view.name === 'tag' ? `#${view.tag}` : VIEWS[view.name].label

  return (
    <StoreContext value={store}>
      <Sidebar openSettings={() => setDialog('settings')} sync={
        <button className="row" data-failed={(status.connected && !!status.error) || undefined} title={status.error ?? undefined} onClick={() => (status.connected && !status.error ? run('syncNow') : setDialog('settings'))}>
          <Icon name="cloud" /><span>{describe(status)}</span>
        </button>
      } />
      <main ref={main}
        onDragOver={(e) => !e.dataTransfer.types.some((t) => t.startsWith('application/x-')) && e.preventDefault()}
        onDrop={(e) => {
          if (e.dataTransfer.types.some((t) => t.startsWith('application/x-'))) return
          e.preventDefault()
          addText(e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain'))
        }}>
        <header>
          <label className="search">
            <Icon name="search" />
            <input ref={searchBox} type="search" aria-label="Search" placeholder={`Search ${view.name === 'all' ? 'everything' : heading}`} value={query}
              onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (setQuery(''), e.currentTarget.blur())} />
          </label>
          <select aria-label="Order" value={sort} onChange={(e) => setSort((localStorage.sort = e.target.value as Sort))}>
            {Object.entries(SORTS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <div className="modes">
            {(['cards', 'list'] as const).map((m) => <IconButton key={m} icon={m} label={m === 'cards' ? 'Cards' : 'List'} aria-pressed={mode === m} onClick={() => setMode((localStorage.mode = m))} />)}
          </div>
          <button className="primary" onClick={() => setDialog('add')}><Icon name="plus" />Add</button>
        </header>
        <div className="title">
          <h1>{collection && <i className="ribbon" data-color={collection.color} />}{heading}</h1>
          <small>{items.length} {items.length === 1 ? 'bookmark' : 'bookmarks'}</small>
          {view.name === 'trash' && !!items.length && !query && (
            <button className="danger" onClick={() => confirm(`Delete all ${items.length} bookmarks in the trash forever?`) && run('remove', items.map((b) => b.id))}>Empty trash</button>
          )}
        </div>
        {items.length
          ? <Items key={JSON.stringify([view, query, sort])} items={items} mode={mode} selected={selected} select={select} />
          : <Nothing view={view} query={query} empty={!Object.keys(library.bookmarks).length} everywhere={() => setView({ name: 'all' })} add={() => setDialog('add')} openSettings={() => setDialog('settings')} />}
      </main>
      {!!chosen.length && <Details items={chosen} close={() => select([])} />}
      {dialog === 'add' && <AddDialog close={() => setDialog(undefined)} add={addText} />}
      {dialog === 'settings' && <Settings status={status} close={() => setDialog(undefined)} />}
      {typeof dialog === 'object' && <CollectionDialog {...dialog} close={() => setDialog(undefined)} />}
      <div className="toasts" role="status">
        {!!checking && <div>Checking {checking} {checking === 1 ? 'page' : 'pages'}…{checking > 1 && <button onClick={() => run('stopChecking')}>Stop</button>}</div>}
        {toast && <div>{toast.text}{toast.action && <button onClick={() => (toast.action!.run(), setToast(undefined))}>{toast.action.label}</button>}</div>}
      </div>
    </StoreContext>
  )
}

const EMPTY_VIEWS: Record<View['name'], string> = {
  all: '',
  favorites: "Click a bookmark's ribbon to pull it out and keep the bookmark here.",
  unsorted: 'Everything is in a collection.',
  untagged: 'Every bookmark has a tag.',
  duplicates: 'No page is saved twice.',
  broken: 'No broken links found. To look for them, choose Check links in Settings, Import and export.',
  trash: 'The trash is empty.',
  collection: 'Nothing here yet. Drag bookmarks to this collection, or copy an address and press Ctrl+V.',
  tag: 'No bookmark has this tag.'
}

function Nothing({ view, query, empty, everywhere, add, openSettings }: { view: View; query: string; empty: boolean; everywhere: () => void; add: () => void; openSettings: () => void }) {
  if (query) return (
    <div className="nothing">
      <p>Nothing here matches "{query}".</p>
      {view.name !== 'all' && <button onClick={everywhere}>Search all bookmarks</button>}
    </div>
  )
  if (empty && view.name === 'all') return (
    <div className="nothing">
      <h2>Save your first page</h2>
      <p>Copy an address and press Ctrl+V here, or bring the bookmarks you already have.</p>
      <div><button className="primary" onClick={add}>Add a page</button><button onClick={openSettings}>Import, sync or connect a browser</button></div>
    </div>
  )
  return <div className="nothing"><p>{EMPTY_VIEWS[view.name] || 'No bookmarks here.'}</p></div>
}

function AddDialog({ close, add }: { close: () => void; add: (text: string) => void }) {
  const [text, setText] = useState('')
  return (
    <Dialog title="Add a page" close={close}>
      <form onSubmit={(e) => (e.preventDefault(), close(), add(text))}>
        <label className="field"><span>Address</span>
          <textarea autoFocus required rows={2} value={text} placeholder="https://" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), e.currentTarget.form!.requestSubmit())} />
        </label>
        <p className="hint">The title, description and picture come from the page. For several at once, put one address per line with Shift+Enter.</p>
        <footer><button type="button" onClick={close}>Cancel</button><button className="primary">Save</button></footer>
      </form>
    </Dialog>
  )
}
