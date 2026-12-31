// The desktop app: each window shows the page and has its own backend, which the page calls.
import { app, BrowserWindow, dialog, Menu, net, protocol } from "electron";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { listen } from "./askpass.js";
import { backend } from "./backend.js";
import { shareInstalled } from "./shared.js";

const PAGE = (!app.isPackaged && process.env.DEV_URL) || "app://localhost/";

protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

async function createWindow() {
  const win = new BrowserWindow({
    title: "smartgit-clone",
    width: 1200,
    height: 800,
    useContentSize: true,
    icon: join(app.getAppPath(), "icons/icon.png"),
    webPreferences: { preload: join(import.meta.dirname, "preload.cjs") },
  });
  const page = win.webContents;
  page.setWindowOpenHandler(() => ({ action: "deny" }));
  page.on("will-navigate", (ev) => ev.url.startsWith(PAGE) || ev.preventDefault());
  page.on("context-menu", (_, { isEditable, selectionText }) => {
    if (isEditable) Menu.buildFromTemplate([{ role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }]).popup();
    else if (selectionText) Menu.buildFromTemplate([{ role: "copy" }]).popup();
  });
  if (!app.isPackaged) page.on("before-input-event", (_, key) => key.type === "keyDown" && key.key === "F12" && page.toggleDevTools());

  const send = (event, payload) => page.isDestroyed() || page.send("event", event, payload);
  const askpass = await listen((id, prompt) => send("askpass", { id, prompt }));
  win.on("closed", askpass.close);
  const commands = {
    ...backend({ progress: (line) => send("git-progress", line), askpass }),
    /** The folder picked, or null if cancelled. */
    pick_folder: async ({ title }) => (await dialog.showOpenDialog(win, { title, properties: ["openDirectory"] })).filePaths[0] ?? null,
  };
  // Errors go back as text: Electron would put its own words before them.
  page.ipc.handle("invoke", async (ev, command, args) => {
    if (!ev.senderFrame?.url.startsWith(PAGE) || !Object.hasOwn(commands, command)) return { error: `Unknown command: ${command}` };
    try {
      return { value: await commands[command](args) };
    } catch (e) {
      return { error: e.message };
    }
  });
  win.loadURL(PAGE);
}

/** The built page and its files, from dist/. */
async function servePage(request) {
  const { pathname } = new URL(request.url);
  // `..` is already resolved in URLs; an encoded slash could still lead out of the folder.
  if (/%2f|%5c/i.test(pathname)) return new Response(null, { status: 404 });
  const file = join(app.getAppPath(), "dist", pathname === "/" ? "index.html" : decodeURIComponent(pathname));
  return net.fetch(pathToFileURL(file).href).catch(() => new Response(null, { status: 404 }));
}

async function start() {
  if (app.isPackaged) {
    const launcher = process.env.APP_LAUNCHER_DIR || join(app.getPath("appData"), "app-launcher");
    shareInstalled(join(launcher, "shared.json"), { version: app.getVersion(), path: process.env.APPIMAGE || app.getPath("exe") });
  }
  if (process.platform !== "darwin") Menu.setApplicationMenu(null); // macOS needs it for copy and paste
  protocol.handle("app", servePage);
  await createWindow();
}

function fail(e) {
  dialog.showErrorBox("smartgit-clone could not start", e.message);
  app.exit(1);
}

// Two copies can't share the saved settings, so opening the app again adds a window to the first one.
if (app.requestSingleInstanceLock()) {
  app.on("second-instance", () => app.whenReady().then(createWindow).catch(fail));
  app.on("window-all-closed", () => app.quit());
  app.whenReady().then(start).catch(fail);
} else app.exit();
