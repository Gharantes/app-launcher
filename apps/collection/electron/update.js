// Atualização do app pelas releases do GitHub.
import updater from "electron-updater";

const { autoUpdater } = updater;
autoUpdater.autoDownload = false;
// O GitHub não aceita os downloads parciais que ele tenta primeiro.
autoUpdater.disableDifferentialDownload = true;

export const update = (app, onProgress) => ({
  /** Versão nova disponível, ou null. */
  async check_update() {
    if (!autoUpdater.isUpdaterActive()) throw new Error("As atualizações só funcionam no app instalado.");
    const found = await autoUpdater.checkForUpdates();
    return found?.isUpdateAvailable ? found.updateInfo.version : null;
  },
  /** Baixa a versão encontrada, instala e reabre o app. */
  async install_update() {
    autoUpdater.removeAllListeners("download-progress");
    autoUpdater.on("download-progress", ({ percent }) => onProgress(Math.floor(percent)));
    await autoUpdater.downloadUpdate();
    // A cópia nova abre antes de esta fechar, e sairia se a trava ainda estivesse com esta.
    app.releaseSingleInstanceLock();
    autoUpdater.quitAndInstall();
  },
});
