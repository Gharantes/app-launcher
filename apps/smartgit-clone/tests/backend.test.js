// Checks of the git commands, on temporary repos. Run with `pnpm test`.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { backend, errorText, parseStatus } from "../electron/backend.js";

const b = backend();

// autocrlf would change the files' contents on Windows.
const CONFIG = { "user.name": "t", "user.email": "t@t", "commit.gpgsign": "false", "core.autocrlf": "false" };

function git(repo, ...args) {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_EDITOR: "true" } });
}

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "smartgit-clone-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}

function configure(repo, extra = {}) {
  for (const [key, value] of Object.entries({ ...CONFIG, ...extra })) git(repo, "config", key, value);
}

function tempRepo(t) {
  const repo = tempDir(t);
  git(repo, "init", "-q");
  configure(repo);
  return repo;
}

/** Clone of `from` in a new temporary folder. */
function clone(t, from, extra) {
  const repo = join(tempDir(t), "clone");
  git(from, "clone", "-q", "-c", "core.autocrlf=false", from, repo);
  configure(repo, extra);
  return repo;
}

const write = (repo, name, text) => writeFileSync(join(repo, name), text);
const read = (repo, name) => readFileSync(join(repo, name), "utf8");
const head = (repo, ref = "HEAD") => git(repo, "rev-parse", ref).trim();

/** Writes, stages and commits one file; the text is also the message. */
async function commitFile(repo, name, text, message = text) {
  write(repo, name, text);
  await b.stage({ repo, paths: [name] });
  return b.commit({ repo, message });
}

/** Index and worktree letters per path, as "XY path". */
const states = async (repo) => (await b.status({ repo })).map((f) => `${f.index}${f.worktree} ${f.path}`);

/** Upstream repo with one commit, and a clone of it set to rebase on pull. */
async function upstreamAndClone(t) {
  const up = tempRepo(t);
  write(up, "a.txt", "one\n");
  write(up, "b.txt", "b\n");
  await b.stage({ repo: up, paths: ["a.txt", "b.txt"] });
  await b.commit({ repo: up, message: "base" });
  return { up, down: clone(t, up, { "pull.rebase": "true" }) };
}

