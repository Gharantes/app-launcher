// Testes do backend, em pastas temporárias.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { openDb } from "../electron/db.js";
import { installDir, launch } from "../electron/launch.js";
import { safeTarget, saves, validName } from "../electron/saves.js";

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "collection-"));
  t.after(() => rmSync(dir, { recursive: true, maxRetries: 5 }));
  return dir;
}

test("banco: cria com todas as migrations, reabre e guarda uma cópia", (t) => {
  const dir = tempDir(t);
  const file = join(dir, "collection.db");
  let db = openDb(file);
  const added = db.execute("INSERT INTO games (name, steam_id, status) VALUES ($1, $2, $3)", ["Jogo é", 42, "playing"]);
  assert.deepEqual(added, { rowsAffected: 1, lastInsertId: 1 });
  db.execute("INSERT INTO lists (name) VALUES ($1)", ["RPG"]);
  db.execute("INSERT INTO game_lists (game_id, list_id) SELECT $1, id FROM lists", [1]);
  db.close();

  const copy = join(dir, "copia.db");
  db = openDb(file, copy);
  const [game] = db.select("SELECT * FROM games WHERE steam_id = $1 AND $2 IS NULL", [42, undefined]);
  assert.deepEqual([game.name, game.status, game.track_price], ["Jogo é", "playing", 0]);
  const done = db.select("SELECT version, lower(hex(checksum)) AS sum FROM _sqlx_migrations ORDER BY version");
  assert.deepEqual(done.map((m) => m.version), readdirSync("electron/migrations").map((f) => parseInt(f, 10)));
  // O mesmo checksum que a versão em Tauri grava; muda se o arquivo perder os finais de linha CRLF.
  assert.ok(done[0].sum.startsWith("0dd77b7df2ef"), done[0].sum);
  // Apagar o jogo apaga o que depende dele.
  db.execute("DELETE FROM games WHERE id = $1", [1]);
  assert.deepEqual(db.select("SELECT * FROM game_lists"), []);
  db.close();

  db = openDb(copy);
  assert.equal(db.select("SELECT * FROM game_lists").length, 1);
  db.close();
});

test("saves: backup e restauração", async (t) => {
  const base = tempDir(t);
  const folder = join(base, "home/eu/Jogo/saves");
  const s = saves(join(base, "store"), join(base, "home/eu"));
  mkdirSync(join(folder, "slot1"), { recursive: true });
  writeFileSync(join(folder, "slot1/save.dat"), "fase 3");

  assert.deepEqual(await s.list_save_backups({ gameId: 7 }), []);
  await s.backup_saves({ gameId: 7, source: folder });
  const [backup] = await s.list_save_backups({ gameId: 7 });
  assert.equal(backup.bytes, 6);

  writeFileSync(join(folder, "slot1/save.dat"), "corrompido");
  writeFileSync(join(folder, "lixo.tmp"), "x");
  await s.restore_saves({ gameId: 7, name: backup.name, target: folder });
  assert.equal(readFileSync(join(folder, "slot1/save.dat"), "utf8"), "fase 3");
  assert.ok(!existsSync(join(folder, "lixo.tmp")));

  await assert.rejects(s.restore_saves({ gameId: 7, name: backup.name, target: join(base, "home") }), /inválida/);
  assert.ok(existsSync(folder));
  await assert.rejects(s.backup_saves({ gameId: 7, source: join(base, "nada") }), /não encontrada/);
  await s.delete_save_backup({ gameId: 7, name: backup.name });
  assert.deepEqual(await s.list_save_backups({ gameId: 7 }), []);
});

test("saves: recusa pastas e nomes perigosos", () => {
  const root = resolve("/");
  const home = join(root, "home", "eu");
  assert.ok(!safeTarget(root, home));
  assert.ok(!safeTarget(join(root, "home"), home));
  assert.ok(!safeTarget(home, home));
  assert.ok(!safeTarget(join(root, "jogos", "saves"), home));
  assert.ok(!safeTarget(`${home}/a/..`, home));
  assert.ok(!safeTarget("Jogo/a/b/c", home));
  assert.ok(safeTarget(join(home, "Jogo"), home));
  assert.ok(validName("1700000000000") && validName("1700000000000-abrir"));
  assert.ok(!validName("../x") && !validName("123-../x") && !validName(""));
});

test("Steam: acha o jogo numa biblioteca extra", (t) => {
  const base = tempDir(t);
  const [root, extra] = [join(base, "Steam"), join(base, "Games")];
  mkdirSync(join(root, "steamapps"), { recursive: true });
  mkdirSync(join(extra, "steamapps"), { recursive: true });
  writeFileSync(join(root, "steamapps/libraryfolders.vdf"), `"libraryfolders"\n{\n\t"1"\n\t{\n\t\t"path"\t\t"${extra.replaceAll("\\", "\\\\")}"\n\t}\n}\n`);
  writeFileSync(join(extra, "steamapps/appmanifest_42.acf"), '"AppState"\n{\n\t"installdir"\t\t"Meu Jogo"\n}\n');
  assert.equal(installDir([root], 42), join(extra, "steamapps/common/Meu Jogo"));
  assert.equal(installDir([root], 43), undefined);
});

test("executável: mede a sessão, e avisa se sumiu", async (t) => {
  const dir = tempDir(t);
  let ended;
  const session = new Promise((done) => (ended = done));
  const l = launch({ home: dir, open: {}, onExit: ended });
  await assert.rejects(l.launch_exe({ gameId: 1, path: join(dir, "nada.exe") }), { message: "not_found" });
  const windows = process.platform === "win32";
  const script = join(dir, windows ? "meu jogo.bat" : "meu jogo");
  writeFileSync(script, windows ? "@cd > pasta.txt\r\n" : "#!/bin/sh\npwd > pasta.txt\n", { mode: 0o755 });
  await l.launch_exe({ gameId: 5, path: script });
  const { gameId, startedAt, seconds } = await session;
  assert.equal(gameId, 5);
  assert.ok(Date.now() - startedAt < 10_000 && seconds < 10);
  assert.ok(existsSync(join(dir, "pasta.txt")), "não rodou na pasta do jogo");
  await assert.rejects(l.open_link({ url: "file:///c:/x" }), /inválido/);
});
