import './reddit-settings.css'

// The session cookie Obsidian Clone needs to download images, since Reddit blocks logged-out downloads.
export function redditSettings(session: string): { el: HTMLElement; value: () => string } {
  const el = document.createElement('div')
  el.className = 'reddit-settings'
  el.innerHTML = `
    <p>Obsidian Clone needs this to download images from Reddit posts, as Reddit blocks downloads without a login. Log in at www.reddit.com in your browser (with NSFW content turned on in your Reddit preferences if you need it), open the developer tools (F12) → Application/Storage → Cookies → https://www.reddit.com, and copy the value of reddit_session.</p>
    <label><span>Session</span><input type="password" placeholder="Paste your reddit_session cookie" autocomplete="off" spellcheck="false"></label>
    <p>If that alone doesn't work, paste the whole Cookie header of a request to www.reddit.com (developer tools → Network) instead. It works like your password for Reddit: it's stored only on this device and sent only to Reddit. Logging out of Reddit in the browser ends the session.</p>`
  const input = el.querySelector('input')!
  input.value = session
  return { el, value: () => input.value.trim() }
}
