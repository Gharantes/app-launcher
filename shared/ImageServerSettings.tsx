import './settings.css'

type Config = { baseUrl: string; apiKey: string; model: string }

// The OpenAI-compatible server Obsidian Clone generates images with.
export function ImageServerSettings({ value, onChange }: { value: Config; onChange: (change: Partial<Config>) => void }) {
  return (
    <div className="shared-settings">
      <p>Obsidian Clone can generate images with your own server, like stable-diffusion.cpp. To use it, choose “OpenAI-compatible” when you generate an image.</p>
      <label>
        <span>Address</span>
        <input value={value.baseUrl} placeholder="http://127.0.0.1:8080/v1" autoComplete="off" spellCheck={false} onChange={(ev) => onChange({ baseUrl: ev.target.value })} />
      </label>
      <label>
        <span>API key</span>
        <input type="password" value={value.apiKey} placeholder="Leave empty for local servers" autoComplete="off" spellCheck={false} onChange={(ev) => onChange({ apiKey: ev.target.value })} />
      </label>
      <label>
        <span>Model</span>
        <input value={value.model} placeholder="Server's default" autoComplete="off" spellCheck={false} onChange={(ev) => onChange({ model: ev.target.value })} />
      </label>
      <p>{'It calls POST <address>/images/generations. For stable-diffusion.cpp, run `sd-server --listen-port 8080`.'}</p>
    </div>
  )
}
