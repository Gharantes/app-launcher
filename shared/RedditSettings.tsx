import './RedditSettings.css'

// The session cookie Obsidian Clone needs to download images, since Reddit blocks logged-out downloads.
export function RedditSettings({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="reddit-settings">
      <p>Obsidian Clone needs this to download images from Reddit posts, as Reddit blocks downloads without a login. Log in at www.reddit.com in your browser (with NSFW content turned on in your Reddit preferences if you need it), open the developer tools (F12) → Application/Storage → Cookies → https://www.reddit.com, and copy the value of reddit_session.</p>
      <label>
        <span>Session</span>
        <input type="password" value={value} placeholder="Paste your reddit_session cookie" autoComplete="off" spellCheck={false} onChange={(ev) => onChange(ev.target.value)} />
      </label>
      <p>If that alone doesn't work, paste the whole Cookie header of a request to www.reddit.com (developer tools → Network) instead. It works like your password for Reddit: it's stored only on this device and sent only to Reddit. Logging out of Reddit in the browser ends the session.</p>
    </div>
  )
}
