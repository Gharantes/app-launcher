import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { shareInstalled } from "../electron/shared.js";

test("the launcher is told where the app is, and other settings are kept", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "smartgit-clone-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, "shared.json");
  const installed = { version: "1.2.3", path: "/app" };
  t.mock.method(console, "error", () => {});

  shareInstalled(file, installed);
  assert.equal(existsSync(file), false);
  writeFileSync(file, "{broken");
  shareInstalled(file, installed);
  assert.equal(readFileSync(file, "utf8"), "{broken");

  const other = { claude: { key: "k" }, apps: { "habit-rpg": { comfyUrl: "c" } } };
  writeFileSync(file, JSON.stringify(other));
  shareInstalled(file, installed);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { ...other, apps: { ...other.apps, "smartgit-clone": { installed } } });
});
