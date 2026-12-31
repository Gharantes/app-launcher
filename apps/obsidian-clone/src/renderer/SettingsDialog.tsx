import { useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { PixivSettings } from '../../../../shared/PixivSettings.tsx'
import { ProviderSettings } from '../../../../shared/ProviderSettings.tsx'
import { PROVIDERS } from '../../../../shared/providers.ts'
import { RedditSettings } from '../../../../shared/RedditSettings.tsx'
import { SettingsSidebar } from '../../../../shared/SettingsSidebar.tsx'
import type { ApiConfig, Settings } from './api.ts'
import { Field } from './Field.tsx'
import { parseReply } from './prompt.ts'
import { apiOf } from './settings.ts'
import { SyncPage } from './SyncPage.tsx'
import { modal } from './ui.ts'

const { api } = window

type Result = { text: string; className?: string }

// Settings dialog: a page per provider with how to reach it (executable, API key, server URL), and the
// other settings. Which provider to use is picked in the AI sidebar, or when generating an image.
export async function openSettings(): Promise<void> {
  const saved = await api.settings.get()
  const dlg = modal('Settings', [], [], () => {
    root.unmount()
    window.dispatchEvent(new Event('settings-closed'))
  })
  dlg.box.classList.add('settings')
  const root = createRoot(dlg.box)
  root.render(<Dialog saved={saved} close={dlg.close} />)
}

// What to save of the edited settings: trimmed, and with the address a provider can't be without.
function toSave(s: Settings): Settings {
  const { openai, cloudflare } = s.image
  return {
    ...s,
    ai: {
      ...s.ai,
      claudePath: s.ai.claudePath.trim(),
      apis: { ...s.ai.apis, ...Object.fromEntries(PROVIDERS.map((a) => {
        const api = apiOf(s.ai, a)
        return [a.id, { ...api, baseUrl: (a.local && api.baseUrl.trim()) || a.baseUrl, apiKey: api.apiKey.trim(), model: api.model.trim() }]
      })) }
    },
    image: {
      ...s.image,
      openai: { baseUrl: openai.baseUrl.trim(), model: openai.model.trim(), apiKey: openai.apiKey.trim() },
      cloudflare: { accountId: cloudflare.accountId.trim(), apiToken: cloudflare.apiToken.trim() }
    },
    pixiv: { session: s.pixiv.session.trim() },
    reddit: { session: s.reddit.session.trim() }
  }
}

function Dialog({ saved, close }: { saved: Settings; close: () => void }) {
  const [s, setS] = useState(saved)
  const [shown, setShown] = useState(PROVIDERS.find((p) => p.id === saved.ai.provider)?.name ?? (api.phone ? PROVIDERS[0].name : 'Claude'))
  const save = () => api.settings.set(toSave(s))

  const setAi = (change: Partial<Settings['ai']>) => setS((s) => ({ ...s, ai: { ...s.ai, ...change } }))
  const setOpenai = (change: Partial<ApiConfig>) => setS((s) => ({ ...s, image: { ...s.image, openai: { ...s.image.openai, ...change } } }))
  const setCloudflare = (change: Partial<Settings['image']['cloudflare']>) => setS((s) => ({ ...s, image: { ...s.image, cloudflare: { ...s.image.cloudflare, ...change } } }))
  const { openai, cloudflare } = s.image

  const imageHint = <p className="hint">Choose which provider to use when you generate an image.</p>
  const groups: [string, [string, ReactNode][]][] = [
    ['AI Providers', [
      ...(api.phone ? [] : [['Claude', <>
        <p className="hint">Uses your Claude subscription: runs `claude -p` with no tools. Log in once by running `claude` in a terminal. Choose the provider and model to use in the AI sidebar.</p>
        <ClaudePath value={s.ai.claudePath} onChange={(claudePath) => setAi({ claudePath })} />
        <Tester provider="claude-code" save={save} />
      </>] as [string, ReactNode]]),
      ...PROVIDERS.map((p): [string, ReactNode] => {
        const config = apiOf(s.ai, p)
        return [p.name, (
          <ProviderSettings provider={p} value={config} onChange={(change) => setAi({ apis: { ...s.ai.apis, [p.id]: { ...config, ...change } } })}>
            <Tester provider={p.id} save={save} />
          </ProviderSettings>
        )]
      })
    ]],
    ['AI Image Generation', [
      ['Pollinations', <>
        {imageHint}
        <p className="hint">Free, with no key or setup. Images get a small watermark.</p>
      </>],
      ['Cloudflare', <>
        {imageHint}
        <Field label="Account ID"><input value={cloudflare.accountId} placeholder="32-character ID" onChange={(ev) => setCloudflare({ accountId: ev.target.value })} /></Field>
        <Field label="API token"><input type="password" value={cloudflare.apiToken} placeholder="Paste your API token" onChange={(ev) => setCloudflare({ apiToken: ev.target.value })} /></Field>
        <p className="hint">Free for about 95 images a day (FLUX.2 klein), no watermark. Sign up at dash.cloudflare.com, then under AI → Workers AI copy the account ID and create a "Workers AI" API token.</p>
      </>],
      ['Image server', <>
        {imageHint}
        <Field label="Base URL"><input value={openai.baseUrl} onChange={(ev) => setOpenai({ baseUrl: ev.target.value })} /></Field>
        <Field label="Model"><input value={openai.model} placeholder="Server's default" onChange={(ev) => setOpenai({ model: ev.target.value })} /></Field>
        <Field label="API key"><input type="password" value={openai.apiKey} placeholder="Leave empty for local servers" onChange={(ev) => setOpenai({ apiKey: ev.target.value })} /></Field>
        <p className="hint">{'Any OpenAI-compatible one. Calls POST <base URL>/images/generations, e.g. `sd-server --listen-port 8080` from stable-diffusion.cpp.'}</p>
      </>]
    ]],
    ['Accounts', [
      ['pixiv', <PixivSettings value={s.pixiv.session} onChange={(session) => setS({ ...s, pixiv: { session } })} />],
      ['Reddit', <RedditSettings value={s.reddit.session} onChange={(session) => setS({ ...s, reddit: { session } })} />]
    ]],
    ['App', [
      ['Sync', <SyncPage settings={saved.sync} />],
      ['About', <About />]
    ]]
  ]
  const names = groups.map(([group, pages]): [string, string[]] => [group, pages.map(([name]) => name)])

  // The hidden pages stay, with what was typed or opened in them.
  return (
    <>
      <div className="settings-layout">
        <nav aria-label="Settings sections">
          <h2>Settings</h2>
          {api.phone ? (
            // The sidebar would take the whole screen.
            <select aria-label="Page" value={shown} onChange={(ev) => setShown(ev.target.value)}>
              {names.map(([group, pages]) => <optgroup key={group} label={group}>{pages.map((name) => <option key={name}>{name}</option>)}</optgroup>)}
            </select>
          ) : <SettingsSidebar groups={names} current={shown} onSelect={setShown} />}
        </nav>
        {groups.flatMap(([, pages]) => pages).map(([name, body]) => (
          <div key={name} className="settings-page" hidden={name !== shown}>
            <h2>{name}</h2>
            {body}
          </div>
        ))}
      </div>
      <footer>
        <button onClick={close}>Cancel</button>
        <button className="primary" onClick={async () => (await save(), close())}>Save</button>
      </footer>
    </>
  )
}

function ClaudePath({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [placeholder, setPlaceholder] = useState('Detecting…')
  useEffect(() => {
    api.ai.detectClaude().then((p) => setPlaceholder(p ? `Auto-detect: ${p}` : 'Not found — install Claude Code or enter its path'))
  }, [])
  return <Field label="Executable"><input value={value} placeholder={placeholder} onChange={(ev) => onChange(ev.target.value)} /></Field>
}

// A Test button that saves, then sends a tiny prompt to `provider`.
function Tester({ provider, save }: { provider: string; save: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result>({ text: '' })
  async function test() {
    await save()
    setResult({ text: 'Testing…' })
    setBusy(true)
    const r = await api.ai.test(provider)
    setBusy(false)
    setResult('error' in r ? { text: r.error, className: 'error' } : { text: `✓ ${parseReply(r.text).reply}`, className: 'hint ok' })
  }
  return (
    <div className="row-input">
      <button disabled={busy} onClick={test}>Test</button>
      <p className={result.className ?? 'hint'}>{result.text}</p>
    </div>
  )
}

// The installed version and a button that looks for a newer release on GitHub (see RELEASE.md).
function About() {
  const [version, setVersion] = useState('')
  const [pending, setPending] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result>({ text: '' })
  useEffect(() => {
    api.app.version().then((v) => setVersion(`obsidian-clone ${v}`))
  }, [])

  async function update() {
    setBusy(true)
    try {
      if (pending) {
        setResult({ text: `Downloading ${pending}…` })
        await api.app.installUpdate()
        return // The app restarts.
      }
      setResult({ text: 'Checking…' })
      const found = await api.app.checkUpdate()
      setPending(found)
      setResult({ text: found ? `Version ${found} is available.` : 'You have the latest version.' })
    } catch (e) {
      setResult({ text: `Couldn't update: ${e}`, className: 'error' })
    }
    setBusy(false)
  }
  return (
    <>
      <p className="hint">{version}</p>
      {!api.phone && (
        <div className="row-input">
          <button disabled={busy} onClick={update}>{pending ? 'Update and restart' : 'Check for updates'}</button>
          <p className={result.className ?? 'hint'}>{result.text}</p>
        </div>
      )}
    </>
  )
}
