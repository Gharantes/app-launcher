// The sync service (sync-server/worker.js, at the top of the repository) as this app talks to it: the whole
// library is one document, compressed.
import { gunzipSync, gzipSync } from 'node:zlib'
import type { Library } from '../core/types.ts'
import type { Connection } from './shared.ts'

const DOC = '/v1/bookmarks/docs/library'
const NOT_THE_SERVICE = "That address doesn't answer like the sync service. Check it in Settings → Sync."
export const KEY_REFUSED = "The sync service refused this device's access key. Paste a new one in Settings → Sync."

/** `current`: this computer. */
export type Device = { id: string; name: string; current: boolean }

type Options = { headers?: Record<string, string>; body?: BodyInit }

async function send(to: Connection, method: string, path: string, expected: number[], { headers, body }: Options = {}) {
  const url = URL.parse(to.address)
  const local = url?.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)
  if (!url || (url.protocol !== 'https:' && !local)) throw new Error('The address has to start with https://, like https://personal-sync.example.workers.dev')
  if (!/^[\x21-\x7e]+$/.test(to.key)) throw new Error("That isn't an access key. Paste the whole key, without spaces.")
  let res: Response, bytes: Buffer
  try {
    // A redirect could hand the key to another site.
    res = await fetch(new URL(path, url), { method, body, redirect: 'error', headers: { ...headers, authorization: `Bearer ${to.key}` }, signal: AbortSignal.timeout(60_000) })
    bytes = Buffer.from(await res.arrayBuffer())
  } catch {
    throw new Error("Couldn't reach the sync service. Your changes are safe here and will sync later.")
  }
  if (res.status === 401) throw new Error(KEY_REFUSED)
  if (res.status >= 500) throw new Error(`The sync service had a problem (${res.status}). It will be tried again later.`)
  if (!expected.includes(res.status)) throw new Error(NOT_THE_SERVICE)
  return { status: res.status, version: res.headers.get('etag')?.replace(/^W\//, '').replaceAll('"', ''), bytes }
}

/** An answer's JSON, which must pass `valid`. */
function parse<T>({ bytes }: { bytes: Buffer }, valid: (v: any) => boolean): T {
  let v
  try {
    v = JSON.parse(bytes.toString())
  } catch {}
  if (!valid(v)) throw new Error(NOT_THE_SERVICE)
  return v
}

const isItems = (v: any, valid: (item: any) => boolean) => !!v && typeof v === 'object' && Object.entries<any>(v).every(([id, item]) => item?.id === id && Number.isFinite(item.updatedAt) && valid(item))
const areTexts = (...values: unknown[]) => values.every((v) => typeof v === 'string')
const isBookmark = (b: any) => areTexts(b.url, b.title, b.description, b.note, b.cover, b.icon) && Array.isArray(b.tags) && areTexts(...b.tags) && Number.isFinite(b.createdAt)

/** Refuses anything else, as what it leaves out would count as deleted. */
function readDoc(bytes: Buffer): Library {
  let doc
  try {
    doc = JSON.parse(gunzipSync(bytes).toString())
  } catch {}
  if (doc?.format > 1) throw new Error('Another computer has a newer version of Bookmarks. Update this one to keep syncing.')
  if (doc?.format !== 1 || !isItems(doc.bookmarks, isBookmark) || !isItems(doc.collections, (c) => areTexts(c.name, c.color))) throw new Error("The bookmarks on the sync service can't be read.")
  return { bookmarks: doc.bookmarks, collections: doc.collections }
}

export const remote = (to: Connection) => ({
  nameDevice: () => send(to, 'PUT', '/v1/devices/me', [204], { body: JSON.stringify({ name: to.device }) }),
  devices: async () => parse<{ devices: Device[] }>(await send(to, 'GET', '/v1/devices', [200]), (v) => Array.isArray(v?.devices)).devices,
  /** Lets another computer in; its key can't be read again. */
  addDevice: async () => parse<{ key: string }>(await send(to, 'POST', '/v1/devices', [201]), (v) => typeof v?.key === 'string').key,
  removeDevice: (id: string) => send(to, 'DELETE', `/v1/devices/${encodeURIComponent(id)}`, [204, 404]),

  /** The library's version, or undefined when there's none yet. */
  async version(): Promise<string | undefined> {
    const { docs } = parse<{ docs: Record<string, string> }>(await send(to, 'GET', '/v1/bookmarks/docs', [200]), (v) => !!v?.docs && typeof v.docs === 'object')
    return docs.library
  },
  async get(): Promise<{ version: string; library: Library } | null> {
    const { status, version, bytes } = await send(to, 'GET', DOC, [200, 404])
    if (status === 404) return null
    if (!version) throw new Error(NOT_THE_SERVICE)
    return { version, library: readDoc(bytes) }
  },
  /** Replaces version `base` (null: there must be none yet). Resolves to the new one, or null when another computer wrote first. */
  async put(library: Library, base: string | null): Promise<string | null> {
    const headers: Record<string, string> = base === null ? { 'if-none-match': '*' } : { 'if-match': `"${base}"` }
    const answer = await send(to, 'PUT', DOC, [200, 412], { headers, body: gzipSync(JSON.stringify({ format: 1, ...library })) })
    return answer.status === 412 ? null : parse<{ version: string }>(answer, (v) => typeof v?.version === 'string').version
  }
})
