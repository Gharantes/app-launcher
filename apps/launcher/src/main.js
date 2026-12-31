// The desktop app: one window showing the page, and the backend it calls.
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from "electron";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { backend, start as startProgram } from "./backend.js";

// APP_LAUNCHER_DIR keeps tests away from the real settings.
const dir = process.env.APP_LAUNCHER_DIR || join(app.getPath("appData"), "app-launcher");
app.setPath("userData", join(dir, "browser")); // Chromium's own files

const page = join(import.meta.dirname, "../dist/index.html");
const PAGE = pathToFileURL(page).href;

// Only an installed copy can update itself; on Linux that is the AppImage.
const path = process.platform === "linux" ? process.env.APPIMAGE : app.getPath("exe");
const self = { version: app.getVersion() };
if (app.isPackaged && path) {
  self.path = path;
  self.restart = async (program, args) => {
    await startProgram(program, args);
    app.releaseSingleInstanceLock(); // or the new version would exit, finding this one open
    app.quit();
  };
}

function start() {
  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({
    title: "App Launcher",
    width: 900,
    height: 820,
    minWidth: 520,
    minHeight: 480,
    icon: join(app.getAppPath(), "icons/icon.png"),
    webPreferences: { preload: join(import.meta.dirname, "preload.cjs") },
  });
  const commands = backend({
    dir,
    programs: join(process.env.LOCALAPPDATA ?? "", "Programs"),
    self,
    trash: (path) => shell.trashItem(path),
    onProgress(id, value) {
      if (win.isDestroyed()) return;
      win.webContents.send("progress", id, value);
    },
  });
  // Errors go back as text: Electron would put its own words before them.
  ipcMain.handle("invoke", async (ev, command, args) => {
    if (ev.senderFrame?.url !== PAGE || !Object.hasOwn(commands, command)) return { error: `Unknown command: ${command}` };
    try {
      return { value: await commands[command](args) };
    } catch (e) {
      return { error: e.message };
    }
  });
  win.webContents.on("will-navigate", (ev) => ev.preventDefault());
  // Links open in the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
  win.loadFile(page);
}

if (app.requestSingleInstanceLock()) {
  app.on("second-instance", () => {
    const [win] = BrowserWindow.getAllWindows();
    win?.restore();
    win?.focus();
  });
  app.on("window-all-closed", () => app.quit());
  app
    .whenReady()
    .then(start)
    .catch((e) => {
      dialog.showErrorBox("App Launcher could not start", e.message);
      app.exit(1);
    });
} else app.exit();
