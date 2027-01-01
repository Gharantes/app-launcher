import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
// @ts-expect-error: it has no types
import worker from '../../../sync-server/worker.js'
import { browserServer } from '../src/main/browsers.ts'
import { openDb, type Db } from '../src/main/db.ts'
import { filled, lookUp, pageChecker } from '../src/main/pages.ts'
import { remote } from '../src/main/remote.ts'
import { openShared, type Connection } from '../src/main/shared.ts'
import { exchange, syncer } from '../src/main/sync.ts'

const KEY = 'the-key'

async function listen(t: TestContext, server: Server) {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => (server.closeAllConnections(), server.close()))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

/** The real sync service over a bucket in memory. `before` runs as each request arrives. */
async function service(t: TestContext) {
  const objects = new Map<string, { etag: string; bytes: Uint8Array }>()
  const wrap = (key: string) => {
    const o = objects.get(key)
    return o ? { key, etag: o.etag, httpEtag: `"${o.etag}"`, body: o.bytes, json: async () => JSON.parse(Buffer.from(o.bytes).toString()) } : null
  }
  let writes = 0
  const BUCKET = {
    head: async (key: string) => wrap(key),
    get: async (key: string) => wrap(key),
    list: async ({ prefix }: { prefix: string }) => ({ objects: [...objects.keys()].filter((k) => k.startsWith(prefix)).map(wrap), truncated: false }),
    delete: async (keys: string | string[]) => [keys].flat().forEach((k) => objects.delete(k)),
    async put(key: string, body: any, { onlyIf }: any = {}) {
      const bytes = new Uint8Array(await new Response(body).arrayBuffer())
      const old = objects.get(key)
      if (onlyIf?.etagMatches && old?.etag !== onlyIf.etagMatches) return null
      if (onlyIf?.etagDoesNotMatch && old) return null
      objects.set(key, { etag: `v${++writes}`, bytes })
      return wrap(key)
    }
  }
  const sha = createHash('sha256').update(KEY).digest('hex')
  await BUCKET.put(`devices/${sha}`, JSON.stringify({ id: 'first', name: 'First' }))
  const requests: string[] = []
  const hooks: { before?: (request: string) => void | Promise<void> } = {}
  const server = createServer(async (req, res) => {
    requests.push(`${req.method} ${req.url}`)
    await hooks.before?.(requests.at(-1)!)
    const body = ['GET', 'HEAD'].includes(req.method!) ? undefined : Buffer.concat(await req.toArray())
    const answer: Response = await worker.fetch(new Request(`http://x${req.url}`, { method: req.method, headers: req.headers as Record<string, string>, body }), { BUCKET })
    res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()))
  })
  const to: Connection = { address: await listen(t, server), key: KEY, device: 'Test' }
  return { to, requests, hooks, objects }
}

const titles = (db: Db) => Object.values(db.library().bookmarks).map((b) => b.title).sort()

function computer(t: TestContext) {
  const db = openDb(':memory:')
  t.after(() => db.close())
  return db
}

test('two computers end up with the same library', async (t) => {
  const { to, requests } = await service(t)
  const [a, b] = [computer(t), computer(t)]
  const news = a.addCollection({ name: 'News', parentId: null })
  const { id } = a.add({ url: 'x.com', title: 'X', collectionId: news })
  b.add({ url: 'y.com', title: 'Y' })
  await exchange(a, to)
  await exchange(b, to)
  await exchange(a, to)
  assert.deepEqual(a.library(), b.library())
  assert.deepEqual(titles(a), ['X', 'Y'])

  // Nothing new: only asks for the version.
  requests.length = 0
  await exchange(a, to)
  assert.deepEqual(requests, ['GET /v1/bookmarks/docs'])

  // Changed on both while apart.
  a.tag([id], ['a'])
  a.remove([b.find('y.com')!.id])
  b.change([id], { favorite: true })
  b.removeCollection(news)
  for (const db of [a, b, a]) await exchange(db, to)
  assert.deepEqual(a.library(), b.library())
  assert.deepEqual(titles(a), ['X'])
  const x = a.library().bookmarks[id]
  assert.deepEqual([x.tags, x.favorite, x.collectionId], [['a'], true, null])
  assert.deepEqual(a.library().collections, {})
})

test('nothing is lost when another computer writes first, or something changes while sending', async (t) => {
  const { to, hooks } = await service(t)
  const [a, b] = [computer(t), computer(t)]
  a.add({ url: 'a.com', title: 'A' })
  b.add({ url: 'b.com', title: 'B' })
  let puts = 0
  hooks.before = async (request) => {
    if (!request.startsWith('PUT') || ++puts > 1) return
    await exchange(b, to)
    a.add({ url: 'late.com', title: 'Late' })
  }
  await exchange(a, to)
  assert.deepEqual(titles(a), ['A', 'B', 'Late'])
  await exchange(a, to)
  await exchange(b, to)
  assert.deepEqual(titles(b), ['A', 'B', 'Late'])
})

