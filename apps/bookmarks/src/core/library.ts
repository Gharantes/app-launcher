import type { Bookmark, Collection, Library } from './types.ts'

export type View =
  | { name: 'all' | 'favorites' | 'unsorted' | 'untagged' | 'duplicates' | 'broken' | 'trash' }
  | { name: 'collection'; id: string }
  | { name: 'tag'; tag: string }

export type Sort = 'newest' | 'oldest' | 'title' | 'site'

/** The address when it's a web page, or null. A missing https:// is added. */
export function webUrl(text: string): string | null {
  const trimmed = text.trim()
  const url = URL.parse(/^[a-z][a-z\d+.-]*:/i.test(trimmed) && !/^[\w.-]+:\d/.test(trimmed) ? trimmed : `${/^localhost\b/i.test(trimmed) ? 'http' : 'https'}://${trimmed}`)
  if (!url || !/^https?:$/.test(url.protocol) || /\s/.test(trimmed)) return null
  return url.hostname.includes('.') || url.hostname === 'localhost' || url.hostname.startsWith('[') ? url.href : null
}

export const site = (url: string) => URL.parse(url)?.hostname.replace(/^www\./, '') ?? url

const TRACKING = /^(utm_\w+|fbclid|gclid|igshid|mc_[ce]id)$/

/** The same for addresses that lead to the same page. */
export function urlKey(address: string): string {
  const url = URL.parse(address)
  if (!url) return address
  for (const name of [...url.searchParams.keys()]) if (TRACKING.test(name)) url.searchParams.delete(name)
  // Some sites keep the page after the #.
  const hash = /^#[!/]/.test(url.hash) ? url.hash : ''
  return `${url.host.replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}${url.search}${hash}`
}

/** Without accents or case, so that "cafe" finds "Café". */
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Tags as typed, separated by commas: trimmed, without # or repeats. */
export const parseTags = (text: string) =>
  [...new Map(text.split(',').map((t) => t.trim().replace(/^#+/, '').trim()).filter(Boolean).map((t) => [fold(t), t])).values()]

export type Node = Collection & { children: Node[]; /** Its name after those it's in. */ path: string }

/** The collections as a tree, by name. */
export function tree(collections: Library['collections']): Node[] {
  const nodes = new Map(Object.values(collections).map((c): [string, Node] => [c.id, { ...c, children: [], path: c.name }]))
  const roots: Node[] = []
  for (const node of nodes.values()) {
    // Two computers can each put one collection inside the other: whichever leads back to itself stays at the top.
    const seen = new Set([node.id])
    let parent = nodes.get(node.parentId ?? '')
    while (parent && !seen.has(parent.id)) {
      seen.add(parent.id)
      parent = nodes.get(parent.parentId ?? '')
    }
    const home = parent ? undefined : nodes.get(node.parentId ?? '')
    ;(home?.children ?? roots).push(node)
  }
  const arrange = (list: Node[], path: string) => {
    list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    for (const node of list) {
      node.path = path + node.name
      arrange(node.children, `${node.path} / `)
    }
    return list
  }
  return arrange(roots, '')
}

/** A tree's collections, each after the one it's in. */
export const flat = (nodes: Node[]): Node[] => nodes.flatMap((n) => [n, ...flat(n.children)])

/** A collection and the ones inside it. */
export const within = (nodes: Node[], id: string): Set<string> =>
  new Set(flat(flat(nodes).filter((n) => n.id === id)).map((n) => n.id))

/** The bookmarks that have another one for the same page. */
export function duplicates(bookmarks: Bookmark[]): Bookmark[] {
  const byKey = Map.groupBy(bookmarks, (b) => urlKey(b.url))
  return [...byKey.values()].filter((same) => same.length > 1).flat()
}

export function inView(library: Library, view: View): Bookmark[] {
  const all = Object.values(library.bookmarks)
  if (view.name === 'trash') return all.filter((b) => b.trashedAt !== null)
  const kept = all.filter((b) => b.trashedAt === null)
  switch (view.name) {
    case 'all': return kept
    case 'favorites': return kept.filter((b) => b.favorite)
    case 'unsorted': return kept.filter((b) => !library.collections[b.collectionId ?? ''])
    case 'untagged': return kept.filter((b) => !b.tags.length)
    case 'broken': return kept.filter((b) => b.broken)
    case 'duplicates': return duplicates(kept)
    case 'tag': return kept.filter((b) => b.tags.includes(view.tag))
    case 'collection': {
      const ids = within(tree(library.collections), view.id)
      return kept.filter((b) => ids.has(b.collectionId ?? ''))
    }
  }
}

/** Finds every word of the query; `#tag` looks only at tags and `site:name` only at the address's site. */
export function search(bookmarks: Bookmark[], query: string): Bookmark[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  return bookmarks.filter((b) => {
    const tags = b.tags.map(fold)
    const text = fold([b.title, b.url, b.description, b.note].join('\n'))
    return words.every((word) => {
      if (/^#./.test(word)) return tags.some((t) => t.split(' ').some((part) => part.startsWith(word.slice(1))))
      if (/^site:./.test(word)) return site(b.url).includes(word.slice(5))
      return text.includes(word) || tags.some((t) => t.includes(word))
    })
  })
}

const SORTS: Record<Sort, (a: Bookmark, b: Bookmark) => number> = {
  newest: (a, b) => b.createdAt - a.createdAt,
  oldest: (a, b) => a.createdAt - b.createdAt,
  title: (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }),
  site: (a, b) => site(a.url).localeCompare(site(b.url)) || b.createdAt - a.createdAt
}

/** Duplicates are kept side by side, whatever the order. */
export const arrange = (bookmarks: Bookmark[], sort: Sort, view: View) =>
  view.name === 'duplicates'
    ? bookmarks.toSorted((a, b) => urlKey(a.url).localeCompare(urlKey(b.url)) || a.createdAt - b.createdAt)
    : bookmarks.toSorted(SORTS[sort])

/** Each tag in use and how many bookmarks have it, by name. */
export function tagCounts(library: Library): [string, number][] {
  const counts = new Map<string, number>()
  for (const b of Object.values(library.bookmarks))
    if (b.trashedAt === null) for (const tag of b.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  return [...counts].sort(([a], [b]) => a.localeCompare(b))
}
