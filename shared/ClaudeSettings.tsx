import type { ReactNode } from 'react'
import { ModelSelect } from './ModelSelect.tsx'
import { CLAUDE_MODELS } from './providers.ts'
import './settings.css'

type Config = { path: string; claudeModel: string }

// How to reach Claude Code, and the model Obsidian Clone uses with it. `found` says where it was
// detected, and `children` go below, like a button to test it.
export function ClaudeSettings({ value, onChange, found = 'Found automatically', children }: { value: Config; onChange: (change: Partial<Config>) => void; found?: string; children?: ReactNode }) {
  return (
    <div className="shared-settings">
      <p>Obsidian Clone can write with your Claude subscription, through Claude Code. Log in once by running `claude` in a terminal. Choose the provider to use in its AI sidebar.</p>
      <label>
        <span>Executable</span>
        <input value={value.path} placeholder={found} autoComplete="off" spellCheck={false} onChange={(ev) => onChange({ path: ev.target.value })} />
      </label>
      <label>
        <span>Model</span>
        <ModelSelect models={CLAUDE_MODELS} value={value.claudeModel} onChange={(claudeModel) => onChange({ claudeModel })} />
      </label>
      {children}
    </div>
  )
}
