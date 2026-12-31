// Banco SQLite da coleção.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const MIGRATIONS = join(import.meta.dirname, "migrations");

// Aplica as migrations que faltam. A tabela e os checksums são os da versão em Tauri (sqlx),
// para os bancos dela continuarem valendo e ela ainda abrir os daqui.
function migrate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS _sqlx_migrations (
    version BIGINT PRIMARY KEY,
    description TEXT NOT NULL,
    installed_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    success BOOLEAN NOT NULL,
    checksum BLOB NOT NULL,
    execution_time BIGINT NOT NULL
)`);
  const done = new Set(db.prepare("SELECT version FROM _sqlx_migrations").all().map((r) => r.version));
  for (const file of readdirSync(MIGRATIONS).sort()) {
    const version = parseInt(file, 10);
    if (done.has(version)) continue;
    const sql = readFileSync(join(MIGRATIONS, file));
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(sql.toString());
      db.prepare("INSERT INTO _sqlx_migrations (version, description, success, checksum, execution_time) VALUES (?, ?, TRUE, ?, 0)").run(
        version,
        file.slice(4, -4),
        createHash("sha384").update(sql).digest(),
      );
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw new Error(`Migration ${file}: ${e.message}`);
    }
  }
}

// `backup`: onde guardar uma cópia do banco antes de qualquer mudança.
export function openDb(path, backup) {
  const db = new DatabaseSync(path, { timeout: 5000 });
  if (backup) db.prepare("VACUUM INTO ?").run(backup);
  db.exec("PRAGMA journal_mode = WAL");
  migrate(db);
  // $1, $2... são parâmetros com nome para o SQLite.
  const named = (params = []) => Object.fromEntries(params.map((v, i) => [`$${i + 1}`, v ?? null]));
  return {
    select: (sql, params) => db.prepare(sql).all(named(params)),
    execute(sql, params) {
      const { changes, lastInsertRowid } = db.prepare(sql).run(named(params));
      return { rowsAffected: changes, lastInsertId: lastInsertRowid };
    },
    close: () => db.close(),
  };
}
