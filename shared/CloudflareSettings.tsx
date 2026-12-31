import './settings.css'

type Config = { accountId: string; apiToken: string }

// The Cloudflare account Obsidian Clone generates images with.
export function CloudflareSettings({ value, onChange }: { value: Config; onChange: (change: Partial<Config>) => void }) {
  return (
    <div className="shared-settings">
      <p>Obsidian Clone can generate images with this: about 95 a day for free (FLUX.2 klein), with no watermark. Choose the provider to use when you generate an image.</p>
      <label>
        <span>Account ID</span>
        <input value={value.accountId} placeholder="32-character ID" autoComplete="off" spellCheck={false} onChange={(ev) => onChange({ accountId: ev.target.value })} />
      </label>
      <label>
        <span>API token</span>
        <input type="password" value={value.apiToken} placeholder="Paste your API token" autoComplete="off" spellCheck={false} onChange={(ev) => onChange({ apiToken: ev.target.value })} />
      </label>
      <p>Sign up at <a href="https://dash.cloudflare.com" target="_blank">dash.cloudflare.com</a>, then under AI → Workers AI copy the account ID and create a “Workers AI” API token.</p>
    </div>
  )
}
