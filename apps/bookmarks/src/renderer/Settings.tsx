import { useEffect, useState } from 'react'
import type { SyncStatus } from '../core/types.ts'
import type { Commands } from '../main/index.ts'
import { reason, useStore } from './store.ts'
import { Dialog } from './ui.tsx'

/** Saves the page in the browser it's clicked in, and opens the app if it's closed. */
const BOOKMARKLET = "javascript:void(location.href='bookmarks-app://save?url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(document.title))"

const PAGES = { sync: 'Sync', browsers: 'Browsers', files: 'Import and export', about: 'About' }

export function Settings({ status, close }: { status: SyncStatus; close: () => void }) {
  const [page, setPage] = useState<keyof typeof PAGES>('sync')
  return (
    <Dialog title="Settings" close={close} className="settings">
      <div className="columns">
        <nav>{Object.entries(PAGES).map(([id, label]) => <button key={id} className="row" aria-current={page === id} onClick={() => setPage(id as keyof typeof PAGES)}><span>{label}</span></button>)}</nav>
        <div className="page">
          {page === 'sync' && <Sync status={status} />}
          {page === 'browsers' && <Browsers />}
          {page === 'files' && <Files />}
          {page === 'about' && <About />}
        </div>
      </div>
    </Dialog>
  )
}

/** Runs one action at a time, keeping what it said. */
function useAction() {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; failed: boolean }>()
  const act = async (work: () => Promise<string | null | void>) => {
    setBusy(true)
    setMessage(undefined)
    try {
      const text = await work()
      if (text) setMessage({ text, failed: false })
    } catch (e) {
      setMessage({ text: reason(e), failed: true })
    }
    setBusy(false)
  }
  return { busy, act, message: message && <p role={message.failed ? 'alert' : 'status'} className={message.failed ? 'error' : 'note'}>{message.text}</p> }
}

const call = window.api.call

function Sync({ status }: { status: SyncStatus }) {
  const [form, setForm] = useState({ address: '', key: '', device: '' })
  const [devices, setDevices] = useState<Awaited<ReturnType<Commands['devices']>>>([])
  const [added, setAdded] = useState<{ address: string; key: string }>()
  const { busy, act, message } = useAction()
  const loadDevices = async () => setDevices(await call('devices'))

  useEffect(() => void call('connection').then((c) => setForm({ ...c, key: '' })), [])
  useEffect(() => void (status.connected && act(loadDevices)), [status.connected])

  const field = (key: keyof typeof form, label: string, placeholder: string) => (
    <label className="field"><span>{label}</span>
      <input type={key === 'key' ? 'password' : 'text'} value={form[key]} placeholder={placeholder} maxLength={key === 'device' ? 40 : undefined} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  )
  const problem = status.error && !status.running && <p role="alert" className="error">{status.error}</p>

  // The form comes back when the service no longer takes the key.
  if (!status.connected || status.error?.includes('access key')) return (
    <form onSubmit={(e) => (e.preventDefault(), act(() => call('connect', form)))}>
      <p>Keeps your bookmarks the same on all your computers, through the same Cloudflare service as Obsidian Clone and Habit RPG. With App Launcher, connecting one of them connects them all.</p>
      <p>No service yet? The README in the repository's <code>sync-server</code> folder explains how to create one for free.</p>
      {field('address', 'Address', 'https://personal-sync.….workers.dev')}
      {field('key', 'Access key', '')}
      {field('device', "This computer's name", 'Desktop')}
      <button className="primary" disabled={busy}>Connect</button>
      {message ?? problem}
    </form>
  )
  return (
    <>
      <div className="line"><span role="status">{describe(status)}</span><button disabled={status.running} onClick={() => call('syncNow')}>Sync now</button></div>
      {problem}
      <h3>Computers</h3>
      <ul className="lines">
        {devices.map((d) => (
          <li key={d.id} className="line"><span>{d.name}{d.current && ' (this one)'}</span>
            {!d.current && <button disabled={busy} onClick={() => confirm(`Remove "${d.name}"?\n\nIt stops syncing in all your apps. What is on it stays there.`) && act(() => call('removeDevice', d.id).then(loadDevices))}>Remove</button>}
          </li>
        ))}
      </ul>
      <button disabled={busy} onClick={() => act(async () => (setAdded(await call('addDevice')), loadDevices()))}>Add a computer</button>
      {added && (
        <>
          <p>On the other computer, paste these in Settings, Sync. The key is shown only once.</p>
          {(['address', 'key'] as const).map((k) => <label key={k} className="field"><span>{k === 'key' ? 'Access key' : 'Address'}</span><input readOnly value={added[k]} onFocus={(e) => e.target.select()} /></label>)}
        </>
      )}
      {message}
    </>
  )
}

