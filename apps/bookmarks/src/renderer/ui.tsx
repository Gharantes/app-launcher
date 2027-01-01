import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { parseTags } from '../core/library.ts'
import { useStore } from './store.ts'

const ICONS = {
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  search: 'M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0zM15.5 15.5L20 20',
  all: 'M5 4h14v4H5zM5 10h14v4H5zM5 16h14v4H5z',
  favorite: 'M7 4h10v16l-5-4-5 4z',
  unsorted: 'M4 13l3-8h10l3 8v6H4zM4 13h5l1 3h4l1-3h5',
  untagged: 'M4 4h8l8 8-8 8-8-8zM8 8h.01',
  duplicates: 'M9 9h11v11H9zM15 9V4H4v11h5',
  broken: 'M10 14l-3 3a3.5 3.5 0 0 1-5-5l3-3M14 10l3-3a3.5 3.5 0 0 1 5 5l-3 3M9 4v2M4 9h2M15 20v-2M20 15h-2',
  trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  cards: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  list: 'M4 6h16M4 12h16M4 18h16',
  open: 'M13 5h6v6M19 5l-9 9M10 6H5v13h13v-5',
  copy: 'M9 9h10v11H9zM15 9V4H5v11h4',
  refresh: 'M19 12a7 7 0 1 1-2.05-4.95L19 9M19 5v4h-4',
  restore: 'M5 12a7 7 0 1 0 2.05-4.95L5 9M5 5v4h4',
  edit: 'M5 19l1-4L16 5l3 3L9 18z',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  cloud: 'M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9.500A4.300 4.300 0 0 1 17 18z'
}
export type IconName = keyof typeof ICONS

export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>
)

export const IconButton = ({ icon, label, ...rest }: { icon: IconName; label: string } & React.ComponentProps<'button'>) => (
  <button type="button" className="plain" aria-label={label} title={label} {...rest}><Icon name={icon} /></button>
)

/** A picture from the web; nothing when it can't be shown. */
export function Picture({ src, ...rest }: React.ComponentProps<'img'>) {
  const [failed, setFailed] = useState('')
  return src && failed !== src ? <img src={src} alt="" loading="lazy" draggable={false} onError={() => setFailed(src)} {...rest} /> : null
}

export type Point = { x: number; y: number }

/** A list of actions, opened at the pointer each time `at` changes. */
export function ContextMenu({ at, children }: { at: Point; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const menu = ref.current!
    menu.showPopover()
    menu.querySelector('button')?.focus()
    const left = Math.min(at.x, innerWidth - menu.offsetWidth - 10)
    const top = Math.min(at.y, innerHeight - menu.offsetHeight - 10)
    menu.style.inset = `${top}px auto auto ${left}px`
  }, [at])
  const move = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const all = [...ref.current!.querySelectorAll('button')]
    all.at((all.indexOf(document.activeElement as HTMLButtonElement) + step) % all.length)?.focus()
  }
  return <div ref={ref} popover="auto" className="menu" onKeyDown={move} onClick={(e) => e.currentTarget.hidePopover()}>{children}</div>
}

/** Where a context menu opens: at the pointer, or at the item when it was asked for with the keyboard. */
export function pointOf(e: React.MouseEvent): Point {
  e.preventDefault()
  if (e.clientX || e.clientY) return { x: e.clientX, y: e.clientY }
  const box = e.currentTarget.getBoundingClientRect()
  return { x: box.left + 20, y: box.bottom }
}

export function Dialog({ title, close, className, children }: { title: string; close: () => void; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current!.showModal(), [])
  return (
    <dialog ref={ref} className={className} aria-label={title} onClose={close} onMouseDown={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
      <div>
        <header><h2>{title}</h2><IconButton icon="close" label="Close" onClick={() => ref.current!.close()} /></header>
        {children}
      </div>
    </dialog>
  )
}

/** A text field that saves when you leave it, and takes changes from elsewhere while you aren't in it. */
export function TextField({ label, value, save, multiline }: { label: string; value: string; save: (value: string) => void; multiline?: boolean }) {
  const [draft, setDraft] = useState<string>()
  const latest = useRef(() => {})
  latest.current = () => {
    if (draft !== undefined && draft !== value) save(draft)
    setDraft(undefined)
  }
  useEffect(() => {
    const leave = () => latest.current()
    window.addEventListener('beforeunload', leave)
    return () => {
      window.removeEventListener('beforeunload', leave)
      leave()
    }
  }, [])
  const Tag = multiline ? 'textarea' : 'input'
  return (
    <label className="field">
      <span>{label}</span>
      <Tag
        value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => latest.current()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setDraft(undefined)
          if (e.key === 'Enter' && !multiline) e.currentTarget.blur()
        }}
      />
    </label>
  )
}

/** Tags as chips, with a field that adds more, separated by commas or Enter. */
export function TagField({ tags, add, remove }: { tags: string[]; add: (tags: string[]) => void; remove?: (tag: string) => void }) {
  const { tags: known } = useStore()
  const [text, setText] = useState('')
  const id = useId()
  const commit = (value: string) => {
    const names = parseTags(value)
      // As it was written before, so that "News" and "news" don't become two tags.
      .map((t) => known.find(([k]) => k.toLowerCase() === t.toLowerCase())?.[0] ?? t)
      .filter((t) => !tags.includes(t))
    if (names.length) add(names)
    setText('')
  }
  return (
    <div className="field">
      <label htmlFor={id}>{remove ? 'Tags' : 'Add tags'}</label>
      <div className="tags">
        {tags.map((t) => (
          <span key={t} className="tag">{t}{remove && <button type="button" aria-label={`Remove the tag ${t}`} onClick={() => remove(t)}><Icon name="close" /></button>}</span>
        ))}
        <input
          id={id} list={`${id}-known`} value={text} placeholder={tags.length ? '' : 'design, to read'}
          onChange={(e) => (e.target.value.includes(',') ? commit(e.target.value) : setText(e.target.value))}
          onBlur={() => commit(text)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              commit(text)
            }
            if (e.key === 'Backspace' && !text && tags.length) remove?.(tags.at(-1)!)
          }}
        />
        <datalist id={`${id}-known`}>{known.filter(([t]) => !tags.includes(t)).map(([t]) => <option key={t} value={t} />)}</datalist>
      </div>
    </div>
  )
}

/** Chooses a collection. `mixed` is what it says when the bookmarks are in different ones. */
export function CollectionSelect({ label, value, choose, none = 'Unsorted', without, mixed }: {
  label: string; value: string | null | undefined; choose: (id: string | null) => void; none?: string; without?: Set<string>; mixed?: string
}) {
  const { collections } = useStore()
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value === undefined ? 'mixed' : value ?? ''} onChange={(e) => choose(e.target.value || null)}>
        {value === undefined && <option value="mixed" disabled>{mixed}</option>}
        <option value="">{none}</option>
        {collections.filter((c) => !without?.has(c.id)).map((c) => <option key={c.id} value={c.id}>{c.path}</option>)}
      </select>
    </label>
  )
}
