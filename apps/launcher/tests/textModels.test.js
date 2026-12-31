// Checks of finding, downloading and removing the models that write text.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { backend } from "../src/backend.js";
import { hasFile, labels, preferred } from "../src/page/textModels.ts";
import { lmStudioFolder, parseFiles, parseTextModel } from "../src/textModels.js";

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), "app-launcher-"));
  t.after(() => rmSync(dir, { recursive: true }));
  return dir;
}
const sha256 = createHash("sha256").update("new").digest("hex");
const sibling = (rfilename, size = 3) => ({ rfilename, lfs: { sha256, size } });
const repo = (over) => ({ id: "me/Story-12B-GGUF", gated: false, downloads: 5, gguf: { total: 12e9, context_length: 8192 }, ...over });

test("LM Studio's models folder is found", (t) => {
  const home = temp(t);
  assert.equal(lmStudioFolder(home), join(home, ".lmstudio", "models"));
  const moved = join(home, "moved");
  mkdirSync(moved);
  writeFileSync(join(home, ".lmstudio-home-pointer"), `${moved}\n`);
  assert.equal(lmStudioFolder(home), join(moved, "models"));
  writeFileSync(join(moved, "settings.json"), JSON.stringify({ downloadsFolder: "D:\\models" }));
  assert.equal(lmStudioFolder(home), "D:\\models");
});

test("only models that write text are offered", () => {
  assert.deepEqual(parseTextModel(repo()), { id: "me/Story-12B-GGUF", author: "me", name: "Story-12B-GGUF", downloads: 5, parameters: 12e9 });
  assert.equal(parseTextModel(repo({ gated: "manual" })), null);
  assert.equal(parseTextModel(repo({ pipeline_tag: "text-to-image" })), null);
  assert.equal(parseTextModel(repo({ gguf: { total: 1 } })), null);
  // The size given is of the part that reads images.
  const vision = repo({ pipeline_tag: "image-text-to-text", gguf: { total: 1 } });
  assert.equal(parseTextModel(vision).parameters, null);
  assert.equal(parseTextModel(vision, true), null);
});

test("a repository's whole models can be chosen", () => {
  const siblings = [sibling("m-Q8_0.gguf", 9), sibling("m-Q4_K_M.gguf", 5), sibling("m-Q2_K.gguf", 2), sibling("mmproj-m-f16.gguf"), sibling("m-00001-of-00002.gguf"), sibling("m.imatrix.gguf"), { rfilename: "README.md" }];
  const files = parseFiles({ siblings });
  assert.deepEqual(files.map((f) => f.file), ["m-Q2_K.gguf", "m-Q4_K_M.gguf", "m-Q8_0.gguf"]);
  assert.equal(preferred(files), "m-Q4_K_M.gguf");
  assert.equal(preferred([{ file: "a-Q8_0.gguf", size: 1 }]), "a-Q8_0.gguf");
  assert.deepEqual(labels(files), ["Q2_K", "Q4_K_M", "Q8_0"]);
  assert.deepEqual(labels([{ file: "a-Q4_K_M.gguf" }, { file: "b.Q4_K_M.gguf" }, { file: "sub/c.gguf" }]), ["a-Q4_K_M", "b.Q4_K_M", "c"]);
  assert.ok(hasFile("me/Story", "sub/m.gguf", [{ path: "me\\Story\\m.gguf", size: 1 }]));
  assert.ok(!hasFile("me/Story", "m.gguf", [{ path: "other/Story/m.gguf", size: 1 }]));
});

test("text models are searched, installed, cancelled and uninstalled", async (t) => {
  const home = temp(t);
  let answer = (res) => res.end("new");
  let size = 3;
  let asked;
  const server = createServer((req, res) => {
    const url = new URL(req.url, huggingFace);
    if (url.pathname.includes("/resolve/")) {
      assert.equal(url.pathname, "/me/Story-12B-GGUF/resolve/abc/sub/m-Q4_K_M.gguf");
      return answer(res);
    }
    if (url.pathname === "/api/models/me/Story-12B-GGUF") return res.end(JSON.stringify({ sha: "abc", siblings: [sibling("sub/m-Q4_K_M.gguf", size)] }));
    asked = url.searchParams;
    res.setHeader("link", `<${huggingFace}/api/models?cursor=a%3D>; rel="next"`);
    res.end(JSON.stringify([repo(), repo({ gated: "auto" })]));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const huggingFace = `http://127.0.0.1:${server.address().port}`;
  const trashed = [];
  let onProgress = () => {};
  const trash = async (path) => {
    trashed.push(path);
    rmSync(path);
  };
  const b = backend({ dir: join(home, "own"), home, huggingFace, trash, onProgress: (...args) => onProgress(...args) });
  const models = join(home, ".lmstudio", "models");
  assert.deepEqual([b.text_models().dir, b.text_models().files], [models, []]);
  assert.ok(!existsSync(models));

  const found = await b.search_text_models({ query: "story", size: "max:4B", cursor: "x" });
  assert.deepEqual([found.models.map((m) => m.id), found.cursor], [["me/Story-12B-GGUF"], "a="]);
  assert.deepEqual(["search", "num_parameters", "cursor"].map((k) => asked.get(k)), ["story", "max:4B", "x"]);
  const file = "sub/m-Q4_K_M.gguf";
  assert.deepEqual(await b.text_model_files({ repo: "me/Story-12B-GGUF" }), [{ file, size: 3 }]);

  const install = (over) => b.install_text_model({ repo: "me/Story-12B-GGUF", file, ...over });
  await assert.rejects(install({ repo: "../.." }), /Bad model name/);
  await assert.rejects(install({ repo: "a/../../b" }), /Bad model name/);
  await assert.rejects(install({ file: "a\\b.gguf" }), /Bad file name/);
  await assert.rejects(install({ file: "other.gguf" }), /no longer offers/);
  size = 1e18;
  await assert.rejects(install(), /free space/);
  size = 3;
  answer = (res) => res.end("bad");
  await assert.rejects(install(), /damaged/);
  answer = (res) => res.writeHead(500).end();
  await assert.rejects(install(), /answered 500/);

  answer = (res) => res.writeHead(200, { "content-length": 100 }).write("n");
  onProgress = (key) => {
    assert.equal(key, `text-me/Story-12B-GGUF/${file}`);
    b.cancel_model({ key });
  };
  assert.equal(await install(), false);
  assert.deepEqual(b.text_models().files, []);

  answer = (res) => res.end("new");
  onProgress = () => {};
  assert.equal(await install(), true);
  const path = join("me", "Story-12B-GGUF", "m-Q4_K_M.gguf");
  assert.equal(readFileSync(join(models, path), "utf8"), "new");
  assert.deepEqual(b.text_models().files, [{ path, size: 3 }]);
  await assert.rejects(install(), /already installed/);

  const left = join(models, "me", "x.gguf.launcher-part");
  writeFileSync(left, "");
  b.text_models();
  assert.ok(!existsSync(left));

  await assert.rejects(b.uninstall_text_model({ path: join("..", "settings.json") }), /Not an installed/);
  await b.uninstall_text_model({ path });
  assert.deepEqual(trashed, [join(models, path)]);
});
