import { useEffect, useState } from 'react'
import type { Settings, SyncStatus } from './api.ts'
import { Field } from './Field.tsx'
import { statusText } from './sync.ts'
import { ago } from './ui.ts'

const { api } = window
const { sync } = api

// Sync in the Settings dialog. Connecting takes effect at once, not with the dialog's Save.
export function SyncPage({ settings }: { settings: Settings['sync'] }) {
  const [status, setStatus] = useState<SyncStatus>()
  useEffect(() => {
    const stop = sync.onStatus(setStatus)
    sync.status().then(setStatus)
    return stop
  }, [])
  // The form comes back when the service no longer takes the key.
  const refused = !!status?.error?.includes('access key')
  return (
    <div className="sync-page">
      {refused && <p className="error">{status!.error}</p>}
      {status && (!status.connected || refused ? <Connect settings={settings} /> : <Connected status={status} />)}
    </div>
  )
}

function Connect({ settings }: { settings: Settings['sync'] }) {
  const [address, setAddress] = useState(settings.address)
  const [key, setKey] = useState('')
  const [device, setDevice] = useState(settings.device)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function connect() {
    setBusy(true)
    setError(null)
    setError(await sync.connect(address, key, device))
    setBusy(false)
  }
  return (
    <>
      <p className="hint">Keeps your snippets and the books you choose the same on all your computers, through a small service on your own Cloudflare account. To set it up, see sync-server/README.md in the app’s repository.</p>
      <Field label="Address"><input value={address} placeholder="https://personal-sync.….workers.dev" onChange={(ev) => setAddress(ev.target.value)} /></Field>
      <Field label="Access key"><input type="password" value={key} placeholder="Paste the access key" onChange={(ev) => setKey(ev.target.value)} /></Field>
      <Field label="This device"><input value={device} maxLength={40} onChange={(ev) => setDevice(ev.target.value)} /></Field>
      <div className="row-input">
        <button className="primary" disabled={busy} onClick={connect}>Connect</button>
        <p className="error">{error}</p>
      </div>
    </>
  )
}

function Connected({ status }: { status: SyncStatus }) {
  const [devices, setDevices] = useState<Awaited<ReturnType<typeof sync.devices>>>([])
  const [added, setAdded] = useState<{ address: string; key: string }>()
  const [adding, setAdding] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)

  async function loadDevices() {
    try {
      setDevices(await sync.devices())
    } catch (e) {
      setDevices([])
      setFailed(String(e))
    }
  }
  useEffect(() => void loadDevices(), [])

  async function remove(id: string, name: string) {
    if (!confirm(`Remove "${name}"? It stops syncing. Books already on it stay there.`)) return
    setFailed(await sync.removeDevice(id))
    await loadDevices()
  }
  async function add() {
    setAdding(true)
    setFailed(null)
    try {
      setAdded(await sync.addDevice())
      await loadDevices()
    } catch (e) {
      setFailed(String(e))
    }
    setAdding(false)
  }

  const text = statusText(status)
  return (
    <>
      <div className="row-input">
        <p className={status.error && !status.running ? 'error' : 'hint'}>{text === 'Synced' ? `Last synced ${ago(status.lastSynced!)}` : text}</p>
        <button disabled={status.running} onClick={() => sync.now()}>Sync now</button>
      </div>
      <p className="hint">Snippets always sync, but only books marked with ⟳ do. To mark one, {api.phone ? 'hold' : 'right-click'} it in the library and choose Sync this book.</p>
      <h3>Devices</h3>
      <div className="sync-devices">
        {devices.map((d) => (
          <div key={d.id} className="row-input">
            <span>{d.current ? `${d.name} (this one)` : d.name}</span>
            {!d.current && <button onClick={() => remove(d.id, d.name)}>Remove</button>}
          </div>
        ))}
      </div>
      <div><button disabled={adding} onClick={add}>Add a device</button></div>
      <div className="sync-added">
        {added && (
          <>
            <p className="hint">On the other device, open Settings → Sync and paste these. This key is shown only once.</p>
            <Field label="Address"><input value={added.address} readOnly onFocus={(ev) => ev.target.select()} /></Field>
            <Field label="Access key"><input value={added.key} readOnly onFocus={(ev) => ev.target.select()} /></Field>
          </>
        )}
      </div>
      <p className="error">{failed}</p>
    </>
  )
}
