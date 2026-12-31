// Traz as preferências da versão em Tauri (chave da gg.deals, visualização, colunas, atualizações),
// que ficavam no localStorage do WebView2. Roda uma vez, na primeira abertura.
import { BrowserWindow, protocol } from "electron";
import { cpSync, existsSync } from "node:fs";
import { basename, join } from "node:path";

const OLD_PAGE = "http://tauri.localhost/";

/** Copia o localStorage antigo para o perfil novo; precisa ser antes de o Electron ficar pronto. */
export function copyOldPrefs(profile) {
  const old = join(process.env.LOCALAPPDATA ?? "", "com.gharantes.collection/EBWebView/Default/Local Storage/leveldb");
  if (!process.env.LOCALAPPDATA || !existsSync(old)) return false;
  cpSync(old, join(profile, "Local Storage/leveldb"), { recursive: true, filter: (file) => basename(file) !== "LOCK" });
  return true;
}

/** Passa os valores copiados do endereço antigo para `newPage`, uma página vazia no endereço do app. */
export async function moveOldPrefs(newPage) {
  const blank = new Response("<!doctype html>", { headers: { "content-type": "text/html" } });
  protocol.handle("http", (request) => (request.url === OLD_PAGE ? blank : new Response(null, { status: 404 })));
  const win = new BrowserWindow({ show: false });
  try {
    await win.loadURL(OLD_PAGE);
    const items = await win.webContents.executeJavaScript("({ ...localStorage })");
    await win.loadURL(newPage);
    await win.webContents.executeJavaScript(`Object.assign(localStorage, ${JSON.stringify(items)}); 0`);
  } finally {
    protocol.unhandle("http");
    win.destroy();
  }
}
