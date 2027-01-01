import { app, BrowserWindow, clipboard, dialog, ipcMain, net, session, shell } from 'electron'
import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { readBookmarksFile, writeBookmarksFile } from '../core/html.ts'
import { webUrl } from '../core/library.ts'
import type { NewBookmark, SyncStatus } from '../core/types.ts'
import { browserServer, PORT } from './browsers.ts'
import { openDb } from './db.ts'
import { pageChecker } from './pages.ts'
import { openShared, readShared, replaceFile } from './shared.ts'
import { syncer } from './sync.ts'
import { downloadUpdate, installUpdate } from './update.ts'

/** What the page is told, by name. */
export type Events = {
  changed: void
  sync: SyncStatus
  checking: number
  /** Saved from a browser; `show` when the app was opened for it. */
  saved: { id: string; existed: boolean; show: boolean }
  'update-progress': number
}

// Another folder for everything, to keep tests away from the real library and settings.
const testDir = process.env.BOOKMARKS_DIR
if (testDir) app.setPath('userData', testDir)

// Two copies of the app would overwrite each other's data.
if (!app.requestSingleInstanceLock()) app.exit()

const SCHEME = 'bookmarks-app'
let window: BrowserWindow | undefined
let installOnClose = false

const notify = <K extends keyof Events>(name: K, value: Events[K]) => {
  if (window && !window.isDestroyed()) window.webContents.send(name, value)
}

function createWindow() {
  window = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 760,
    minHeight: 480,
    title: 'Bookmarks',
    autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true }
  })
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (webUrl(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (e) => e.preventDefault())
  window.on('closed', () => {
    window = undefined
    if (installOnClose) installUpdate()
  })
  const dev = process.env.ELECTRON_RENDERER_URL
  if (dev) window.loadURL(dev)
  else window.loadFile(join(__dirname, '../renderer/index.html'))
}

