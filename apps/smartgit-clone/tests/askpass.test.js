// Checks of the password prompts. Run with `pnpm test`.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { listen, relay } from "../electron/askpass.js";
import { backend } from "../electron/backend.js";

test("the relay gets the answer, and fails on cancel or a wrong token", async (t) => {
  const asked = [];
  const askpass = await listen((id, prompt) => {
    asked.push(prompt);
    askpass.answer(id, prompt.startsWith("Cancel") ? null : `secret for ${prompt}`);
  });
  t.after(askpass.close);
  const value = askpass.env.SMARTGIT_CLONE_ASKPASS;
  assert.equal(await relay(value, "Password for 'https://h': "), "secret for Password for 'https://h': ");
  await assert.rejects(relay(value, "Cancel me"));
  await assert.rejects(relay(`${value.split(" ")[0]} bad`, "Password?"));
  assert.deepEqual(asked, ["Password for 'https://h': ", "Cancel me"]);
});

test("git asks for the username and password through the app", async (t) => {
  const logins = [];
  const server = createServer((req, res) => {
    if (req.headers.authorization) logins.push(Buffer.from(req.headers.authorization.split(" ")[1], "base64").toString());
    res.writeHead(401, { "WWW-Authenticate": 'Basic realm="test"' }).end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const repo = mkdtempSync(join(tmpdir(), "smartgit-clone-"));
  t.after(() => rmSync(repo, { recursive: true, force: true, maxRetries: 5 }));

  const prompts = [];
  const askpass = await listen((id, prompt) => {
    prompts.push(prompt);
    askpass.answer(id, prompt.startsWith("Username") ? "me" : 'p&s "é" $HOME');
  });
  t.after(askpass.close);
  // Git reads its settings from these variables too: no saved password may answer first.
  const env = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "credential.helper", GIT_CONFIG_VALUE_0: "" };
  const b = backend({ askpass: { ...askpass, env: { ...askpass.env, ...env } } });
  execFileSync("git", ["-C", repo, "init", "-q"]);
  execFileSync("git", ["-C", repo, "remote", "add", "origin", `http://127.0.0.1:${server.address().port}/x.git`]);
  await assert.rejects(b.pull({ repo, merge: false }), /Authentication failed/);
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /^Password for 'http:\/\/me@127/);
  assert.deepEqual(logins, ['me:p&s "é" $HOME']);
});
