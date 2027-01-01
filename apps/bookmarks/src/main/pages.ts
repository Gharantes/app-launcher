// Looks pages up: fills in what a bookmark lacks, and notes the ones that are gone.
import { readPage, type PageDetails } from '../core/html.ts'
import type { Bookmark } from '../core/types.ts'
import type { Db } from './db.ts'

const AT_ONCE = 6
const MAX_BYTES = 3_000_000
const GONE = /ERR_NAME_NOT_RESOLVED|ENOTFOUND/

type Fetch = (url: string, options: RequestInit) => Promise<Response>

/** Up to MAX_BYTES of an answer. */
async function read(res: Response): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  let size = 0
  if (res.body) for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    chunks.push(chunk)
    if ((size += chunk.length) > MAX_BYTES) break
  }
  return Buffer.concat(chunks)
}

function decode(bytes: Buffer, type: string): string {
  const named = (text: string) => /charset\s*=\s*["']?([\w-]+)/i.exec(text)?.[1]
  const charset = named(type) ?? named(bytes.subarray(0, 2048).toString('latin1')) ?? 'utf-8'
  try {
    return new TextDecoder(charset).decode(bytes)
  } catch {
    return bytes.toString() // a charset that doesn't exist
  }
}

/** `broken` is null when it can't be told, as when this computer is offline or the site refuses apps. */
export async function lookUp(url: string, fetch: Fetch): Promise<{ broken: boolean | null; details?: Partial<PageDetails> }> {
  let res: Response
  try {
    res = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(20_000) })
    if (res.status === 404 || res.status === 410) return { broken: true }
    // The page of an error, or of a check for robots, doesn't describe the bookmark.
    if (!res.ok) return { broken: null }
    const type = res.headers.get('content-type') ?? ''
    if (type.startsWith('image/')) return { broken: false, details: { cover: url } }
    if (!/html|^$/.test(type)) return { broken: false }
    return { broken: false, details: readPage(decode(await read(res), type), res.url || url) }
  } catch (e) {
    return { broken: GONE.test(String(e) + String((e as Error).cause)) ? true : null }
  }
}

/** What changes in a bookmark: your title and description stay, and only what's missing comes from the page. */
export function filled(b: Bookmark, { broken, details = {} }: Awaited<ReturnType<typeof lookUp>>): Partial<Bookmark> {
  return {
    broken: broken ?? b.broken,
    title: b.title && b.title !== b.url ? b.title : details.title || b.title,
    description: b.description || details.description || '',
    cover: details.cover || b.cover,
    icon: details.icon || b.icon
  }
}

export function pageChecker({ db, fetch, isOnline, onProgress }: { db: Db; fetch: Fetch; isOnline: () => boolean; onProgress: (left: number) => void }) {
  const queue = new Set<string>()
  let active = 0

  async function work() {
    for (const id of queue) {
      queue.delete(id)
      const b = db.library().bookmarks[id]
      if (b && isOnline()) {
        const found = await lookUp(b.url, fetch)
        // Going offline looks like every site being gone.
        if (found.broken && !isOnline()) found.broken = null
        const now = db.library().bookmarks[id]
        if (now?.url === b.url) db.change([id], filled(now, found))
      }
      onProgress(queue.size + active - 1)
    }
  }

  return {
    check(ids: string[]) {
      for (const id of ids) queue.add(id)
      for (let more = Math.min(AT_ONCE - active, queue.size); more > 0; more--) {
        active++
        work().catch((e) => console.error('Could not check a page', e)).finally(() => {
          active--
          onProgress(queue.size + active)
        })
      }
    },
    stop: () => queue.clear()
  }
}