async function start() {
  const data = app.getPath('userData')
  const shared = join(testDir ?? join(app.getPath('appData'), 'app-launcher'), 'shared.json')
  const extension = join(data, 'extension')
  const browsersFile = join(data, 'browsers.json')

  if (app.isPackaged) {
    openShared(shared, null, { version: app.getVersion(), path: process.env.APPIMAGE || app.getPath('exe') })
    if (!testDir) app.setAsDefaultProtocolClient(SCHEME)
  }
  // Kept outside the app, as browsers load it from where it is.
  cpSync(app.isPackaged ? join(process.resourcesPath, 'extension') : join(__dirname, '../../extension'), extension, { recursive: true })
  // Firefox takes it as one file.
  writeFileSync(join(data, 'bookmarks-extension.xpi'), zipSync(Object.fromEntries(readdirSync(extension).map((name) => [name, readFileSync(join(extension, name))]))))

  // Many changes in a row reach the page together.
  let told: NodeJS.Timeout | undefined
  const db = openDb(join(data, 'bookmarks.db'), () => {
    told ??= setTimeout(() => {
      told = undefined
      notify('changed', undefined)
    }, 30)
    sync.changed()
  })
  const sync = syncer({ db, own: join(data, 'sync.json'), shared, onStatus: (status) => notify('sync', status) })

  // Some sites refuse a browser that says it's an app.
  session.defaultSession.setUserAgent(session.defaultSession.getUserAgent().replace(/ (Electron|bookmarks|Bookmarks)\/\S+/g, ''))
  const pages = pageChecker({ db, fetch: (url, options) => net.fetch(url, options), isOnline: () => net.isOnline(), onProgress: (left) => notify('checking', left) })

  const refused = new Set<string>()
  let asking: Promise<unknown> = Promise.resolve()
  /** Asks once for each browser, one question at a time. */
  function allow(origin: string): Promise<boolean> {
    const answer = asking.then(async () => {
      const allowed: string[] = readShared(browsersFile)?.allowed ?? []
      if (allowed.includes(origin)) return true
      if (refused.has(origin) || !window) return false
      window.show()
      const { response } = await dialog.showMessageBox(window, {
        type: 'question',
        message: 'Let this browser save bookmarks here?',
        detail: `The Bookmarks extension asked to connect. It can save pages, and see your collections, your tags and whether a page is saved.\n\n${origin}`,
        buttons: ['Allow', "Don't allow"],
        defaultId: 1,
        cancelId: 1
      })
      if (response === 1) return refused.add(origin), false
      replaceFile(browsersFile, JSON.stringify({ allowed: [...allowed, origin] }))
      return true
    })
    asking = answer.catch(() => {})
    return answer
  }

  let extensionError = ''
  const server = browserServer({
    db,
    allow,
    onSaved(id, existed) {
      if (!existed) pages.check([id])
      notify('saved', { id, existed, show: false })
    }
  })
  server.on('error', (e) => (extensionError = `The extension can't reach this app: port ${PORT} is already in use. (${e.message})`))
  server.listen(Number(process.env.BOOKMARKS_PORT) || PORT, '127.0.0.1')

  /** What the page missed because it hadn't loaded yet. */
  let missed: Events['saved'] | undefined
  /** Saves the page in an address like bookmarks-app://save?url=…, which the bookmarklet opens. */
  function openLink(args: string[]) {
    const params = URL.parse(args.find((a) => a.startsWith(`${SCHEME}:`)) ?? '')?.searchParams
    const url = webUrl(params?.get('url') ?? '')
    if (!params || !url) return
    const saved = { ...add({ url, title: params.get('title')?.slice(0, 2000) ?? '' }), show: true }
    missed = saved
    notify('saved', saved)
  }

  function add(bookmark: NewBookmark) {
    const result = db.add(bookmark)
    if (!result.existed) pages.check([result.id])
    return result
  }

  const commands = {
    load: () => db.library(),
    missed() {
      const saved = missed
      missed = undefined
      return saved
    },
    add,
    change: db.change,
    tag: db.tag,
    renameTag: db.renameTag,
    remove: db.remove,
    addCollection: db.addCollection,
    changeCollection: db.changeCollection,
    removeCollection: db.removeCollection,
    check: (ids: string[]) => pages.check(ids),
    stopChecking: () => pages.stop(),

    async open(ids: string[]) {
      for (const id of ids) {
        const url = webUrl(db.library().bookmarks[id]?.url ?? '')
        if (url) await shell.openExternal(url)
      }
    },
    copy: (text: string) => clipboard.writeText(text),

    async import(): Promise<string | null> {
      const { filePaths } = await dialog.showOpenDialog(window!, {
        properties: ['openFile'],
        filters: [{ name: 'Bookmarks file', extensions: ['html', 'htm'] }]
      })
      if (!filePaths[0]) return null
      const { bookmarks, skipped } = readBookmarksFile(readFileSync(filePaths[0], 'utf8'))
      if (!bookmarks.length) throw new Error('There are no bookmarks in that file. Choose the .html file that your browser or Raindrop exported.')
      const { added, existed } = db.import(bookmarks)
      const count = (n: number, rest: string) => (n ? ` ${n} ${n === 1 ? 'was' : 'were'} ${rest}.` : '')
      return `Imported ${added} ${added === 1 ? 'bookmark' : 'bookmarks'}.${count(existed, 'already here')}${count(skipped, 'skipped for not being a web page')}`
    },
    async export(): Promise<string | null> {
      const { filePath } = await dialog.showSaveDialog(window!, {
        defaultPath: `bookmarks-${new Date().toLocaleDateString('sv')}.html`,
        filters: [{ name: 'Bookmarks file', extensions: ['html'] }]
      })
      if (!filePath) return null
      writeFileSync(filePath, writeBookmarksFile(db.library()))
      return 'Exported your bookmarks.'
    },

    extension: () => ({ path: extension, error: extensionError }),
    showExtension: () => shell.showItemInFolder(join(data, 'bookmarks-extension.xpi')),

    syncStatus: sync.status,
    syncNow: () => void sync.now(),
    connection: sync.connection,
    connect: sync.connect,
    devices: sync.devices,
    addDevice: sync.addDevice,
    removeDevice: sync.removeDevice,

    version: () => app.getVersion(),
    async update(): Promise<string | null> {
      const result = await downloadUpdate(window!)
      if (result !== true) return result
      installOnClose = true
      window!.close()
      return null
    }
  }

  ipcMain.handle('call', (_, name: string, args: unknown[]) => {
    if (!Object.hasOwn(commands, name)) throw new Error(`Unknown command: ${name}`)
    return (commands as Record<string, (...args: any[]) => unknown>)[name](...args)
  })

  createWindow()
  openLink(process.argv)
  sync.start()
  app.on('activate', () => window || createWindow())
  app.on('browser-window-focus', () => {
    if (Date.now() - (sync.status().last ?? 0) > 30_000) sync.now()
  })
  app.on('second-instance', (_, args) => {
    // Opened again while it was still sending the last changes.
    if (!window) createWindow()
    if (window!.isMinimized()) window!.restore()
    window!.focus()
    openLink(args)
  })

  let sent = false
  app.on('before-quit', (e) => {
    const sending = !sent && !installOnClose && sync.finish()
    if (!sending) return
    e.preventDefault()
    window?.hide()
    // Anything that doesn't make it goes at the next start.
    Promise.race([sending, new Promise((done) => setTimeout(done, 20_000))]).finally(() => {
      if (window?.isVisible()) return
      sent = true
      app.quit()
    })
  })
  return commands
}

/** What the page can ask for. */
export type Commands = Awaited<ReturnType<typeof start>>

app.whenReady().then(start).catch((e) => {
  dialog.showErrorBox('Bookmarks could not start', e instanceof Error ? e.message : String(e))
  app.exit(1)
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