describe("backend", { concurrency: 4 }, () => {
  test("status: every kind of entry is read", () => {
    const h = "0".repeat(40);
    const out = [
      `1 A. N... 000000 100644 100644 ${h} ${h} added.txt`,
      `1 .D N... 100644 100644 000000 ${h} ${h} del.txt`,
      `1 MM N... 100644 100644 100644 ${h} ${h} dir/mod file.txt`,
      `2 R. N... 100644 100644 100644 ${h} ${h} R100 new name.txt`,
      "old name.txt",
      `u UU N... 100644 100644 100644 100644 ${h} ${h} ${h} conf.txt`,
      "? untracked file.txt",
      "",
    ].join("\0");
    const file = (path, old_path, index, worktree) => ({ path, old_path, index, worktree });
    assert.deepEqual(parseStatus(out), [
      file("added.txt", null, "A", "."),
      file("del.txt", null, ".", "D"),
      file("dir/mod file.txt", null, "M", "M"),
      file("new name.txt", "old name.txt", "R", "."),
      file("conf.txt", null, "U", "U"),
      file("untracked file.txt", null, "?", "?"),
    ]);
    assert.deepEqual(parseStatus(""), []);
  });

  test("the diff of an untracked file is all added", async (t) => {
    const repo = tempRepo(t);
    write(repo, "new file.txt", "one\ntwo\n");
    const diff = await b.file_diff({ repo, path: "new file.txt", oldPath: null, staged: false, untracked: true });
    assert.match(diff, /new file mode/);
    assert.match(diff, /\+one\n\+two\n/);
  });

  test("stage and unstage, before and after the first commit", async (t) => {
    const repo = tempRepo(t);
    const paths = ["a[b].txt"];
    write(repo, "a[b].txt", "one\n");
    write(repo, "ab.txt", "other\n");

    // No HEAD yet; the pattern must not match ab.txt.
    await b.stage({ repo, paths });
    assert.deepEqual(await states(repo), ["A. a[b].txt", "?? ab.txt"]);
    await b.unstage({ repo, paths });
    assert.deepEqual(await states(repo), ["?? a[b].txt", "?? ab.txt"]);

    await b.stage({ repo, paths });
    await b.commit({ repo, message: "base" });
    write(repo, "a[b].txt", "two\n");
    await b.stage({ repo, paths });
    assert.deepEqual(await states(repo), ["M. a[b].txt", "?? ab.txt"]);
    await b.unstage({ repo, paths });
    assert.deepEqual(await states(repo), [".M a[b].txt", "?? ab.txt"]);

    // A staged rename is undone by unstaging both paths.
    git(repo, "checkout", "-q", "--", ".");
    git(repo, "--literal-pathspecs", "mv", "a[b].txt", "c.txt");
    assert.deepEqual(await states(repo), ["R. c.txt", "?? ab.txt"]);
    await b.unstage({ repo, paths: ["c.txt", "a[b].txt"] });
    assert.deepEqual(await states(repo), [".D a[b].txt", "?? ab.txt", "?? c.txt"]);
  });

  test("commit uses the message as given, returns hook output, and fails with nothing staged", async (t) => {
    const repo = tempRepo(t);
    write(repo, "a.txt", "one\n");
    await assert.rejects(b.commit({ repo, message: "x" }), (e) => e.message !== "");
    await b.stage({ repo, paths: ["a.txt"] });
    const message = 'Subject with "quotes", $HOME and é\n\nBody line';
    writeFileSync(join(repo, ".git/hooks/pre-commit"), "#!/bin/sh\necho hook says hi >&2\n", { mode: 0o755 });
    const [summary, output] = await b.commit({ repo, message });
    assert.match(summary, /Subject with/);
    assert.equal(output, "hook says hi");
    assert.equal(git(repo, "log", "-1", "--format=%B").trimEnd(), message);
  });

  test("log lists commits with parents and refs", async (t) => {
    const repo = tempRepo(t);
    await commitFile(repo, "a.txt", "one\n", "first é");
    await commitFile(repo, "a.txt", "two\n", "second");
    git(repo, "tag", "v1");
    const [second, first] = await b.log({ repo });
    assert.deepEqual([first.subject, first.parents, first.author], ["first é", [], "t"]);
    assert.deepEqual([second.subject, second.parents], ["second", [first.sha]]);
    assert.ok(second.refs.includes("tag: v1") && second.time > 0);
    assert.match(await b.show({ repo, sha: second.sha }), /a\.txt \| 2 \+-/);
  });

  test("branches marks only the current one", async (t) => {
    const repo = tempRepo(t);
    await commitFile(repo, "a.txt", "one\n");
    git(repo, "switch", "-qc", "feature");
    git(repo, "tag", "v1");
    const current = (await b.branches({ repo })).filter((x) => x.current);
    assert.deepEqual(current.map((x) => [x.kind, x.name]), [["heads", "feature"]]);
  });

  test("create a branch with and without checkout", async (t) => {
    const repo = tempRepo(t);
    await commitFile(repo, "a.txt", "one\n");
    const start = await b.head_branch({ repo });
    await b.create_branch({ repo, name: "feat", start: "HEAD", checkout: false });
    await b.create_branch({ repo, name: "feat2", start: head(repo), checkout: true });
    await assert.rejects(b.create_branch({ repo, name: "bad name", start: "HEAD", checkout: false }), (e) => e.message !== "");
    // Without --end-of-options this would run `git branch -d feat` and delete feat.
    await assert.rejects(b.create_branch({ repo, name: "-d", start: "feat", checkout: false }));
    const names = (await b.branches({ repo })).map((x) => [x.name, x.current]);
    assert.deepEqual(names.sort(), [["feat", false], ["feat2", true], [start, false]].sort());
  });

  test("switch to a branch, and fail for one that does not exist", async (t) => {
    const repo = tempRepo(t);
    await commitFile(repo, "a.txt", "one\n");
    await b.create_branch({ repo, name: "feat", start: "HEAD", checkout: false });
    await b.switch_branch({ repo, name: "feat" });
    assert.equal(await b.head_branch({ repo }), "feat");
    await assert.rejects(b.switch_branch({ repo, name: "nope" }), (e) => e.message !== "");
  });

  test("check out a remote branch: local, fast-forward, create, overwrite and detached", async (t) => {
    const repo = tempRepo(t);
    await commitFile(repo, "a.txt", "one\n");
    const main = await b.head_branch({ repo });
    await b.create_branch({ repo, name: "dev", start: "HEAD", checkout: false });
    await commitFile(repo, "a.txt", "two\n");
    git(repo, "remote", "add", "origin", "/nonexistent");
    git(repo, "update-ref", "refs/remotes/origin/dev", "HEAD");
    const remoteSha = head(repo);
    const checkout = (action, name, track = false) => b.checkout_remote({ repo, remote: "origin/dev", action, name, track });
    const now = async () => [await b.head_branch({ repo }), head(repo) === remoteSha];
    const upstream = (name) => git(repo, "rev-parse", "--abbrev-ref", `${name}@{upstream}`).trim();

    assert.deepEqual(await b.ahead_behind({ repo, local: "dev", remote: "origin/dev" }), [0, 1]);
    await checkout("local", "dev");
    assert.deepEqual(await now(), ["dev", false]);
    await b.switch_branch({ repo, name: main });
    await checkout("fastForward", "dev");
    assert.deepEqual(await now(), ["dev", true]);
    await checkout("create", "dev2", true);
    assert.equal(upstream("dev2"), "origin/dev");
    await checkout("create", "dev3");
    assert.throws(() => upstream("dev3"));
    await assert.rejects(checkout("create", "dev3"));
    await b.create_branch({ repo, name: "stale", start: "HEAD~1", checkout: false });
    await checkout("overwrite", "stale", true);
    assert.deepEqual(await now(), ["stale", true]);
    assert.equal(upstream("stale"), "origin/dev");
    await checkout("detached", "");
    assert.deepEqual(await now(), ["", true]);
    await commitFile(repo, "a.txt", "three\n");
    await b.create_branch({ repo, name: "ahead", start: "HEAD", checkout: false });
    assert.deepEqual(await b.ahead_behind({ repo, local: "ahead", remote: "origin/dev" }), [1, 0]);
  });

  test("a switch blocked by local changes keeps the branch and the changes", async (t) => {
    const repo = tempRepo(t);
    await commitFile(repo, "a.txt", "one\n");
    const start = await b.head_branch({ repo });
    await b.create_branch({ repo, name: "other", start: "HEAD", checkout: true });
    await commitFile(repo, "a.txt", "two\n");
    write(repo, "a.txt", "local edit\n");
    await assert.rejects(b.switch_branch({ repo, name: start }), (e) => e.message !== "");
    assert.equal(await b.head_branch({ repo }), "other");
    assert.equal(read(repo, "a.txt"), "local edit\n");
    assert.equal(git(repo, "stash", "list"), "");
  });

  test("pull rebases and keeps local changes", async (t) => {
    const { up, down } = await upstreamAndClone(t);
    await commitFile(up, "a.txt", "one\ntwo\n", "upstream");
    await commitFile(down, "b.txt", "b2\n", "local");
    write(down, "b.txt", "b3 uncommitted\n");
    git(down, "fetch", "-q");
    const counts = async () => (await b.branches({ repo: down })).filter((x) => x.current).map((x) => [x.ahead, x.behind]);
    assert.deepEqual(await counts(), [[1, 1]]);
    await b.pull({ repo: down, merge: false });
    assert.deepEqual(await counts(), [[1, 0]]);
    assert.equal(git(down, "log", "--format=%s"), "local\nupstream\nbase\n");
    assert.equal(read(down, "b.txt"), "b3 uncommitted\n");
    assert.deepEqual(await states(down), [".M b.txt"]);
  });

  test("a local merge commit is reported only when pull would rebase it", async (t) => {
    const { up, down } = await upstreamAndClone(t);
    await commitFile(up, "a.txt", "one\nupstream\n", "upstream");
    const main = await b.head_branch({ repo: down });
    assert.equal(await b.pull_merge_commit({ repo: down }), null);
    await b.create_branch({ repo: down, name: "side", start: "HEAD", checkout: true });
    await commitFile(down, "b.txt", "side\n");
    await b.switch_branch({ repo: down, name: main });
    git(down, "merge", "-q", "--no-ff", "--no-edit", "side");
    assert.equal(await b.pull_merge_commit({ repo: down }), git(down, "rev-parse", "--short", "HEAD").trim());
    git(down, "config", "pull.rebase", "merges");
    assert.equal(await b.pull_merge_commit({ repo: down }), null);
    git(down, "config", `branch.${main}.rebase`, "false");
    assert.equal(await b.pull_merge_commit({ repo: down }), null);
    await b.pull({ repo: down, merge: true });
    assert.equal(git(down, "log", "-1", "--format=%P").trim().split(" ").length, 2);
  });

  test("a pull blocked by an untracked file works after stashing it", async (t) => {
    const { up, down } = await upstreamAndClone(t);
    await commitFile(up, "new.txt", "from upstream\n", "add new");
    write(down, "new.txt", "mine\n");
    write(down, "other.txt", "keep\n");
    await assert.rejects(b.pull({ repo: down, merge: false }));
    const paths = await b.blocking_untracked({ repo: down });
    assert.deepEqual(paths, ["new.txt"]);
    await b.stash_untracked({ repo: down, paths });
    await b.pull({ repo: down, merge: false });
    assert.equal(read(down, "new.txt"), "from upstream\n");
    assert.deepEqual(await states(down), ["?? other.txt"]);
    assert.equal(git(down, "stash", "list").trim().split("\n").length, 1);
    assert.equal(git(down, "show", "stash@{0}^3:new.txt"), "mine\n");
  });

  test("a pull conflict is reported without progress lines, and shows in the status", async (t) => {
    const { up, down } = await upstreamAndClone(t);
    await commitFile(up, "a.txt", "upstream\n");
    await commitFile(down, "a.txt", "local\n");
    const reported = [];
    const pull = backend({ progress: (line) => reported.push(line) }).pull({ repo: down, merge: false });
    await assert.rejects(pull, (e) => e.message !== "" && !e.message.includes("% ("));
    assert.ok(reported.some((line) => line.includes("% (")), "no progress reported");
    assert.deepEqual(await states(down), ["UU a.txt"]);
  });

  test("a cherry-pick continues, a revert aborts, and `git am` is not a rebase", async (t) => {
    const repo = tempRepo(t);
    await commitFile(repo, "a.txt", "base\n", "base");
    git(repo, "switch", "-q", "-c", "other");
    await commitFile(repo, "a.txt", "other\n", "other");
    git(repo, "switch", "-q", "-");
    await commitFile(repo, "a.txt", "main\n", "main");

    git(repo, "format-patch", "-1", "-o", ".git", "other");
    assert.throws(() => git(repo, "am", "-q", ".git/0001-other.patch"));
    assert.ok(existsSync(join(repo, ".git/rebase-apply")));
    assert.equal(await b.repo_state({ repo }), "");
    git(repo, "am", "--abort");
    assert.throws(() => git(repo, "cherry-pick", "other"));
    assert.equal(await b.repo_state({ repo }), "cherry-picking");
    write(repo, "a.txt", "both\n");
    await b.stage({ repo, paths: ["a.txt"] });
    await b.finish_operation({ repo, abort: false });
    assert.equal(await b.repo_state({ repo }), "");
    assert.equal(git(repo, "log", "-1", "--format=%s"), "other\n");
    assert.throws(() => git(repo, "revert", "--no-edit", "HEAD~1"));
    assert.equal(await b.repo_state({ repo }), "reverting");
    await b.finish_operation({ repo, abort: true });
    assert.equal(await b.repo_state({ repo }), "");
    assert.equal(read(repo, "a.txt"), "both\n");
  });

  test("a conflicted rebase continues and a conflicted merge aborts", async (t) => {
    const { up, down } = await upstreamAndClone(t);
    const repo = down;
    await commitFile(up, "a.txt", "upstream\n", "upstream");
    await commitFile(repo, "a.txt", "local\n", "local");
    const before = head(repo);

    assert.equal(await b.repo_state({ repo }), "");
    await assert.rejects(b.pull({ repo, merge: false }));
    assert.equal(await b.repo_state({ repo }), "rebasing");
    await assert.rejects(b.finish_operation({ repo, abort: false }));
    write(repo, "a.txt", "both\n");
    await b.stage({ repo, paths: ["a.txt"] });
    await b.finish_operation({ repo, abort: false });
    assert.equal(await b.repo_state({ repo }), "");
    assert.equal(git(repo, "log", "--format=%s"), "local\nupstream\nbase\n");

    git(repo, "reset", "-q", "--hard", before);
    await assert.rejects(b.pull({ repo, merge: true }));
    assert.equal(await b.repo_state({ repo }), "merging");
    await b.finish_operation({ repo, abort: true });
    assert.equal(await b.repo_state({ repo }), "");
    assert.equal(read(repo, "a.txt"), "local\n");
    await assert.rejects(b.finish_operation({ repo, abort: true }));
  });

  test("an error keeps what follows the last progress line", () => {
    const seg = (text, overwritten) => ({ text, overwritten });
    const segments = [
      seg("remote: Counting objects: 50% (1/2)", true),
      seg("remote: Total 2 (delta 0)", false),
      seg("Unpacking objects: 100% (2/2), done.", false),
      seg("error: could not apply 1a2b3c", false),
      seg("hint: Resolve all conflicts", false),
    ];
    const error = "error: could not apply 1a2b3c\nhint: Resolve all conflicts";
    assert.equal(errorText(segments), error);
    assert.equal(errorText(segments.slice(3)), error);
    assert.equal(errorText(segments.slice(0, 3)), "");
  });

  test("Stop ends a push without waiting for what its hook started", async (t) => {
    const { down } = await upstreamAndClone(t);
    writeFileSync(join(down, ".git/hooks/pre-push"), "#!/bin/sh\ncd /\necho waiting >&2\nsleep 15\n", { mode: 0o755 });
    let waiting;
    const hookRuns = new Promise((resolve) => (waiting = resolve));
    const own = backend({ progress: waiting });
    const push = assert.rejects(own.push({ repo: down, remote: null }), { message: "Stopped" });
    await Promise.race([hookRuns, sleep(8000, null, { ref: false })]);
    const stopped = Date.now();
    await own.stop_remote({ repo: down });
    await push;
    assert.ok(Date.now() - stopped < 8000, "waited for the hook");
    await own.stop_remote({ repo: down }); // nothing is running
  });

  test("stashes: list, show, apply and drop", async (t) => {
    const repo = tempRepo(t);
    await commitFile(repo, "a.txt", "one\n", "base");
    write(repo, "a.txt", "staged\n");
    await b.stage({ repo, paths: ["a.txt"] });
    git(repo, "stash", "push", "-q", "-m", "first");
    write(repo, "a.txt", "two\n");
    write(repo, "new.txt", "new\n");
    git(repo, "stash", "push", "-q", "--include-untracked", "-m", "second");

    const list = await b.stashes({ repo });
    assert.equal(list.length, 2);
    assert.equal(list[0].name, "stash@{0}");
    assert.ok(list[0].message.endsWith(": second"), list[0].message);
    assert.equal(list[1].untracked, null);
    const paths = async (sha) => (await b.commit_files({ repo, sha })).map((f) => f.path);
    assert.deepEqual(await paths(list[0].sha), ["a.txt"]);
    assert.deepEqual(await paths(list[0].untracked), ["new.txt"]);
    assert.match(await b.commit_diff({ repo, sha: list[0].untracked, path: "new.txt", oldPath: null }), /\+new/);
    await assert.rejects(b.drop_stash({ repo, name: "stash@{0}", sha: list[1].sha }));
    await b.apply_stash({ repo, name: list[0].name, sha: list[0].sha, index: false, drop: true });
    assert.deepEqual([read(repo, "a.txt"), read(repo, "new.txt")], ["two\n", "new\n"]);
    assert.equal((await b.stashes({ repo })).length, 1);

    git(repo, "stash", "push", "-q", "--include-untracked");
    const { name, sha } = (await b.stashes({ repo })).find((s) => s.message.endsWith("first"));
    await b.apply_stash({ repo, name, sha, index: true, drop: false });
    assert.deepEqual(await states(repo), ["M. a.txt"]);
    await b.drop_stash({ repo, name, sha });
    assert.equal((await b.stashes({ repo })).length, 1);
  });

  test("push to the upstream, to a new branch, and rejected", async (t) => {
    const up = tempRepo(t);
    await commitFile(up, "a.txt", "one\n", "base");
    const bare = join(tempDir(t), "bare");
    git(up, "clone", "-q", "--bare", up, bare);
    const me = clone(t, bare);
    const other = clone(t, bare);
    const main = await b.head_branch({ repo: me });

    await commitFile(me, "a.txt", "mine\n", "mine");
    await b.push({ repo: me, remote: null });
    await b.create_branch({ repo: me, name: "feat", start: "HEAD", checkout: true });
    await commitFile(me, "a.txt", "feat\n", "feat");
    await assert.rejects(b.push({ repo: me, remote: null }), (e) => e.message !== "");
    await b.push({ repo: me, remote: "origin" });
    assert.equal((await b.branches({ repo: me })).find((x) => x.name === "feat").upstream, "origin/feat");
    await b.pull({ repo: other, merge: false });
    await commitFile(other, "a.txt", "theirs\n", "theirs");
    await b.push({ repo: other, remote: null });
    await b.switch_branch({ repo: me, name: main });
    await commitFile(me, "a.txt", "mine again\n", "mine again");
    await assert.rejects(b.push({ repo: me, remote: null }), (e) => e.message !== "");
    assert.deepEqual(await b.remotes({ repo: me }), ["origin"]);
    assert.match(git(bare, "for-each-ref", "--format=%(refname:short) %(subject)", "refs/heads"), /feat feat/);
  });

  test("commit files and diffs cover a rename, the root and a merge", async (t) => {
    const repo = tempRepo(t);
    write(repo, "a.txt", "a\nb\nc\nd\n");
    write(repo, "del.txt", "x\n");
    await b.stage({ repo, paths: ["a.txt", "del.txt"] });
    await b.commit({ repo, message: "root" });
    const root = head(repo);
    await b.create_branch({ repo, name: "side", start: "HEAD", checkout: true });
    await commitFile(repo, "side.txt", "s\n");
    git(repo, "switch", "-q", "-");
    git(repo, "mv", "a.txt", "b.txt");
    write(repo, "b.txt", "a\nb\nc\nd\ny\n");
    write(repo, "new.txt", "n\n");
    rmSync(join(repo, "del.txt"));
    await b.stage({ repo, paths: ["b.txt", "new.txt", "del.txt"] });
    await b.commit({ repo, message: "change" });
    const change = head(repo);
    git(repo, "merge", "-q", "--no-edit", "side");
    const merge = head(repo);

    const letters = async (sha) => (await b.commit_files({ repo, sha })).map((f) => [f.index, f.old_path, f.path]);
    assert.deepEqual(await letters(root), [["A", null, "a.txt"], ["A", null, "del.txt"]]);
    assert.deepEqual(await letters(change), [["R", "a.txt", "b.txt"], ["D", null, "del.txt"], ["A", null, "new.txt"]]);
    assert.deepEqual(await letters(merge), [["A", null, "side.txt"]]);
    const rename = await b.commit_diff({ repo, sha: change, path: "b.txt", oldPath: "a.txt" });
    assert.ok(rename.includes("rename from a.txt") && rename.includes("+y"));
    assert.match(await b.commit_diff({ repo, sha: merge, path: "side.txt", oldPath: null }), /\+s/);
    await assert.rejects(b.commit_files({ repo, sha: "--all" }), /invalid commit id/);
  });
});
