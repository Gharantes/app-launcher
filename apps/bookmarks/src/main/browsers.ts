// Where the browser extension (extension/) saves pages and asks about them, on this computer only.
import { createServer, type IncomingMessage } from 'node:http'
import { flat, parseTags, tagCounts, tree, webUrl } from '../core/library.ts'
import type { Db } from './db.ts'

/** The extension has it too: extension/app.js and extension/manifest.json. */
export const PORT = 47823

// A web page can't send these as its origin.
const EXTENSION = /^(chrome|moz)-extension:\/\/[\w-]+$/

async function readJson(req: IncomingMessage): Promise<any> {
  let text = ''
  for await (const chunk of req.setEncoding('utf8')) if ((text += chunk).length > 200_000) throw new Error('Too long')
  const body = JSON.parse(text)
  if (!body || typeof body !== 'object') throw new Error('Not an object')
  return body
}

/** `allow` asks whether the extension at an origin may use the library. `onSaved` gets each page saved. */
export function browserServer({ db, allow, onSaved }: { db: Db; allow: (origin: string) => Promise<boolean>; onSaved: (id: string, existed: boolean) => void }) {
  function lookup({ url }: { url?: unknown }) {
    const library = db.library()
    const found = typeof url === 'string' ? db.find(url) : undefined
    return {
      collections: flat(tree(library.collections)).map(({ id, path }) => ({ id, path })),
      tags: tagCounts(library).map(([tag]) => tag),
      saved: found?.trashedAt === null ? found : null
    }
  }

  function save(page: Record<string, unknown>) {
    const text = (v: unknown, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : undefined)
    const address = text(page.url, 20_000)
    const url = address && webUrl(address)
    if (!url) throw new Error("That isn't a web address")
    // Only what was sent: saving from a link sends no more than its address.
    const collectionId = typeof page.collectionId === 'string' && db.library().collections[page.collectionId] ? page.collectionId : null
    const chosen = Object.fromEntries(Object.entries({
      title: text(page.title),
      note: text(page.note, 20_000),
      tags: typeof page.tags === 'string' ? parseTags(page.tags.slice(0, 2000)) : undefined,
      favorite: typeof page.favorite === 'boolean' ? page.favorite : undefined,
      collectionId: 'collectionId' in page ? collectionId : undefined
    }).filter(([, v]) => v !== undefined))
    const link = (v: unknown) => (typeof v === 'string' && /^https?:/.test(v) && webUrl(v)) || ''
    const time = Number(page.savedAt)
    const { id, existed } = db.add({
      url, ...chosen, description: text(page.description), cover: link(page.cover), icon: link(page.icon),
      createdAt: time > 0 && time < Date.now() ? time : undefined
    })
    if (existed) db.change([id], chosen)
    onSaved(id, existed)
    return { id, existed }
  }

  return createServer(async (req, res) => {
    const answer = (status: number, body: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    try {
      const { origin } = req.headers
      if (req.method !== 'POST' || !origin || !EXTENSION.test(origin)) return answer(403, { error: 'Only for the browser extension' })
      const run = req.url === '/lookup' ? lookup : req.url === '/save' ? save : null
      if (!run) return answer(404, { error: 'Not found' })
      const body = await readJson(req)
      if (!(await allow(origin))) return answer(403, { error: 'Not allowed in the Bookmarks app' })
      answer(200, run(body))
    } catch (e) {
      answer(400, { error: (e as Error).message })
    }
  })
}
