// Keeps the library the same as on the sync service, and decides when to look.
import { hostname } from 'node:os'
import { isDeepStrictEqual } from 'node:util'
import { merge } from '../core/merge.ts'
import { EMPTY, type SyncStatus } from '../core/types.ts'
import type { Db } from './db.ts'
import { remote } from './remote.ts'
import { openShared, readShared, replaceFile, shareConnection, type Connection } from './shared.ts'

const SEND_AFTER = 2_000
const CHECK_EVERY = 5 * 60_000

/** One exchange with the service: brings both sides to the same library. */
export async function exchange(db: Pick<Db, 'library' | 'base' | 'write'>, to: Connection) {
  const service = remote(to)
  const current = await service.version()
  for (let tries = 0; tries < 5; tries++) {
    const last = db.base()
    // What was in common with another service says nothing about this one.
    const known = last.address === to.address
    if (tries === 0 && known && last.version === current && isDeepStrictEqual(db.library(), last.library)) return
    const got = await service.get()
    const mine = db.library()
    if (!got && isDeepStrictEqual(mine, EMPTY)) return
    // A service that lost the library gets this one; that isn't a deletion.
    const merged = merge(got && known ? last.library : EMPTY, mine, got?.library ?? EMPTY)
    const version = got && isDeepStrictEqual(merged, got.library) ? got.version : await service.put(merged, got?.version ?? null)
    if (!version) continue
    // With what was changed here while it was being sent.
    db.write(merge(mine, db.library(), merged), { address: to.address, version, library: merged })
    return
  }
  throw new Error('The other computers are syncing too. It will be tried again later.')
}

/** `own` keeps the connection when the launcher's file (`shared`) isn't there. */
export function syncer({ db, own, shared, onStatus }: { db: Db; own: string; shared: string; onStatus: (status: SyncStatus) => void }) {
  let status: SyncStatus = { connected: false, running: false, last: null, error: null }
  let current: Promise<void> | null = null
  let again = false
  let timer: NodeJS.Timeout | undefined
  /** The key and name the service was last told. */
  let named = ''

  const update = (changes: Partial<SyncStatus>) => onStatus((status = { ...status, ...changes }))

  function connection(): Connection {
    const all = readShared(shared)?.sync
    const { address, key, device } = (typeof all?.address === 'string' ? all : readShared(own)) ?? {}
    const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
    return { address: text(address).replace(/\/+$/, ''), key: text(key), device: text(device).slice(0, 40) || hostname().slice(0, 40) || 'Computer' }
  }

  async function pass() {
    const to = connection()
    if (!to.address || !to.key) return update({ connected: false, running: false, error: null })
    update({ connected: true, running: true })
    try {
      if (named !== to.key + to.device) await remote(to).nameDevice()
      named = to.key + to.device
      await exchange(db, to)
      update({ running: false, error: null, last: Date.now() })
    } catch (e) {
      update({ running: false, error: (e as Error).message })
    }
  }

  /** Syncs, or once more after the pass that's running. */
  function now(): Promise<void> {
    clearTimeout(timer)
    timer = undefined
    again = true
    return (current ??= (async () => {
      while (again) {
        again = false
        await pass()
      }
    })().finally(() => (current = null)))
  }

  const pending = () => status.connected && (!!timer || !!current)

  return {
    status: () => status,
    now,
    start() {
      openShared(shared, readShared(own) as Connection | null)
      now()
      setInterval(now, CHECK_EVERY)
    },
    /** Sends a change once no more come for a moment. */
    changed() {
      clearTimeout(timer)
      timer = setTimeout(now, SEND_AFTER)
    },
    /** Sends what's left as the app quits; null when there is nothing. */
    finish: () => (pending() ? now() : null),

    connection() {
      const { address, device } = connection()
      return { address, device }
    },
    /** Connects once the service accepts the key. */
    async connect({ address, key, device }: Connection) {
      const to = { address: address.trim().replace(/\/+$/, ''), key: key.trim(), device: device.trim() }
      if (!to.device || to.device.length > 40) throw new Error('Give this computer a name of 1 to 40 characters.')
      await remote(to).nameDevice()
      named = to.key + to.device
      replaceFile(own, JSON.stringify(to))
      shareConnection(shared, to)
      now()
    },
    devices: () => remote(connection()).devices(),
    async addDevice() {
      const to = connection()
      return { address: to.address, key: await remote(to).addDevice() }
    },
    removeDevice: async (id: string) => void (await remote(connection()).removeDevice(id))
  }
}
