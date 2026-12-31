// Backups das pastas de saves: <raiz>/<id do jogo>/<milissegundos>.
import { cp, lstat, readdir, realpath, rm, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

// Nome gerado por nós: dígitos e, opcionalmente, "-" e letras.
export const validName = (name) => /^\d+(-[a-z]+)?$/.test(name);

// Recusa pastas perigosas de apagar: raiz, home e pastas acima da home.
export function safeTarget(target, home) {
  if (!isAbsolute(target)) return false;
  const full = resolve(target);
  const toHome = relative(full, home);
  const holdsHome = !isAbsolute(toHome) && toHome.split(sep)[0] !== "..";
  return full.split(sep).filter(Boolean).length >= (sep === "\\" ? 4 : 3) && !holdsHome;
}

const isDir = (path) =>
  stat(path).then(
    (s) => s.isDirectory(),
    () => false,
  );

// Copia o conteúdo de `from` para `to`, ignorando links simbólicos.
async function copyDir(from, to) {
  const root = await realpath(from);
  await cp(root, to, { recursive: true, filter: async (path) => path === root || !(await lstat(path)).isSymbolicLink() });
}

async function dirSize(dir) {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true }).catch(() => []);
  const sizes = entries.filter((e) => e.isFile()).map((e) => stat(join(e.parentPath, e.name)).then((s) => s.size, () => 0));
  return (await Promise.all(sizes)).reduce((sum, n) => sum + n, 0);
}

export function saves(root, home) {
  const gameDir = (gameId) => join(root, String(Number(gameId)));
  return {
    // Mais recente primeiro.
    async list_save_backups({ gameId }) {
      const names = (await readdir(gameDir(gameId)).catch(() => [])).filter(validName);
      names.sort((a, b) => parseInt(b, 10) - parseInt(a, 10));
      return Promise.all(names.map(async (name) => ({ name, bytes: await dirSize(join(gameDir(gameId), name)) })));
    },
    async backup_saves({ gameId, source }) {
      if (!(await isDir(source))) throw new Error("Pasta de saves não encontrada.");
      await copyDir(source, join(gameDir(gameId), String(Date.now())));
    },
    async restore_saves({ gameId, name, target }) {
      const source = join(gameDir(gameId), name);
      if (!validName(name) || !(await isDir(source))) throw new Error("Backup não encontrado.");
      if (!safeTarget(target, home)) throw new Error("Pasta de saves inválida para restaurar.");
      await rm(target, { recursive: true, force: true });
      await copyDir(source, target);
    },
    async delete_save_backup({ gameId, name }) {
      if (!validName(name)) throw new Error("Backup não encontrado.");
      await rm(join(gameDir(gameId), name), { recursive: true });
    },
  };
}
