import { createContext, useContext } from 'react'
import type { Node, View } from '../core/library.ts'
import type { Library } from '../core/types.ts'
import type { Commands } from '../main/index.ts'
import type { Api } from '../preload/index.ts'

declare global {
  interface Window {
    api: Api
  }
}

export const reason = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking.*?Error: /, '') : String(e))

/** What an item dragged inside the app is; the data is its ids, as JSON. */
export const DRAG = { bookmarks: 'application/x-bookmarks', collection: 'application/x-collection' }

export type Toast = { text: string; action?: { label: string; run: () => void } }

export type Store = {
  library: Library
  /** The collections as a tree, and in a row. */
  nodes: Node[]
  collections: Node[]
  tags: [string, number][]
  view: View
  go: (view: View) => void
  /** Runs a command, showing its error. Resolves to undefined when it fails. */
  run: <K extends keyof Commands>(name: K, ...args: Parameters<Commands[K]>) => Promise<Awaited<ReturnType<Commands[K]>> | undefined>
  say: (toast: Toast) => void
  /** Moves bookmarks to the trash, offering to undo it. */
  trash: (ids: string[]) => void
  /** Opens the dialog that edits a collection, or creates one. */
  editCollection: (collection: { id?: string; parentId: string | null }) => void
}

export const StoreContext = createContext<Store>(null!)
export const useStore = () => useContext(StoreContext)
