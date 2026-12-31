import './settings.css'

// The session cookie Obsidian Clone needs to download R-18 works.
export function PixivSettings({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="shared-settings">
      <p>Obsidian Clone needs this to download R-18 works from pixiv. Public works download without it. Log in at www.pixiv.net in your browser (with R-18 viewing turned on in your pixiv settings), open the developer tools (F12) → Application/Storage → Cookies → https://www.pixiv.net, and copy the value of PHPSESSID.</p>
      <label>
        <span>Session</span>
        <input type="password" value={value} placeholder="Paste your PHPSESSID cookie" autoComplete="off" spellCheck={false} onChange={(ev) => onChange(ev.target.value)} />
      </label>
      <p>It works like your password for pixiv: it's stored only on this device and sent only to pixiv. Logging out of pixiv in the browser ends the session, and you'll need to paste a new one.</p>
    </div>
  )
}