test('an emptied service, another one or an unreadable library deletes nothing', async (t) => {
  const first = await service(t)
  const a = computer(t)
  a.add({ url: 'a.com', title: 'A' })
  await exchange(a, first.to)
  first.objects.delete('apps/bookmarks/docs/library')
  await exchange(a, first.to)
  assert.deepEqual(titles(a), ['A'])
  assert.ok(first.objects.has('apps/bookmarks/docs/library'))

  const second = await service(t)
  const other = computer(t)
  other.add({ url: 'o.com', title: 'O' })
  await exchange(other, second.to)
  await exchange(a, second.to)
  assert.deepEqual(titles(a), ['A', 'O'])

  for (const bytes of ['{}', 'nonsense']) {
    second.objects.set('apps/bookmarks/docs/library', { etag: bytes.length + 'x', bytes: Buffer.from(bytes) })
    await assert.rejects(exchange(a, second.to), /can't be read/)
  }
  assert.deepEqual(titles(a), ['A', 'O'])
})

test('connecting shares the connection with the other apps', async (t) => {
  const { to } = await service(t)
  const dir = mkdtempSync(join(tmpdir(), 'bookmarks-'))
  const [own, shared] = [join(dir, 'sync.json'), join(dir, 'shared.json')]
  writeFileSync(shared, JSON.stringify({ claude: { key: 'k' } }))
  const db = computer(t)
  db.add({ url: 'a.com' })
  const sync = syncer({ db, own, shared, onStatus() {} })
  await sync.now()
  assert.equal(sync.status().connected, false)
  await assert.rejects(sync.connect({ ...to, key: 'wrong' }), /refused/)
  await assert.rejects(sync.connect({ ...to, address: 'http://evil.com' }), /https/)
  assert.equal(existsSync(own), false)
  await sync.connect({ ...to, address: `${to.address}/` })
  await sync.now()
  assert.deepEqual([sync.status().connected, sync.status().error], [true, null])
  assert.deepEqual(JSON.parse(readFileSync(shared, 'utf8')), { claude: { key: 'k' }, sync: to })
  assert.ok((await remote(to).get())!.library.bookmarks)

  const { key } = await sync.addDevice()
  assert.equal((await remote({ ...to, key }).devices()).length, 2)
  const added = (await sync.devices()).find((d) => !d.current)!
  await sync.removeDevice(added.id)
  await assert.rejects(remote({ ...to, key }).devices(), /refused/)
  rmSync(dir, { recursive: true })
})

test('the launcher is told where the app is, and other settings are kept', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bookmarks-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const file = join(dir, 'shared.json')
  const installed = { version: '1.2.3', path: '/app' }
  const own = { address: 'https://a', key: 'k', device: 'd' }

  openShared(file, own, installed)
  assert.equal(existsSync(file), false)
  writeFileSync(file, '{broken')
  openShared(file, own, installed)
  assert.equal(readFileSync(file, 'utf8'), '{broken')

  const other = { claude: { key: 'k' }, apps: { 'habit-rpg': { comfyUrl: 'c' } } }
  writeFileSync(file, JSON.stringify(other))
  openShared(file, own, installed)
  const expected = { ...other, sync: own, apps: { ...other.apps, bookmarks: { installed } } }
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), expected)
  openShared(file, { ...own, key: 'other' })
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), expected)
})

test('the library survives a restart', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bookmarks-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const first = openDb(join(dir, 'b.db'))
  const kept = first.add({ url: 'a.com', tags: ['x'] }).id
  first.remove([first.add({ url: 'b.com' }).id])
  first.addCollection({ name: 'C', parentId: null })
  first.write(first.library(), { address: 'https://s', version: 'v', library: first.library() })
  first.close()
  const again = openDb(join(dir, 'b.db'))
  assert.deepEqual(again.library(), first.library())
  assert.equal(again.base().version, 'v')
  assert.deepEqual(Object.keys(again.library().bookmarks), [kept])
  again.close()
})

test('saving a page again keeps the one there is, and takes it out of the trash', (t) => {
  const db = computer(t)
  const { id } = db.add({ url: 'https://www.a.com/x/', title: 'Mine' })
  assert.deepEqual(db.add({ url: 'http://a.com/x#top', title: 'Other' }), { id, existed: true })
  db.change([id], { trashedAt: 1 })
  assert.deepEqual(db.add({ url: 'a.com/x' }), { id, existed: false })
  assert.equal(db.library().bookmarks[id].trashedAt, null)
  assert.equal(db.library().bookmarks[id].title, 'Mine')
  assert.throws(() => db.add({ url: 'javascript:alert(1)' }), /web address/)
})

test('importing makes the folders once and skips what is already here', (t) => {
  const db = computer(t)
  db.add({ url: 'a.com', title: 'Mine' })
  const file = [
    { url: 'https://a.com/', title: 'A', folders: ['One'] },
    { url: 'https://b.com/', title: 'B', folders: ['One', 'Two'] },
    { url: 'https://b.com/', title: 'B again', folders: [] },
    { url: 'https://c.com/', title: 'C', folders: ['Two'] }
  ]
  assert.deepEqual(db.import(file), { added: 2, existed: 2 })
  assert.deepEqual(db.import([...file, { url: 'https://d.com/', title: 'D', folders: ['One', 'Two'] }]), { added: 1, existed: 4 })
  assert.deepEqual(titles(db), ['B', 'C', 'D', 'Mine'])
  assert.equal(Object.keys(db.library().collections).length, 3)
  assert.equal(db.find('b.com')!.collectionId, db.find('d.com')!.collectionId)
})

