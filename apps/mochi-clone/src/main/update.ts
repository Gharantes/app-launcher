import { app, dialog, type BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'

autoUpdater.autoDownload = false
// GitHub does not support the partial downloads the updater tries first.
autoUpdater.disableDifferentialDownload = true

/** Downloads a newer version if the user agrees. Returns a message when there is none, null when cancelled, true when ready. */
export async function downloadUpdate(window: BrowserWindow): Promise<string | null | true> {
  if (!autoUpdater.isUpdaterActive()) throw new Error('Updates only work in the installed app.')
  const found = await autoUpdater.checkForUpdates()
  if (!found?.isUpdateAvailable) return `You have the latest version (${app.getVersion()}).`

  const choice = await dialog.showMessageBox(window, {
    type: 'question',
    message: `Version ${found.updateInfo.version} is available.`,
    detail: `You have ${app.getVersion()}. The app will close and reopen when the download is done.`,
    buttons: ['Update', 'Cancel'],
    defaultId: 0,
    cancelId: 1
  })
  if (choice.response === 1) return null

  const progress = ({ percent }: { percent: number }) => window.isDestroyed() || window.webContents.send('update-progress', Math.floor(percent))
  autoUpdater.on('download-progress', progress)
  try {
    await autoUpdater.downloadUpdate()
  } finally {
    autoUpdater.off('download-progress', progress)
  }
  return true
}

/** Installs the downloaded version and reopens the app. Call it once the window is closed. */
export function installUpdate() {
  autoUpdater.once('error', (e) => dialog.showErrorBox('Update failed', e.message))
  // The new copy starts before this one ends, and would exit if the lock were still held.
  app.releaseSingleInstanceLock()
  autoUpdater.quitAndInstall()
}
