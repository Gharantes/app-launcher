import { useMemo, useState } from 'react'
import { inView, type Node, type View } from '../core/library.ts'
import type { Collection } from '../core/types.ts'
import { DRAG, useStore } from './store.ts'
import { ContextMenu, Icon, pointOf, type IconName, type Point } from './ui.tsx'

type Simple = Exclude<View['name'], 'collection' | 'tag'>
export const VIEWS: Record<Simple, { label: string; icon: IconName }> = {
  all: { label: 'All bookmarks', icon: 'all' },
  favorites: { label: 'Favorites', icon: 'favorite' },
  unsorted: { label: 'Unsorted', icon: 'unsorted' },
  untagged: { label: 'Without tags', icon: 'untagged' },
  duplicates: { label: 'Duplicates', icon: 'duplicates' },
  broken: { label: 'Broken links', icon: 'broken' },
  trash: { label: 'Trash', icon: 'trash' }
}
const MAIN: Simple[] = ['all', 'favorites', 'unsorted']
const CLEANUP: Simple[] = ['untagged', 'duplicates', 'broken', 'trash']

/** What the bookmarks dropped on a view become; undefined when it can't take any. */
const DROPS: Partial<Record<Simple, object>> = { favorites: { favorite: true }, unsorted: { collectionId: null } }

type Target = Point & ({ collection: Collection } | { tag: string })

