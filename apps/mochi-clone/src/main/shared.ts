// app-launcher's settings file, which exists once the launcher was opened. Its rules are in apps/launcher/README.md.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'

const APP = 'mochi-clone'
const isObject = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v)

/** Tells the launcher this app's version and where it is. A missing or broken file is left alone. */
export function shareInstalled(file: string, installed: { version: string; path: string }) {
  try {
    const shared = JSON.parse(readFileSync(file, 'utf8'))
    if (!isObject(shared) || isDeepStrictEqual(shared.apps?.[APP]?.installed, installed)) return
    shared.apps = { ...shared.apps, [APP]: { ...shared.apps?.[APP], installed } }
    const tmp = `${file}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(shared, null, 2), { mode: 0o600 })
    renameSync(tmp, file)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.error('Could not write the shared settings', e)
  }
}
