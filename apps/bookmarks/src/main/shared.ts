// app-launcher's settings file, which exists once the launcher was opened. Its rules are in apps/launcher/README.md.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'

const APP = 'bookmarks'
const isObject = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v)

/** The sync connection, which all the apps on this computer share. */
export type Connection = { address: string; key: string; device: string }

/** The file's content; null when it's missing or broken, which leaves it alone. */
export function readShared(file: string): Record<string, any> | null {
  try {
    const shared = JSON.parse(readFileSync(file, 'utf8'))
    return isObject(shared) ? shared : null
  } catch {
    return null
  }
}

export function replaceFile(file: string, data: string) {
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, data, { mode: 0o600 })
  renameSync(tmp, file)
}

/** Tells the launcher this app's version and where it is, and gives it this app's connection when it has none. */
export function openShared(file: string, own: Connection | null, installed?: { version: string; path: string }) {
  const shared = readShared(file)
  if (!shared) return
  const next = { ...shared }
  if (own && !shared.sync) next.sync = own
  if (installed) next.apps = { ...shared.apps, [APP]: { ...shared.apps?.[APP], installed } }
  try {
    if (!isDeepStrictEqual(next, shared)) replaceFile(file, JSON.stringify(next, null, 2))
  } catch (e) {
    console.error('Could not write the shared settings', e)
  }
}

export function shareConnection(file: string, sync: Connection) {
  const shared = readShared(file)
  if (shared) replaceFile(file, JSON.stringify({ ...shared, sync }, null, 2))
}
