import type { SyncStatus } from './api.ts'
import { h } from './ui.ts'

// Syncing as the windows show it: the status line and the bar over a book that has a newer
// version. The Settings page is SyncPage.tsx. The backend decides when and how (src/main/syncRun.ts and sync.ts).

export function statusText(s: SyncStatus): string {
  if (!s.connected) return ''
  if (s.running) return s.total ? `Syncing ${s.done} of ${s.total}` : 'Syncing…'
  return s.error ?? (s.lastSynced ? 'Synced' : 'Not synced yet')
}

// Saves what's still waiting to be saved: the editor and the Details and Tags pages do so on
// beforeunload, but the backend closes windows without sending one. Resolves once it's all stored, since
// the backend takes the calls in order.
export async function saveEdits(): Promise<void> {
  window.dispatchEvent(new Event('beforeunload'))
  await window.api.books.current()
}

// Calls `cb` with the status now and at each change, for as long as `el` is on the page.
function follow(el: HTMLElement, cb: (s: SyncStatus) => void): void {
  let shown = false
  const show = (s: SyncStatus) => {
    shown ||= el.isConnected
    if (shown && !el.isConnected) stop()
    else cb(s)
  }
  const stop = window.api.sync.onStatus(show)
  window.api.sync.status().then(show)
}

// The library's status line. `synced` runs when a sync ends, as books may have changed, and
// `connected` each time that's known.
export function syncStatus(synced: () => void, connected: (yes: boolean) => void): { line: HTMLElement; error: HTMLElement } {
  const line = h('small', { class: 'muted sync-status' })
  const error = h('p', { class: 'error' })
  let running = false
  follow(line, (s) => {
    connected(s.connected)
    const failed = !s.running && !!s.error
    line.textContent = failed ? 'Not synced' : statusText(s)
    error.textContent = failed ? s.error : ''
    if (running && !s.running) synced()
    running = s.running
  })
  return { line, error }
}

// Shown over an open book when another device has a newer version of it. `settle` ends an AI reply
// still being written into a note.
export function updateBar(book: string, settle: () => void): HTMLElement {
  const text = h('span')
  const error = h('p', { class: 'error' })
  const update = h('button', {
    class: 'primary',
    textContent: 'Update',
    onclick: async () => {
      error.textContent = ''
      // Covers the window, so nothing typed now can end up in the new version.
      const cover = document.body.appendChild(h('div', { class: 'backdrop' }, h('div', { class: 'dialog', textContent: 'Updating…' })))
      const typing = (k: KeyboardEvent) => (k.preventDefault(), k.stopImmediatePropagation())
      window.addEventListener('keydown', typing, true)
      ;(document.activeElement as HTMLElement | null)?.blur()
      settle()
      await saveEdits()
      // The window reloads when it works.
      error.textContent = await window.api.sync.updateBook()
      if (!error.textContent) return
      window.removeEventListener('keydown', typing, true)
      cover.remove()
    }
  })
  const bar = h('div', { class: 'update-bar', hidden: true }, text, update, error)
  follow(bar, (s) => {
    const newer = s.waiting.find((w) => w.book === book)
    bar.hidden = !newer
    if (newer) text.textContent = `A newer version from ${newer.device} is available.${newer.changed ? ' Your changes here are kept as a separate copy.' : ''}`
  })
  return bar
}