test('renaming a tag to one a bookmark has joins them', (t) => {
  const db = computer(t)
  const { id } = db.add({ url: 'a.com', tags: ['x', 'y', 'z'] })
  db.renameTag('x', 'z')
  assert.deepEqual(db.library().bookmarks[id].tags, ['z', 'y'])
  db.renameTag('y', null)
  assert.deepEqual(db.library().bookmarks[id].tags, ['z'])
})

test('pages fill in what is missing, and only pages that are gone count as broken', async (t) => {
  const address = await listen(t, createServer((req, res) => {
    if (req.url === '/latin') return res.setHeader('content-type', 'text/html; charset=iso-8859-1').end(Buffer.from('<title>Ação</title>', 'latin1'))
    if (req.url === '/pic') return res.setHeader('content-type', 'image/png').end('x')
    res.writeHead(Number(req.url!.slice(1)), { 'content-type': 'text/html' }).end('<title>Error</title>')
  }))
  const look = (path: string) => lookUp(address + path, fetch)
  assert.equal((await look('/latin')).details?.title, 'Ação')
  assert.deepEqual(await look('/pic'), { broken: false, details: { cover: `${address}/pic` } })
  assert.deepEqual(await look('/404'), { broken: true })
  assert.deepEqual(await look('/403'), { broken: null })
  assert.deepEqual(await look('/500'), { broken: null })
  assert.deepEqual(await lookUp('http://127.0.0.1:1/', fetch), { broken: null })

  const db = computer(t)
  const mine = db.add({ url: `${address}/latin`, title: 'My title' }).id
  const gone = db.add({ url: `${address}/404` }).id
  const left: number[] = []
  const done = Promise.withResolvers<void>()
  const pages = pageChecker({ db, fetch, isOnline: () => true, onProgress: (n) => (left.push(n), n === 0 && done.resolve()) })
  pages.check([mine, gone, 'deleted'])
  await done.promise
  assert.equal(db.library().bookmarks[mine].title, 'My title')
  assert.equal(db.library().bookmarks[mine].icon, `${address}/favicon.ico`)
  assert.equal(db.library().bookmarks[gone].broken, true)
  assert.equal(filled(db.library().bookmarks[gone], { broken: null }).broken, true)
})

test('the browser extension can look up and save, and nobody else', async (t) => {
  const db = computer(t)
  const folder = db.addCollection({ name: 'F', parentId: null })
  const saved: unknown[] = []
  const address = await listen(t, browserServer({ db, allow: async (origin) => origin.endsWith('good'), onSaved: (...args) => saved.push(args) }))
  const call = async (path: string, body: object, origin?: string, method = 'POST') => {
    const res = await fetch(address + path, { method, headers: origin ? { origin } : {}, body: method === 'POST' ? JSON.stringify(body) : undefined })
    return { status: res.status, body: (await res.json()) as any }
  }
  const good = 'chrome-extension://good'
  const page = { url: 'https://a.com', title: 'A', tags: 'x, y', collectionId: folder, cover: 'javascript:1', note: 'n', savedAt: 5 }
  for (const origin of [undefined, 'https://evil.com', 'chrome-extension://bad', 'https://x/chrome-extension://good'])
    assert.equal((await call('/save', page, origin)).status, 403, origin)
  assert.equal((await call('/lookup', {}, good, 'GET')).status, 403)
  assert.deepEqual(titles(db), [])

  const { body } = await call('/save', page, good)
  const b = db.library().bookmarks[body.id]
  assert.deepEqual([b.title, b.tags, b.collectionId, b.cover, b.note, b.createdAt], ['A', ['x', 'y'], folder, '', 'n', 5])
  assert.deepEqual(saved, [[body.id, false]])
  // A link's menu sends only its address, which must not undo what was chosen before.
  assert.deepEqual((await call('/save', { url: 'https://a.com' }, good)).body, { id: body.id, existed: true })
  assert.deepEqual(db.library().bookmarks[body.id].tags, ['x', 'y'])
  assert.equal(db.library().bookmarks[body.id].collectionId, folder)
  await call('/save', { url: 'https://a.com', collectionId: null, tags: '' }, good)
  assert.deepEqual([db.library().bookmarks[body.id].tags, db.library().bookmarks[body.id].collectionId], [[], null])

  const found = await call('/lookup', { url: 'http://www.a.com/' }, 'moz-extension://also-good')
  assert.deepEqual(found.body.collections, [{ id: folder, path: 'F' }])
  assert.equal(found.body.saved.id, body.id)
  assert.equal((await call('/save', { url: 'file:///etc' }, good)).status, 400)
})
