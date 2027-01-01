export const COLORS = ['crimson', 'saffron', 'moss', 'teal', 'cobalt', 'plum', 'rose', 'slate'] as const
export type Color = (typeof COLORS)[number]

export type Bookmark = {
  id: string
  url: string
  title: string
  description: string
  note: string
  /** Addresses of the page's picture and icon, or ''. */
  cover: string
  icon: string
  tags: string[]
  /** null: unsorted. May name a collection that another computer deleted, which also counts as unsorted. */
  collectionId: string | null
  favorite: boolean
  /** The page was gone the last time it was checked. */
  broken: boolean
  createdAt: number
  updatedAt: number
  /** null: not in the trash. */
  trashedAt: number | null
}

export type Collection = { id: string; name: string; color: Color; parentId: string | null; updatedAt: number }

export type Library = { bookmarks: Record<string, Bookmark>; collections: Record<string, Collection> }

export const EMPTY: Library = { bookmarks: {}, collections: {} }

/** What a new bookmark may come with. */
export type NewBookmark = { url: string } & Partial<Omit<Bookmark, 'id' | 'updatedAt' | 'trashedAt'>>

export type SyncStatus = { connected: boolean; running: boolean; last: number | null; error: string | null }
