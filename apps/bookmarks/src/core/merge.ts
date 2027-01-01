// Combines the library of this computer with the one on the sync service, field by field, given the one they
// both last had (`base`). That is how a deletion is told from something new, without keeping what was deleted.
import { isDeepStrictEqual as same } from 'node:util'
import type { Bookmark, Collection, Library } from './types.ts'

type Item = Bookmark | Collection
type Items<T> = Record<string, T>

/** Tags added on either side stay, and those removed on either side go. */
const mergeTags = (base: string[], mine: string[], theirs: string[]) =>
  [...new Set([...mine, ...theirs])].filter((tag) => !base.includes(tag) || (mine.includes(tag) && theirs.includes(tag)))

function mergeItem<T extends Item>(base: T | undefined, mine: T, theirs: T): T {
  if (same(mine, theirs)) return mine
  const was = (base ?? {}) as Record<string, unknown>
  const [m, t] = [mine, theirs] as unknown as Record<string, unknown>[]
  // A field changed on both sides takes the latest change.
  const newer = theirs.updatedAt > mine.updatedAt ? t : m
  const out: Record<string, unknown> = {}
  for (const key of new Set([...Object.keys(m), ...Object.keys(t)])) {
    if (key === 'tags') out[key] = mergeTags((was[key] as string[]) ?? [], m[key] as string[], t[key] as string[])
    else out[key] = same(m[key], was[key]) ? t[key] : same(t[key], was[key]) ? m[key] : newer[key]
  }
  out.updatedAt = Math.max(mine.updatedAt, theirs.updatedAt)
  return out as T
}

function mergeItems<T extends Item>(base: Items<T>, mine: Items<T>, theirs: Items<T>): Items<T> {
  const out: Items<T> = {}
  for (const id of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    const b: T | undefined = base[id]
    const m: T | undefined = mine[id]
    const t: T | undefined = theirs[id]
    if (m && t) out[id] = mergeItem(b, m, t)
    // Deleted on one side: it goes, unless the other side changed it since.
    else if (!b || !same(b, m ?? t)) out[id] = (m ?? t)!
  }
  return out
}

export const merge = (base: Library, mine: Library, theirs: Library): Library => ({
  bookmarks: mergeItems(base.bookmarks, mine.bookmarks, theirs.bookmarks),
  collections: mergeItems(base.collections, mine.collections, theirs.collections)
})
