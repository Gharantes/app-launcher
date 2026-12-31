// Abre jogos, pastas e links, e mede o tempo de jogo.
import { execFile, spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const WINDOWS = process.platform === "win32";

// Pastas onde a Steam costuma ficar instalada, em cada sistema.
const steamRoots = (home) =>
  [
    join(home, ".steam/steam"),
    join(home, ".local/share/Steam"),
    join(home, ".var/app/com.valvesoftware.Steam/.local/share/Steam"),
    join(home, "snap/steam/common/.local/share/Steam"),
    join(home, "Library/Application Support/Steam"),
    "C:\\Program Files (x86)\\Steam",
    "C:\\Program Files\\Steam",
  ].filter(existsSync);

// Valores de `key` num arquivo da Steam (linhas `"chave"  "valor"`); vazio se o arquivo não existe.
function vdfValues(file, key) {
  if (!existsSync(file)) return [];
  const lines = readFileSync(file, "utf8").split("\n").map((line) => line.split('"'));
  return lines.filter((parts) => parts.length >= 4 && parts[1] === key).map((parts) => parts[3].replaceAll("\\\\", "\\"));
}

// Biblioteca onde está o appmanifest do jogo: a pasta da Steam ou uma extra de libraryfolders.vdf.
const libraryOf = (roots, appId) =>
  roots
    .flatMap((root) => [root, ...vdfValues(join(root, "steamapps/libraryfolders.vdf"), "path")])
    .find((library) => existsSync(join(library, `steamapps/appmanifest_${appId}.acf`)));

// Pasta de instalação: steamapps/common/<installdir do appmanifest>; undefined se não está instalado.
export function installDir(roots, appId) {
  const library = libraryOf(roots, appId);
  const [name] = library ? vdfValues(join(library, `steamapps/appmanifest_${appId}.acf`), "installdir") : [];
  return name && join(library, "steamapps/common", name);
}

// Consulta o registro do Windows; "" se não achar. O reg avisa erro mesmo quando só uma das chaves falha.
const reg = (...args) =>
  new Promise((resolve) => execFile("reg", ["query", ...args], { windowsHide: true, maxBuffer: 2 ** 24 }, (_, out) => resolve(out)));

const regValue = async (...args) => (await reg(...args)).match(/ REG_\w+ +(.*?)\r?$/m)?.[1].trim();

// A Steam marca HKCU\Software\Valve\Steam\Apps\<id>\Running = 1 enquanto o jogo roda.
const steamRunning = async (appId) => (await regValue(`HKCU\\Software\\Valve\\Steam\\Apps\\${appId}`, "/v", "Running")) === "0x1";

// Processador e placas de vídeo (DriverDesc de cada adaptador da classe "Display"), do registro.
export async function systemSpecs() {
  if (!WINDOWS) return { cpu: null, gpus: [] };
  const display = "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}";
  const [cpu, adapters] = await Promise.all([
    regValue("HKLM\\HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0", "/v", "ProcessorNameString"),
    reg(display, "/s", "/v", "DriverDesc"),
  ]);
  const names = [...adapters.matchAll(/ DriverDesc +REG_SZ +(.*?)\r?$/gm)].map((m) => m[1].trim());
  // Adaptadores virtuais (área de trabalho remota, Hyper-V) não são placas.
  return { cpu: cpu ?? null, gpus: [...new Set(names)].filter((name) => !/Microsoft|Remote/.test(name)) };
}

// Espera o processo começar; erro se não deu.
const started = (child) => new Promise((resolve, reject) => child.once("spawn", () => resolve(child)).once("error", reject));

// Jogo que exige administrador: o PowerShell pede o UAC e espera o jogo fechar.
function spawnElevated(exe) {
  const quote = (path) => `'${path.replaceAll("'", "''")}'`;
  const script = `Start-Process -FilePath ${quote(exe)} -WorkingDirectory ${quote(dirname(exe))} -Verb RunAs -Wait`;
  return started(spawn("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { stdio: "ignore", windowsHide: true }));
}

// Roda o executável na pasta dele. `detached`: sem isso, fechar o app fecharia o jogo.
async function spawnExe(exe) {
  if (!existsSync(exe) || !statSync(exe).isFile()) throw new Error("not_found");
  const options = { cwd: dirname(exe), stdio: "ignore", detached: true };
  if (WINDOWS && /\.(bat|cmd)$/i.test(exe)) return { child: await started(spawn(`"${exe}"`, { ...options, shell: true })), elevated: false };
  try {
    return { child: await started(spawn(exe, options)), elevated: false };
  } catch (e) {
    // É como o Node mostra o erro 740 do Windows (precisa de administrador).
    if (!WINDOWS || e.code !== "EACCES") throw e;
    return { child: await spawnElevated(exe), elevated: true };
  }
}

/** `open` são openExternal e openPath do Electron; `onExit` recebe cada sessão de jogo que terminou. */
export function launch({ home, open, onExit }) {
  async function openInBrowser(url) {
    const firefox = WINDOWS
      ? await regValue("HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\firefox.exe", "/ve")
      : "firefox";
    try {
      if (!firefox) throw new Error("sem Firefox");
      (await started(spawn(firefox, [url], { stdio: "ignore", detached: true }))).unref();
    } catch {
      await open.openExternal(url); // navegador padrão
    }
  }

  // Espera o jogo começar (até 10 min, pode ter atualização) e fechar.
  async function watchSteam(gameId, appId) {
    const giveUp = Date.now() + 600_000;
    while (!(await steamRunning(appId))) {
      if (Date.now() > giveUp) return;
      await sleep(5000);
    }
    const startedAt = Date.now();
    while (await steamRunning(appId)) await sleep(5000);
    onExit({ gameId, startedAt, seconds: Math.floor((Date.now() - startedAt) / 1000) });
  }

  return {
    steam_installed: ({ appId }) => !!libraryOf(steamRoots(home), appId),

    // Erro "not_found" quando o jogo não está instalado.
    async launch_steam({ gameId, appId }) {
      if (!libraryOf(steamRoots(home), appId)) throw new Error("not_found");
      await open.openExternal(`steam://rungameid/${Number(appId)}`);
      if (WINDOWS) watchSteam(gameId, Number(appId));
    },

    // Erro "not_found" se o arquivo sumiu.
    async launch_exe({ gameId, path }) {
      const { child, elevated } = await spawnExe(path);
      const startedAt = Date.now();
      child.once("exit", (code) => {
        // Com UAC cancelado o PowerShell sai com erro e não houve sessão.
        if (elevated && code !== 0) return;
        onExit({ gameId, startedAt, seconds: Math.floor((Date.now() - startedAt) / 1000) });
      });
    },

    open_store: ({ appId }) => openInBrowser(`https://store.steampowered.com/app/${Number(appId)}/`),

    // Abre um link salvo do jogo; só http e https.
    async open_link({ url }) {
      if (!/^https?:\/\//.test(url) || !URL.canParse(url)) throw new Error("Link inválido.");
      await openInBrowser(new URL(url).href);
    },

    // Abre a pasta do jogo: a de instalação da Steam ou a do executável.
    async open_game_folder({ appId, exePath }) {
      const dir = exePath ? dirname(exePath) : appId && installDir(steamRoots(home), appId);
      if (!dir || !existsSync(dir)) throw new Error("not_found");
      const error = await open.openPath(dir);
      if (error) throw new Error(error);
    },

    system_specs: systemSpecs,
  };
}
