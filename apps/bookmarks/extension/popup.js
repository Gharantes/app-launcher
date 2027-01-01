const $ = (id) => document.getElementById(id)
const form = $('form')
const { title, collection, tags, note, favorite } = form.elements

async function call(name, value) {
  const { answer, error } = await chrome.runtime.sendMessage({ name, value })
  if (error) throw error
  return answer
}

function say(text) {
  form.hidden = true
  $('message').hidden = false
  $('message').textContent = text
}

/** What the page says about itself; runs in the page. */
function read() {
  const meta = (...names) => names.map((n) => document.querySelector(`meta[property="${n}"], meta[name="${n}"]`)?.content).find(Boolean) ?? ''
  const cover = meta('og:image', 'twitter:image')
  return { description: meta('og:description', 'description'), cover: cover && (URL.parse(cover, document.baseURI)?.href ?? '') }
}

/** Offers the tags that continue what's being typed. */
function suggest(known) {
  const typed = tags.value.split(',').map((t) => t.trim())
  const last = typed.pop().toLowerCase()
  const found = last ? known.filter((t) => t.toLowerCase().startsWith(last) && !typed.includes(t) && t.toLowerCase() !== last).slice(0, 6) : []
  $('suggestions').replaceChildren(...found.map((t) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = t
    button.onclick = () => {
      tags.value = [...typed, t, ''].join(', ')
      tags.focus()
      suggest(known)
    }
    return button
  }))
}

async function start() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!/^https?:/.test(tab?.url ?? '')) return say('Only web pages can be saved.')
  // Some pages, such as the browser's store, can't be read.
  const [{ result: page } = {}] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: read }).catch(() => [])

  let known, saved, closed
  say('Connecting. If the Bookmarks app asks, press Allow there.')
  try {
    known = await call('lookup', tab.url)
    saved = known.saved
  } catch (e) {
    if (!e.closed) return say(e.status === 403 ? 'The Bookmarks app refused this browser. Restart the app to be asked again.' : e.message)
    closed = true
    known = (await chrome.storage.local.get({ known: { collections: [], tags: [] } })).known
  }

  for (const c of known.collections) collection.add(new Option(c.path, c.id))
  title.value = saved?.title ?? tab.title
  collection.value = saved?.collectionId ?? ''
  if (collection.selectedIndex < 0) collection.value = ''
  tags.value = saved?.tags.join(', ') ?? ''
  note.value = saved?.note ?? ''
  favorite.checked = !!saved?.favorite
  const save = form.querySelector('footer button')
  if (saved) save.textContent = 'Save changes'
  $('state').textContent = saved ? 'You saved this page before.' : closed ? 'The app is closed. This is kept until it opens.' : ''
  tags.oninput = () => suggest(known.tags)
  $('message').hidden = true
  form.hidden = false
  tags.focus()

  form.onsubmit = async (e) => {
    e.preventDefault()
    save.disabled = true
    try {
      const { queued } = await call('save', {
        ...page, url: tab.url, icon: tab.favIconUrl,
        title: title.value, collectionId: collection.value || null, tags: tags.value, note: note.value, favorite: favorite.checked
      })
      say(queued ? 'Kept here until the Bookmarks app opens.' : 'Saved.')
      setTimeout(close, queued ? 2500 : 900)
    } catch (error) {
      say(error.message)
    }
  }
  // Enter saves from the title and the note too; Shift+Enter starts a line.
  form.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && e.target.tagName === 'TEXTAREA') {
      e.preventDefault()
      form.requestSubmit()
    }
  }
}

start().catch((e) => say(e.message ?? String(e)))
