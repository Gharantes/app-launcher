// Talks to the Bookmarks app (src/main/browsers.ts), and keeps what is saved while it's closed.
const APP = 'http://127.0.0.1:47823'
const RETRY = 'retry'

/** The app's answer. Throws { closed: true } when it isn't running. */
async function ask(path, body) {
  let res
  try {
    res = await fetch(APP + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    throw { closed: true, message: 'The Bookmarks app is closed' }
  }
  const answer = await res.json().catch(() => ({}))
  if (!res.ok) throw { status: res.status, message: answer.error ?? `The app answered ${res.status}` }
  return answer
}

// Only this script changes the queue, one change at a time.
let turn = Promise.resolve()
const inTurn = (work) => (turn = turn.then(work, work))
const readQueue = async () => (await chrome.storage.local.get({ queue: [] })).queue

async function writeQueue(queue) {
  await chrome.storage.local.set({ queue })
  await chrome.action.setBadgeText({ text: queue.length ? String(queue.length) : '' })
  if (queue.length) await chrome.alarms.create(RETRY, { periodInMinutes: 1 })
  else await chrome.alarms.clear(RETRY)
}

const flush = () => inTurn(async () => {
  let queue = await readQueue()
  while (queue.length) {
    try {
      await ask('/save', queue[0])
    } catch (e) {
      // The app won't take it later either.
      if (e.status !== 400) return
      console.error('Could not save', queue[0].url, e.message)
    }
    queue = queue.slice(1)
    await writeQueue(queue)
  }
})

/** Resolves to { queued } when it waits for the app to open. */
const save = (page) => inTurn(async () => {
  page = { ...page, savedAt: Date.now() }
  try {
    return await ask('/save', page)
  } catch (e) {
    if (e.status === 400) throw e
    await writeQueue([...(await readQueue()), page])
    return { queued: true }
  }
})

async function lookup(url) {
  const answer = await ask('/lookup', { url })
  // For choosing while the app is closed.
  await chrome.storage.local.set({ known: { collections: answer.collections, tags: answer.tags } })
  flush()
  return answer
}

chrome.runtime.onMessage.addListener(({ name, value }, _, reply) => {
  const run = { save, lookup }[name]
  run(value).then((answer) => reply({ answer }), (error) => reply({ error: { closed: false, ...error, message: error.message ?? String(error) } }))
  return true // it answers later
})

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'link', title: 'Save link to Bookmarks', contexts: ['link'], targetUrlPatterns: ['http://*/*', 'https://*/*'] })
    chrome.contextMenus.create({ id: 'page', title: 'Save page to Bookmarks', contexts: ['page'], documentUrlPatterns: ['http://*/*', 'https://*/*'] })
  })
})
chrome.contextMenus.onClicked.addListener(async ({ menuItemId, linkUrl, linkText, pageUrl }, tab) => {
  const page = menuItemId === 'link' ? { url: linkUrl, title: linkText } : { url: tab?.url ?? pageUrl, title: tab?.title }
  const { queued } = await save(page)
  if (queued) return // the badge says how many wait
  await chrome.action.setBadgeText({ text: '✓' })
  setTimeout(() => chrome.action.setBadgeText({ text: '' }), 2000)
})
chrome.alarms.onAlarm.addListener(flush)
chrome.runtime.onStartup.addListener(async () => {
  await writeQueue(await readQueue())
  flush()
})
