// Reads web pages, and the bookmarks file (.html) that every browser and Raindrop import and export.
import { Parser } from 'htmlparser2'
import { flat, tree, webUrl } from './library.ts'
import type { Library, NewBookmark } from './types.ts'

export type PageDetails = { title: string; description: string; cover: string; icon: string }

const clean = (text = '') => text.replace(/\s+/g, ' ').trim()

/** What a page says about itself. `url` is where it was found. */
export function readPage(html: string, url: string): PageDetails {
  const meta: Record<string, string> = {}
  const icons: { href: string; rank: number }[] = []
  let base = url
  let title = ''
  let inTitle = false
  const parser = new Parser({
    onopentag(name, a) {
      // Only the page's own: drawings (svg) have titles too.
      if (name === 'title') inTitle = !title
      else if (name === 'base' && a.href) base = URL.parse(a.href, url)?.href ?? url
      else if (name === 'meta') {
        const key = (a.property ?? a.name ?? '').toLowerCase()
        if (key && a.content) meta[key] ??= a.content
      } else if (name === 'link' && a.href) {
        const rel = (a.rel ?? '').toLowerCase().split(/\s+/)
        if (rel.includes('icon')) icons.push({ href: a.href, rank: a.type === 'image/svg+xml' ? 64 : parseInt(a.sizes ?? '') || 16 })
        else if (rel.includes('apple-touch-icon')) icons.push({ href: a.href, rank: 33 })
      }
    },
    ontext: (text) => void (inTitle && (title += text)),
    onclosetag: (name) => void (name === 'title' && (inTitle = false))
  })
  parser.end(html)
  const link = (href?: string) => {
    const found = href && URL.parse(href.trim(), base)
    return found && /^https?:$/.test(found.protocol) ? found.href : ''
  }
  return {
    title: clean(meta['og:title'] || title || meta['twitter:title']),
    description: clean(meta['og:description'] || meta.description || meta['twitter:description']).slice(0, 1000),
    cover: link(meta['og:image'] || meta['og:image:url'] || meta['twitter:image'] || meta['twitter:image:src']),
    icon: link(icons.sort((a, b) => b.rank - a.rank)[0]?.href ?? '/favicon.ico')
  }
}

/** A bookmark in a file, with the names of the folders it's in, outermost first. */
export type Imported = NewBookmark & { folders: string[] }

/** `skipped` counts what isn't a web page, such as the browser's own pages and scripts. */
export function readBookmarksFile(html: string): { bookmarks: Imported[]; skipped: number } {
  const bookmarks: Imported[] = []
  let skipped = 0
  // One per open list; null for a list with no heading, such as the outermost.
  const folders: (string | null)[] = []
  let heading: string | null = null
  let text = ''
  let link: Record<string, string> | null = null
  let last: Imported | null = null
  let described: Imported | null = null

  const endDescription = () => {
    if (described) described.description = clean(text)
    described = null
  }
  const parser = new Parser({
    onopentag(name, attributes) {
      if (name === 'br') return
      endDescription()
      if (name === 'dl') {
        folders.push(heading)
        heading = null
      } else if (name === 'h3' || name === 'a') {
        text = ''
        link = name === 'a' ? attributes : null
      } else if (name === 'dd') {
        text = ''
        described = last
      }
    },
    ontext: (part) => void (text += part),
    onclosetag(name) {
      if (name === 'h3') {
        heading = clean(text) || 'Untitled'
        last = null
      } else if (name === 'dl') {
        endDescription()
        folders.pop()
      } else if (name === 'a' && link) {
        last = toBookmark(link, clean(text), folders.filter((f) => f !== null))
        if (last) bookmarks.push(last)
        else skipped++
        link = null
      }
    },
    onend: endDescription
  })
  parser.end(html)
  return { bookmarks, skipped }
}

function toBookmark(a: Record<string, string>, title: string, folders: string[]): Imported | null {
  const url = /^https?:/i.test(a.href ?? '') ? webUrl(a.href) : null
  if (!url) return null
  const time = Number(a.add_date)
  return {
    url,
    title,
    // Raindrop's name for those in no collection.
    folders: folders.length === 1 && folders[0] === 'Unsorted' ? [] : folders,
    // Most write seconds, and some milliseconds.
    createdAt: time > 0 ? (time > 1e11 ? time : time * 1000) : undefined,
    tags: (a.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean),
    cover: (a['data-cover'] && webUrl(a['data-cover'])) || '',
    icon: (a.icon_uri && webUrl(a.icon_uri)) || '',
    note: a['data-note'] ?? '',
    favorite: a['data-important'] === 'true'
  }
}

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

/** The bookmarks file of a library, without the trash. */
export function writeBookmarksFile(library: Library): string {
  const roots = tree(library.collections)
  const known = new Set(flat(roots).map((c) => c.id))
  const kept = Object.values(library.bookmarks).filter((b) => b.trashedAt === null)
  const byCollection = Map.groupBy(kept, (b) => (known.has(b.collectionId ?? '') ? b.collectionId : null))
  const list = (id: string | null, children: typeof roots, pad: string): string => {
    const inside = `${pad}    `
    const folders = children.map((c) => `${inside}<DT><H3>${escape(c.name)}</H3>\n${list(c.id, c.children, inside)}`)
    const links = (byCollection.get(id) ?? []).map((b) => {
      const attributes = {
        HREF: b.url, ADD_DATE: String(Math.floor(b.createdAt / 1000)), TAGS: b.tags.join(','),
        ICON_URI: b.icon, 'DATA-COVER': b.cover, 'DATA-NOTE': b.note, 'DATA-IMPORTANT': b.favorite ? 'true' : ''
      }
      const written = Object.entries(attributes).filter(([, v]) => v).map(([k, v]) => ` ${k}="${escape(v)}"`).join('')
      return `${inside}<DT><A${written}>${escape(b.title)}</A>\n${b.description ? `${inside}<DD>${escape(b.description)}\n` : ''}`
    })
    return `${pad}<DL><p>\n${[...folders, ...links].join('')}${pad}</DL><p>\n`
  }
  return `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
${list(null, roots, '')}`
}
