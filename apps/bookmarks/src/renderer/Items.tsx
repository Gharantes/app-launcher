import { memo, useEffect, useRef, useState } from 'react'
import { site } from '../core/library.ts'
import type { Bookmark } from '../core/types.ts'
import { DRAG, useStore } from './store.ts'
import { ContextMenu, Icon, Picture, pointOf, type Point } from './ui.tsx'

const STEP = 120

const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

type ItemProps = {
  b: Bookmark
  color: string
  collection?: string
  selected: boolean
  onClick: (e: React.MouseEvent, id: string) => void
  onMenu: (e: React.MouseEvent, id: string) => void
  onDrag: (e: React.DragEvent, b: Bookmark) => void
  open: (id: string) => void
  pull: (b: Bookmark) => void
}

const Item = memo(({ b, color, collection, selected, onClick, onMenu, onDrag, open, pull }: ItemProps) => (
  <li data-color={color} data-id={b.id} draggable onDragStart={(e) => onDrag(e, b)} onContextMenu={(e) => onMenu(e, b.id)}>
    <button className="pick" aria-pressed={selected} aria-label={b.title} onClick={(e) => onClick(e, b.id)} onDoubleClick={() => open(b.id)}
      onAuxClick={(e) => e.button === 1 && open(b.id)} />
    <div className="cover">
      <span>{site(b.url)}</span>
      <Picture src={b.cover} />
    </div>
    <div className="text">
      <h3>{b.title}</h3>
      <p>{b.description}</p>
      <div className="meta">
        <Picture src={b.icon} className="favicon" />
        <span className="site">{site(b.url)}</span>
        {b.broken && <span className="gone">Broken link</span>}
        {collection && <span className="where">{collection}</span>}
        {b.tags.map((t) => <span key={t} className="tag">{t}</span>)}
        <time>{day.format(b.createdAt)}</time>
      </div>
    </div>
    <button className="ribbon" aria-pressed={b.favorite} aria-label={`Favorite: ${b.title}`} title={b.favorite ? 'Remove from favorites' : 'Add to favorites'} onClick={() => pull(b)} />
  </li>
))

export function Items({ items, mode, selected, select }: { items: Bookmark[]; mode: 'cards' | 'list'; selected: Set<string>; select: (ids: string[]) => void }) {
  const { library, view, run, trash } = useStore()
  const [shown, setShown] = useState(STEP)
  const [menu, setMenu] = useState<Point>()
  const list = useRef<HTMLUListElement>(null)
  const end = useRef<HTMLDivElement>(null)
  /** Where a range selected with Shift starts. */
  const anchor = useRef<string>(undefined)

  // Long lists are drawn as they're scrolled.
  useEffect(() => {
    const watcher = new IntersectionObserver(([e]) => e.isIntersecting && setShown((n) => n + STEP), { rootMargin: '1200px' })
    watcher.observe(end.current!)
    return () => watcher.disconnect()
  }, [shown, items.length])

  // The same functions every time, so that only what changed is drawn again.
  const live = useRef({ items, selected, select })
  live.current = { items, selected, select }
  const [on] = useState(() => {
    const open = (id: string) => void run('open', [id])
    return {
      open,
      pull: (b: Bookmark) => void run('change', [b.id], { favorite: !b.favorite }),
      onClick(e: React.MouseEvent, id: string) {
        const { items, selected, select } = live.current
        if (e.shiftKey && anchor.current) {
          const [from, to] = [anchor.current, id].map((i) => items.findIndex((b) => b.id === i)).sort((a, b) => a - b)
          if (from >= 0) return select(items.slice(from, to + 1).map((b) => b.id))
        }
        anchor.current = id
        if (!e.ctrlKey && !e.metaKey) return select([id])
        const next = new Set(selected)
        if (!next.delete(id)) next.add(id)
        select([...next])
      },
      onMenu(e: React.MouseEvent, id: string) {
        const { selected, select } = live.current
        if (!selected.has(id)) select([id])
        setMenu(pointOf(e))
      },
      onDrag(e: React.DragEvent, b: Bookmark) {
        const { selected } = live.current
        e.dataTransfer.setData(DRAG.bookmarks, JSON.stringify(selected.has(b.id) ? [...selected] : [b.id]))
        // For dropping it on a browser or a text.
        e.dataTransfer.setData('text/uri-list', b.url)
        e.dataTransfer.setData('text/plain', b.url)
      }
    }
  })

  const ids = [...selected]
  const onKeyDown = (e: React.KeyboardEvent) => {
    const all = [...list.current!.querySelectorAll<HTMLElement>('.pick')]
    const at = all.indexOf(document.activeElement as HTMLElement)
    if (at < 0) return
    const top = (el: HTMLElement) => el.getBoundingClientRect().top
    const columns = all.filter((el) => top(el) === top(all[0])).length
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key]
    if (step) {
      e.preventDefault()
      const next = all[at + step]
      next?.focus()
      next?.scrollIntoView({ block: 'nearest' })
      if (next) on.onClick({ shiftKey: e.shiftKey } as React.MouseEvent, next.closest('li')!.dataset.id!)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      run('open', ids.length ? ids : [all[at].closest('li')!.dataset.id!])
    }
  }

  const showWhere = view.name !== 'collection'
  return (
    <>
      <ul ref={list} className={mode} onKeyDown={onKeyDown}>
        {items.slice(0, shown).map((b) => {
          const c = library.collections[b.collectionId ?? '']
          return <Item key={b.id} b={b} color={c?.color ?? 'none'} collection={showWhere ? c?.name : undefined} selected={selected.has(b.id)} {...on} />
        })}
      </ul>
      <div ref={end} />
      {menu && !!ids.length && (
        <ContextMenu at={menu}>
          <button onClick={() => run('open', ids)}><Icon name="open" />Open in browser</button>
          <button onClick={() => run('copy', ids.map((id) => library.bookmarks[id]?.url).join('\n'))}><Icon name="copy" />Copy {ids.length > 1 ? 'addresses' : 'address'}</button>
          <button onClick={() => run('check', ids)}><Icon name="refresh" />Check link and update picture</button>
          {view.name === 'trash'
            ? <button onClick={() => run('change', ids, { trashedAt: null })}><Icon name="restore" />Restore</button>
            : <button onClick={() => trash(ids)}><Icon name="trash" />Move to trash</button>}
        </ContextMenu>
      )}
    </>
  )
}
