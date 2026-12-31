// O app: uma janela com a página, e os comandos que ela chama.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, protocol, shell } from "electron";
import { existsSync, mkdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { openDb } from "./db.js";
import { launch } from "./launch.js";
import { copyOldPrefs, moveOldPrefs } from "./oldPrefs.js";
import { saves } from "./saves.js";
import { shareInstalled } from "./shared.js";
import { update } from "./update.js";

const ID = "com.gharantes.collection";
// COLLECTION_DIR deixa os testes longe da coleção de verdade. As pastas são as mesmas da versão em Tauri.
const dir = process.env.COLLECTION_DIR || join(app.getPath("appData"), ID);
const savesDir =
  process.env.COLLECTION_DIR || process.platform !== "linux"
    ? join(dir, "saves")
    : join(process.env.XDG_DATA_HOME || join(app.getPath("home"), ".local/share"), ID, "saves");
const profile = join(dir, "browser"); // arquivos do Chromium
const firstRun = !existsSync(profile);
mkdirSync(profile, { recursive: true });
app.setPath("userData", profile);
app.setAppUserModelId(ID); // sem isso o Windows não mostra as notificações

const HOME = "app://localhost/";
const PAGE = (!app.isPackaged && process.env.DEV_URL) || HOME;
const BLANK = "/vazia";
// Os únicos endereços que a página pode buscar.
const ALLOWED = [
  /^https:\/\/store\.steampowered\.com\/api\//,
  /^https:\/\/api\.steampowered\.com\/(ISteamNews|IStoreBrowseService)\//,
  /^https:\/\/[\w.-]+\.steamstatic\.com\//,
  /^https:\/\/api\.gg\.deals\/v1\/prices\//,
];

protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let win;
const send = (event, payload) => win.isDestroyed() || win.webContents.send("event", event, payload);

function commands(db) {
  // A página só lê e grava arquivos escolhidos nos diálogos.
  const chosen = new Set();
  const choose = (path) => {
    if (!path) return null;
    chosen.add(path);
    return path;
  };
  const check = (path) => {
    if (!chosen.has(path)) throw new Error("Arquivo não escolhido.");
    return path;
  };
  return {
    db_select: ({ sql, params }) => db.select(sql, params),
    db_execute: ({ sql, params }) => db.execute(sql, params),

    /** Mostra uma mensagem; devolve o botão clicado (fechar vale o último). */
    async message({ text, title, kind = "info", buttons = ["OK"] }) {
      const options = { type: kind, title, message: text, buttons, defaultId: 0, cancelId: buttons.length - 1, noLink: true };
      return buttons[(await dialog.showMessageBox(win, options)).response];
    },
    open: async ({ directory, ...options }) =>
      choose((await dialog.showOpenDialog(win, { ...options, properties: [directory ? "openDirectory" : "openFile"] })).filePaths[0]),
    save: async (options) => choose((await dialog.showSaveDialog(win, options)).filePath),
    read_file: ({ path }) => readFile(check(path)),
    write_text: ({ path, text }) => writeFile(check(path), text),

    /** Busca pelo app, porque a Steam e a gg.deals não deixam páginas lerem as respostas. */
    async fetch({ url }) {
      if (!ALLOWED.some((pattern) => pattern.test(new URL(url).href))) throw new Error("Endereço não permitido.");
      const res = await net.fetch(url, { signal: AbortSignal.timeout(60_000) });
      return { status: res.status, type: res.headers.get("content-type") ?? "", body: await res.arrayBuffer() };
    },

    ...saves(savesDir, app.getPath("home")),
    ...launch({ home: app.getPath("home"), open: shell, onExit: (session) => send("game-exited", session) }),
    ...update(app, (percent) => send("update-progress", percent)),
  };
}

function createWindow() {
  win = new BrowserWindow({
    title: "Collection",
    width: 1200,
    height: 800,
    useContentSize: true,
    backgroundColor: "#0d0f14",
    icon: join(app.getAppPath(), "icons/icon.png"),
    webPreferences: { preload: join(import.meta.dirname, "preload.cjs") },
  });
  const page = win.webContents;
  page.setWindowOpenHandler(() => ({ action: "deny" }));
  page.on("will-navigate", (ev) => ev.url.startsWith(PAGE) || ev.preventDefault());
  page.on("context-menu", (_, { isEditable, selectionText, misspelledWord, dictionarySuggestions }) => {
    const fixes = misspelledWord ? dictionarySuggestions.map((label) => ({ label, click: () => page.replaceMisspelling(label) })) : [];
    if (fixes.length) fixes.push({ type: "separator" });
    if (isEditable) Menu.buildFromTemplate([...fixes, { role: "cut", label: "Recortar" }, { role: "copy", label: "Copiar" }, { role: "paste", label: "Colar" }, { role: "selectAll", label: "Selecionar tudo" }]).popup();
    else if (selectionText) Menu.buildFromTemplate([{ role: "copy", label: "Copiar" }]).popup();
  });
  if (!app.isPackaged) page.on("before-input-event", (_, key) => key.type === "keyDown" && key.key === "F12" && page.toggleDevTools());
  win.loadURL(PAGE);
}

// A página pronta e os arquivos dela, de dist/.
async function servePage(request) {
  const { pathname } = new URL(request.url);
  if (pathname === BLANK) return new Response("<!doctype html>", { headers: { "content-type": "text/html" } });
  // `..` já vem resolvido; uma barra codificada ainda poderia sair da pasta.
  if (/%2f|%5c/i.test(pathname)) return new Response(null, { status: 404 });
  const file = join(app.getAppPath(), "dist", pathname === "/" ? "index.html" : decodeURIComponent(pathname));
  return net.fetch(pathToFileURL(file).href).catch(() => new Response(null, { status: 404 }));
}

async function start(oldPrefs) {
  if (app.isPackaged) {
    const launcher = process.env.APP_LAUNCHER_DIR || join(app.getPath("appData"), "app-launcher");
    shareInstalled(join(launcher, "shared.json"), { version: app.getVersion(), path: process.env.APPIMAGE || app.getPath("exe") });
  }
  if (process.platform !== "darwin") Menu.setApplicationMenu(null); // no macOS é ele que faz copiar e colar funcionar
  nativeTheme.themeSource = "dark";
  protocol.handle("app", servePage);
  if (oldPrefs) await moveOldPrefs(new URL(BLANK, HOME).href).catch(prefsFailed);

  const file = join(dir, "collection.db");
  const backup = join(dir, "collection-antes-do-electron.db");
  const db = openDb(file, firstRun && existsSync(file) && !existsSync(backup) ? backup : undefined);
  app.on("quit", db.close);

  const all = commands(db);
  // Os erros voltam como texto: o Electron poria palavras dele antes.
  ipcMain.handle("invoke", async (ev, command, args) => {
    if (!ev.senderFrame?.url.startsWith(PAGE) || !Object.hasOwn(all, command)) return { error: `Comando desconhecido: ${command}` };
    try {
      return { value: await all[command](args) };
    } catch (e) {
      return { error: e.message };
    }
  });
  createWindow();
}

const prefsFailed = (e) =>
  dialog.showErrorBox("Collection", `Não consegui trazer as preferências da versão antiga (a coleção está inteira): ${e.message}`);

// Duas cópias mostrariam dados diferentes da mesma coleção.
if (app.requestSingleInstanceLock()) {
  let oldPrefs = false;
  try {
    oldPrefs = firstRun && copyOldPrefs(profile);
  } catch (e) {
    prefsFailed(e);
  }
  app.on("second-instance", () => {
    win?.restore();
    win?.focus();
  });
  // Sem `win`, quem fechou foi a janela oculta que traz as preferências antigas.
  app.on("window-all-closed", () => win && app.quit());
  app
    .whenReady()
    .then(() => start(oldPrefs))
    .catch((e) => {
      dialog.showErrorBox("O Collection não abriu", e.message);
      app.exit(1);
    });
} else app.exit();