export function describe(s: SyncStatus) {
  if (!s.connected) return 'Sync is off'
  if (s.running) return 'Syncing…'
  if (s.error) return 'Not synced'
  return s.last ? `Synced at ${new Date(s.last).toLocaleTimeString(undefined, { timeStyle: 'short' })}` : 'Not synced yet'
}

function Browsers() {
  const [extension, setExtension] = useState({ path: '', error: '' })
  const { act, message } = useAction()
  useEffect(() => void call('extension').then(setExtension), [])
  return (
    <>
      {extension.error && <p role="alert" className="error">{extension.error}</p>}
      <h3>Button for any browser</h3>
      <p>Saves the page you're on and opens this app. It works in Firefox, Chrome, Edge and others.</p>
      <ol>
        <li>Copy the button's address.</li>
        <li>In the browser, show the bookmarks bar, right-click it and add a bookmark.</li>
        <li>Name it "Save" and paste what you copied as its address.</li>
      </ol>
      <button onClick={() => act(() => call('copy', BOOKMARKLET).then(() => 'Copied. Paste it as the address of a new bookmark in your browser.'))}>Copy button address</button>
      {message}
      <h3>Extension</h3>
      <p>Also lets you choose the collection and tags as you save, and keeps what you save while this app is closed.</p>
      <p><b>Chrome, Edge and Brave</b></p>
      <ol>
        <li>Open <code>chrome://extensions</code> (<code>edge://extensions</code> in Edge) and turn on Developer mode.</li>
        <li>Press Load unpacked and choose this folder:<br /><code>{extension.path}</code></li>
        <li>Click the extension on any page, then press Allow here.</li>
      </ol>
      <p><b>Firefox Developer Edition</b></p>
      <ol>
        <li>Open <code>about:config</code> and set <code>xpinstall.signatures.required</code> to false.</li>
        <li>Open <code>about:addons</code>, press the gear, then Install Add-on From File, and choose <code>bookmarks-extension.xpi</code>, beside the folder above.</li>
        <li>Click the extension on any page, then press Allow here.</li>
      </ol>
      <p className="hint">The regular Firefox only keeps extensions signed by Mozilla. This app's README explains how to sign it with your account.</p>
      <button onClick={() => call('showExtension')}>Show the files</button>
    </>
  )
}

function Files() {
  const { library } = useStore()
  const { busy, act, message } = useAction()
  const all = Object.values(library.bookmarks).filter((b) => b.trashedAt === null).map((b) => b.id)
  return (
    <>
      <h3>Import</h3>
      <p>Takes the .html file that Firefox, Chrome, Edge or Raindrop exports. Folders become collections, and pages you already have are skipped.</p>
      <button disabled={busy} onClick={() => act(() => call('import'))}>Choose a file…</button>
      <h3>Export</h3>
      <p>Writes every bookmark to a file that any browser can import. It's also a good backup.</p>
      <button disabled={busy} onClick={() => act(() => call('export'))}>Save a file…</button>
      <h3>Check every link</h3>
      <p>Visits all {all.length} pages to find the ones that are gone, and gets the pictures and descriptions that are missing. Useful after importing.</p>
      <button disabled={busy || !all.length} onClick={() => act(() => call('check', all).then(() => 'Checking. You can close this window and keep using the app.'))}>Check links</button>
      {message}
    </>
  )
}

function About() {
  const [version, setVersion] = useState('')
  const [percent, setPercent] = useState<number>()
  const { busy, act, message } = useAction()
  useEffect(() => void call('version').then(setVersion), [])
  useEffect(() => window.api.on('update-progress', setPercent), [])
  return (
    <>
      <p>Bookmarks {version}</p>
      <button disabled={busy} onClick={() => act(() => call('update'))}>{busy ? (percent === undefined ? 'Checking…' : `Downloading ${percent}%`) : 'Check for updates'}</button>
      {message}
      <h3>Keyboard</h3>
      <dl>
        {Object.entries({ 'Ctrl+N': 'Add a page', 'Ctrl+V': 'Add the addresses you copied', 'Ctrl+F': 'Search', 'Ctrl+A': 'Select all', 'Arrow keys': 'Move through the list', Enter: 'Open the selected pages', Delete: 'Move to trash', Esc: 'Clear the search or selection' })
          .map(([key, what]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{what}</dd></div>)}
      </dl>
      <h3>Search</h3>
      <p>Type <code>#design</code> to look only at tags, or <code>site:github.com</code> only at a site.</p>
    </>
  )
}
