import type { ReactNode } from 'react'
import { ModelSelect } from './ModelSelect.tsx'
import type { Provider } from './providers.ts'
import './settings.css'

type Config = { baseUrl: string; apiKey: string; model: string }

// How to reach one of PROVIDERS, and its model. `children` go below, like a button to test it.
export function ProviderSettings({ provider: p, value, onChange, children }: { provider: Provider; value: Config; onChange: (change: Partial<Config>) => void; children?: ReactNode }) {
  return (
    <div className="shared-settings">
      <p>Obsidian Clone can write with this. Choose the provider to use in its AI sidebar.</p>
      {p.local && (
        <label>
          <span>Address</span>
          <input value={value.baseUrl} placeholder={p.baseUrl} autoComplete="off" spellCheck={false} onChange={(ev) => onChange({ baseUrl: ev.target.value })} />
        </label>
      )}
      <label>
        <span>API key</span>
        <input type="password" value={value.apiKey} placeholder={p.local ? 'Leave empty for local servers' : 'Paste your API key'} autoComplete="off" spellCheck={false} onChange={(ev) => onChange({ apiKey: ev.target.value })} />
      </label>
      {p.link && <p>Get a key at <a href={p.link} target="_blank">{p.link.replace('https://', '')}</a></p>}
      <label>
        <span>Model</span>
        {p.models ? (
          <ModelSelect models={p.models} value={value.model} onChange={(model) => onChange({ model })} />
        ) : (
          <input value={value.model} placeholder="The first one the server has" autoComplete="off" spellCheck={false} onChange={(ev) => onChange({ model: ev.target.value })} />
        )}
      </label>
      {children}
    </div>
  )
}