export function Sidebar({ openSettings, sync }: { openSettings: () => void; sync: React.ReactNode }) {
  const { library, nodes, tags, view, go, run, trash, editCollection } = useStore()
  const [menu, setMenu] = useState<Target>()
  const [renaming, setRenaming] = useState<string>()
  const [over, setOver] = useState<string>()
  // Each list of a closed collection stays closed the next time.
  const [closed, setClosed] = useState<string[]>(() => JSON.parse(localStorage.closed ?? '[]'))

  const counts = useMemo(() => {
    const simple = Object.fromEntries(Object.keys(VIEWS).map((name) => [name, inView(library, { name } as View).length])) as Record<Simple, number>
    const own: Record<string, number> = {}
    for (const b of Object.values(library.bookmarks)) if (b.trashedAt === null && b.collectionId) own[b.collectionId] = (own[b.collectionId] ?? 0) + 1
    const total = (n: Node): number => (byId[n.id] = (own[n.id] ?? 0) + n.children.reduce((sum, c) => sum + total(c), 0))
    const byId: Record<string, number> = {}
    nodes.forEach(total)
    return { simple, byId }
  }, [library, nodes])

  /** Lets bookmarks (and collections, when `nest` is there) be dropped on a row. */
  const drop = (key: string, take: (ids: string[]) => void, nest?: (id: string) => void) => {
    const accepts = (e: React.DragEvent) => e.dataTransfer.types.includes(DRAG.bookmarks) || (!!nest && e.dataTransfer.types.includes(DRAG.collection))
    return {
      'data-over': over === key || undefined,
      onDragOver: (e: React.DragEvent) => {
        if (!accepts(e)) return
        e.preventDefault()
        setOver(key)
      },
      onDragLeave: () => setOver(undefined),
      onDrop: (e: React.DragEvent) => {
        setOver(undefined)
        if (!accepts(e)) return
        e.preventDefault()
        e.stopPropagation()
        const ids = e.dataTransfer.getData(DRAG.bookmarks)
        if (ids) take(JSON.parse(ids))
        else nest?.(e.dataTransfer.getData(DRAG.collection))
      }
    }
  }

  const simple = (name: Simple) => (
    <button key={name} className="row" aria-current={view.name === name} onClick={() => go({ name })}
      {...(name === 'trash' ? drop(name, trash) : DROPS[name] ? drop(name, (ids) => run('change', ids, DROPS[name]!)) : {})}>
      <Icon name={VIEWS[name].icon} />
      <span>{VIEWS[name].label}</span>
      {!!counts.simple[name] && <small>{counts.simple[name]}</small>}
    </button>
  )

  const toggle = (id: string) => {
    const next = closed.includes(id) ? closed.filter((c) => c !== id) : [...closed, id]
    localStorage.closed = JSON.stringify(next)
    setClosed(next)
  }

  /** Puts a collection inside another one (null: at the top), unless that one is inside it. */
  const nest = (id: string, parentId: string | null) => {
    for (let up = library.collections[parentId ?? '']; up; up = library.collections[up.parentId ?? '']) if (up.id === id) return
    run('changeCollection', id, { parentId })
  }

  const branch = (list: Node[]) => (
    <ul>
      {list.map((c) => (
        <li key={c.id}>
          <div className="branch">
            {!!c.children.length && (
              <button className="fold" aria-expanded={!closed.includes(c.id)} aria-label={`Collections in ${c.name}`} onClick={() => toggle(c.id)} />
            )}
            <button className="row" aria-current={view.name === 'collection' && view.id === c.id} draggable
              onDragStart={(e) => e.dataTransfer.setData(DRAG.collection, c.id)}
              onClick={() => go({ name: 'collection', id: c.id })}
              onContextMenu={(e) => setMenu({ ...pointOf(e), collection: c })}
              {...drop(c.id, (ids) => run('change', ids, { collectionId: c.id }), (id) => nest(id, c.id))}>
              <i className="ribbon" data-color={c.color} />
              <span>{c.name}</span>
              {!!counts.byId[c.id] && <small>{counts.byId[c.id]}</small>}
            </button>
          </div>
          {!closed.includes(c.id) && !!c.children.length && branch(c.children)}
        </li>
      ))}
    </ul>
  )

  const removeCollection = async (c: Collection) => {
    const into = library.collections[c.parentId ?? '']?.name ?? 'Unsorted'
    if (counts.byId[c.id] && !confirm(`Delete the collection "${c.name}"?\n\nIts bookmarks aren't deleted. They move to ${into}.`)) return
    await run('removeCollection', c.id)
    if (view.name === 'collection' && view.id === c.id) go({ name: 'all' })
  }

  const renameTag = async (from: string, text: string) => {
    setRenaming(undefined)
    const to = text.replace(/,/g, ' ').trim().replace(/^#+/, '')
    if (!to || to === from) return
    await run('renameTag', from, to)
    if (view.name === 'tag' && view.tag === from) go({ name: 'tag', tag: to })
  }
  const removeTag = async (tag: string) => {
    if (!confirm(`Remove the tag "${tag}" from every bookmark?`)) return
    await run('renameTag', tag, null)
    if (view.name === 'tag' && view.tag === tag) go({ name: 'all' })
  }

  return (
    <aside>
      <nav>
        {MAIN.map(simple)}
        <div className="section" {...drop('top', (ids) => run('change', ids, { collectionId: null }), (id) => nest(id, null))}>
          <h2>Collections</h2>
          <button className="plain" aria-label="New collection" title="New collection" onClick={() => editCollection({ parentId: null })}><Icon name="plus" /></button>
        </div>
        {nodes.length ? branch(nodes) : <p className="hint">Group bookmarks by subject. Create one with the plus sign.</p>}
        <div className="section"><h2>Clean up</h2></div>
        {CLEANUP.map(simple)}
        {!!tags.length && <div className="section"><h2>Tags</h2></div>}
        {tags.map(([tag, count]) => renaming === tag
          ? <input key={tag} className="rename" aria-label="Tag name" defaultValue={tag} autoFocus onFocus={(e) => e.target.select()}
              onBlur={(e) => renameTag(tag, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') e.currentTarget.value = tag
                if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
              }} />
          : (
            <button key={tag} className="row" aria-current={view.name === 'tag' && view.tag === tag} onClick={() => go({ name: 'tag', tag })}
              onContextMenu={(e) => setMenu({ ...pointOf(e), tag })} {...drop(`#${tag}`, (ids) => run('tag', ids, [tag]))}>
              <b>#</b><span>{tag}</span><small>{count}</small>
            </button>
          ))}
      </nav>
      <footer>
        {sync}
        <button className="plain" aria-label="Settings" title="Settings" onClick={openSettings}><Icon name="settings" /></button>
      </footer>
      {menu && (
        <ContextMenu at={menu}>
          {'tag' in menu ? (
            <>
              <button onClick={() => setRenaming(menu.tag)}><Icon name="edit" />Rename</button>
              <button onClick={() => removeTag(menu.tag)}><Icon name="trash" />Remove tag</button>
            </>
          ) : (
            <>
              <button onClick={() => editCollection({ id: menu.collection.id, parentId: menu.collection.parentId })}><Icon name="edit" />Edit</button>
              <button onClick={() => editCollection({ parentId: menu.collection.id })}><Icon name="plus" />New collection inside</button>
              <button onClick={() => removeCollection(menu.collection)}><Icon name="trash" />Delete collection</button>
            </>
          )}
        </ContextMenu>
      )}
    </aside>
  )
}
