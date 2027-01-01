import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import type { Imported } from '../core/html.ts'
import { flat, tree, urlKey, webUrl } from '../core/library.ts'
import { COLORS, EMPTY, type Bookmark, type Collection, type Library, type NewBookmark } from '../core/types.ts'

type Kind = keyof Library

/** The library as this computer and the sync service last had it in common. */
export type Base = { address: string; version: string; library: Library }

/**
 * The library, kept in memory and written as it changes. `library()` is never changed in place, so one read
 * earlier is a snapshot. `onChange` runs after each change.
 */
export function openDb(path: string, onChange: () => void = () => {}) {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS items (kind TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (kind, id));
    CREATE TABLE IF NOT EXISTS sync (one INTEGER PRIMARY KEY CHECK (one = 1), json TEXT NOT NULL);
  `)
  const put = db.prepare('INSERT INTO items VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET json = excluded.json')
  const del = db.prepare('DELETE FROM items WHERE kind = ? AND id = ?')
  const putBase = db.prepare('INSERT INTO sync VALUES (1, ?) ON CONFLICT DO UPDATE SET json = excluded.json')

  let library: Library = { bookmarks: {}, collections: {} }
  for (const row of db.prepare('SELECT kind, id, json FROM items').all())
    (library[row.kind as Kind] as Record<string, unknown>)[row.id as string] = JSON.parse(row.json as string)
  const saved = db.prepare('SELECT json FROM sync').get()
  let base: Base = saved ? JSON.parse(saved.json as string) : { address: '', version: '', library: EMPTY }

  /** Writes what differs in `next`, and the new base when there's one. */
  function write(next: Library, nextBase?: Base) {
    let changed = false
    db.exec('BEGIN')
    try {
      for (const kind of ['bookmarks', 'collections'] as const) {
        for (const [id, item] of Object.entries(next[kind])) {
          const old = library[kind][id]
          if (old === item || isDeepStrictEqual(old, item)) continue
          put.run(kind, id, JSON.stringify(item))
          changed = true
        }
        for (const id of Object.keys(library[kind])) {
          if (next[kind][id]) continue
          del.run(kind, id)
          changed = true
        }
      }
      if (nextBase) putBase.run(JSON.stringify(nextBase))
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    if (nextBase) base = nextBase
    if (!changed) return
    library = next
    onChange()
  }

  /** Later than the item's last change, even when this computer's clock is behind the one that made it. */
  const stamp = (old: { updatedAt: number }) => Math.max(Date.now(), old.updatedAt + 1)

  function edit<K extends Kind>(kind: K, ids: string[], change: (item: Library[K][string]) => object) {
    const items = { ...library[kind] } as Record<string, Library[K][string]>
    for (const id of ids) {
      const old = items[id]
      if (!old) continue // deleted meanwhile
      const next = { ...old, ...change(old) }
      if (!isDeepStrictEqual(old, next)) items[id] = { ...next, updatedAt: stamp(old) }
    }
    write({ ...library, [kind]: items })
  }

  const blank = (b: NewBookmark): Bookmark => {
    const url = webUrl(b.url)
    if (!url) throw new Error("That isn't a web address.")
    const now = Date.now()
    return {
      id: randomUUID(), url, title: b.title || url, description: b.description ?? '', note: b.note ?? '', cover: b.cover ?? '', icon: b.icon ?? '',
      tags: b.tags ?? [], collectionId: b.collectionId ?? null, favorite: b.favorite ?? false, broken: false,
      createdAt: b.createdAt ?? now, updatedAt: now, trashedAt: null
    }
  }

  const find = (url: string): Bookmark | undefined => {
    const key = urlKey(webUrl(url) ?? url)
    const found = Object.values(library.bookmarks).filter((b) => urlKey(b.url) === key)
    return found.find((b) => b.trashedAt === null) ?? found[0]
  }

  const newCollection = (name: string, parentId: string | null, others: Library['collections'], color?: Collection['color']): Collection => {
    const used = Object.values(others).map((c) => c.color)
    const count = (c: string) => used.filter((u) => u === c).length
    return { id: randomUUID(), name, parentId, updatedAt: Date.now(), color: color ?? COLORS.toSorted((a, b) => count(a) - count(b))[0] }
  }

  return {
    library: () => library,
    base: () => base,
    write,
    find,
    close: () => db.close(),

    /** Saves a page; one that's already here is taken out of the trash and returned as it is. */
    add(bookmark: NewBookmark): { id: string; existed: boolean } {
      const old = find(bookmark.url)
      if (old) {
        edit('bookmarks', [old.id], () => ({ trashedAt: null }))
        return { id: old.id, existed: old.trashedAt === null }
      }
      const added = blank(bookmark)
      write({ ...library, bookmarks: { ...library.bookmarks, [added.id]: added } })
      return { id: added.id, existed: false }
    },

    change: (ids: string[], changes: Partial<Omit<Bookmark, 'id' | 'updatedAt'>>) => edit('bookmarks', ids, () => changes),

    tag: (ids: string[], add: string[], remove: string[] = []) =>
      edit('bookmarks', ids, (b) => ({ tags: [...new Set([...b.tags.filter((t) => !remove.includes(t)), ...add])] })),

    /** Renames a tag everywhere, or removes it when `to` is null. */
    renameTag(from: string, to: string | null) {
      const ids = Object.values(library.bookmarks).filter((b) => b.tags.includes(from)).map((b) => b.id)
      edit('bookmarks', ids, (b) => ({ tags: [...new Set(b.tags.flatMap((t) => (t !== from ? [t] : to ? [to] : [])))] }))
    },

    /** Deletes bookmarks for good. */
    remove(ids: string[]) {
      const bookmarks = { ...library.bookmarks }
      for (const id of ids) delete bookmarks[id]
      write({ ...library, bookmarks })
    },

    addCollection(c: { name: string; parentId: string | null; color?: Collection['color'] }): string {
      const added = newCollection(c.name, c.parentId, library.collections, c.color)
      write({ ...library, collections: { ...library.collections, [added.id]: added } })
      return added.id
    },

    changeCollection: (id: string, changes: Partial<Pick<Collection, 'name' | 'color' | 'parentId'>>) => edit('collections', [id], () => changes),

    /** Deletes a collection. What it held moves to the one it was in; its bookmarks may end up unsorted. */
    removeCollection(id: string) {
      const gone = library.collections[id]
      if (!gone) return
      const { [id]: _, ...collections } = library.collections
      for (const c of Object.values(collections)) if (c.parentId === id) collections[c.id] = { ...c, parentId: gone.parentId, updatedAt: stamp(c) }
      const bookmarks = { ...library.bookmarks }
      for (const b of Object.values(bookmarks)) if (b.collectionId === id) bookmarks[b.id] = { ...b, collectionId: gone.parentId, updatedAt: stamp(b) }
      write({ bookmarks, collections })
    },

    /** Adds the bookmarks of a file, making its folders. Those already here stay as they are. */
    import(imported: Imported[]): { added: number; existed: number } {
      const bookmarks = { ...library.bookmarks }
      const collections = { ...library.collections }
      const known = new Set(Object.values(bookmarks).map((b) => urlKey(b.url)))
      const ids = new Map(flat(tree(collections)).map((c) => [JSON.stringify([c.parentId, c.name]), c.id]))
      let added = 0
      for (const { folders, ...bookmark } of imported) {
        if (known.has(urlKey(bookmark.url))) continue
        known.add(urlKey(bookmark.url))
        let collectionId: string | null = null
        for (const name of folders) {
          const key: string = JSON.stringify([collectionId, name])
          if (!ids.has(key)) {
            const c = newCollection(name, collectionId, collections)
            collections[c.id] = c
            ids.set(key, c.id)
          }
          collectionId = ids.get(key)!
        }
        const b = blank({ ...bookmark, collectionId })
        bookmarks[b.id] = b
        added++
      }
      write({ bookmarks, collections })
      return { added, existed: imported.length - added }
    }
  }
}

export type Db = ReturnType<typeof openDb>
