import { useState } from 'react'
import { site, urlKey, webUrl } from '../core/library.ts'
import type { Bookmark } from '../core/types.ts'
import { useStore } from './store.ts'
import { CollectionSelect, Icon, IconButton, Picture, TagField, TextField } from './ui.tsx'

/** The panel beside the list: everything about one bookmark, or what can be done to several. */
export function Details({ items, close }: { items: Bookmark[]; close: () => void }) {
  return items.length === 1 ? <One key={items[0].id} b={items[0]} close={close} /> : <Several items={items} close={close} />
}

function Trashed({ ids }: { ids: string[] }) {
  const { run } = useStore()
  const what = ids.length === 1 ? 'this bookmark' : `these ${ids.length} bookmarks`
  return (
    <div className="actions">
      <button onClick={() => run('change', ids, { trashedAt: null })}><Icon name="restore" />Restore</button>
      <button className="danger" onClick={() => confirm(`Delete ${what} forever?`) && run('remove', ids)}><Icon name="trash" />Delete forever</button>
    </div>
  )
}

function One({ b, close }: { b: Bookmark; close: () => void }) {
  const { library, run, trash, say } = useStore()
  const [checking, setChecking] = useState(false)
  const color = library.collections[b.collectionId ?? '']?.color ?? 'none'
  const change = (changes: Partial<Bookmark>) => void run('change', [b.id], changes)
  const copies = Object.values(library.bookmarks).filter((o) => o.id !== b.id && o.trashedAt === null && urlKey(o.url) === urlKey(b.url)).length

  const changeUrl = (text: string) => {
    const url = webUrl(text)
    if (!url) return say({ text: `"${text}" isn't a web address, so the old one was kept.` })
    change({ url, broken: false })
    run('check', [b.id])
  }
  const check = () => {
    setChecking(true)
    const stop = window.api.on('checking', (left) => {
      if (left) return
      stop()
      setChecking(false)
    })
    run('check', [b.id])
  }

  return (
    <section className="details" aria-label="Bookmark" data-color={color}>
      <div className="cover"><span>{site(b.url)}</span><Picture key={b.cover} src={b.cover} /></div>
      <IconButton icon="close" label="Close" onClick={close} />
      <div className="actions">
        <button className="primary" onClick={() => run('open', [b.id])}><Icon name="open" />Open</button>
        <IconButton icon="copy" label="Copy address" onClick={() => run('copy', b.url).then(() => say({ text: 'Copied the address.' }))} />
        <IconButton icon="refresh" label="Check link and update picture" disabled={checking} onClick={check} />
        {b.trashedAt === null && <IconButton icon="trash" label="Move to trash" onClick={() => trash([b.id])} />}
      </div>
      {b.broken && <p className="note">This page was gone the last time it was checked. An old copy may be in the <a href={`https://web.archive.org/web/${b.url}`} target="_blank">Internet Archive</a>.</p>}
      {!!copies && <p className="note">You have saved this page {copies === 1 ? 'twice' : `${copies + 1} times`}.</p>}
      {b.trashedAt !== null && <Trashed ids={[b.id]} />}
      <TextField label="Title" value={b.title} save={(title) => change({ title: title.trim() || b.url })} multiline />
      <CollectionSelect label="Collection" value={library.collections[b.collectionId ?? ''] ? b.collectionId : null} choose={(collectionId) => change({ collectionId })} />
      <TagField tags={b.tags} add={(tags) => run('tag', [b.id], tags)} remove={(tag) => run('tag', [b.id], [], [tag])} />
      <TextField label="Note" value={b.note} save={(note) => change({ note })} multiline />
      <TextField label="Description" value={b.description} save={(description) => change({ description })} multiline />
      <TextField label="Address" value={b.url} save={changeUrl} />
      <label className="check"><input type="checkbox" checked={b.favorite} onChange={(e) => change({ favorite: e.target.checked })} />Favorite</label>
      <p className="hint">Saved on {new Date(b.createdAt).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })}</p>
    </section>
  )
}

function Several({ items, close }: { items: Bookmark[]; close: () => void }) {
  const { run, trash } = useStore()
  const ids = items.map((b) => b.id)
  const [first] = items
  const common = first.tags.filter((t) => items.every((b) => b.tags.includes(t)))
  const open = () => {
    if (ids.length <= 10 || confirm(`Open ${ids.length} tabs in your browser?`)) run('open', ids)
  }
  return (
    <section className="details" aria-label="Selected bookmarks">
      <IconButton icon="close" label="Clear selection" onClick={close} />
      <h2>{items.length} bookmarks selected</h2>
      {items.every((b) => b.trashedAt !== null) ? <Trashed ids={ids} /> : (
        <>
          <CollectionSelect label="Collection" mixed="In different ones" value={items.every((b) => b.collectionId === first.collectionId) ? first.collectionId : undefined}
            choose={(collectionId) => run('change', ids, { collectionId })} />
          <TagField tags={common} add={(tags) => run('tag', ids, tags)} remove={(tag) => run('tag', ids, [], [tag])} />
          <p className="hint">Only the tags that all of them have are shown.</p>
          <div className="stack">
            <button onClick={open}><Icon name="open" />Open all</button>
            <button onClick={() => run('change', ids, { favorite: !items.every((b) => b.favorite) })}><Icon name="favorite" />{items.every((b) => b.favorite) ? 'Remove from favorites' : 'Add to favorites'}</button>
            <button onClick={() => run('check', ids)}><Icon name="refresh" />Check links and update pictures</button>
            <button className="danger" onClick={() => trash(ids)}><Icon name="trash" />Move to trash</button>
          </div>
        </>
      )}
    </section>
  )
}
