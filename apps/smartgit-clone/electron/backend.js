// The commands the page calls. Each runs the `git` command line; errors carry git's own message.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

// shortcut: log is capped at this many commits, add paging when big repos feel incomplete.
const LOG_LIMIT = "5000";

/** The stderr lines that explain a failure: those after git's last progress line
 * (one it overwrote with `\r`, or a percentage like "100% (3/3), done."). */
export function errorText(segments) {
  const last = segments.findLastIndex(({ text, overwritten }) => overwritten || text.includes("% ("));
  return segments.slice(last + 1).map(({ text }) => text).join("\n");
}

/** Parses `git status --porcelain=v2 -z` output. `index` is HEAD vs index, `worktree` is index vs
 * working tree; `old_path` is the path before a rename or copy. */
export function parseStatus(out) {
  // Fields before the path: ordinary 8, rename/copy 9, unmerged 10.
  const beforePath = { 1: 8, 2: 9, u: 10, "?": 1 };
  const records = out.split("\0");
  const files = [];
  for (let i = 0; i < records.length; i++) {
    const count = beforePath[records[i][0]];
    if (!count) continue;
    const fields = records[i].split(" ");
    if (fields.length <= count) continue;
    const [index, worktree] = count === 1 ? "??" : fields[1];
    files.push({ path: fields.slice(count).join(" "), old_path: count === 9 ? (records[++i] ?? "") : null, index, worktree });
  }
  return files;
}

/** Parses `--name-status -z` output: a status, then one path, or old and new path for R and C. */
function parseNameStatus(out) {
  const tokens = out.split("\0");
  const files = [];
  for (let i = 0; i + 1 < tokens.length; ) {
    const index = tokens[i++][0];
    if (!index) continue;
    const old_path = index === "R" || index === "C" ? tokens[i++] : null;
    files.push({ path: tokens[i++] ?? "", old_path, index, worktree: "." });
  }
  return files;
}

const lines = (out) => out.split("\n").filter(Boolean);

/** Reads "<ahead>\t<behind>". */
const parseCounts = (out) => out.trim().split(/\s+/).map(Number);

/** Only accepts an object id, so the value can never be read as a git option. */
function checkSha(sha) {
  if (!/^[0-9a-f]+$/i.test(sha)) throw new Error(`invalid commit id: ${sha}`);
}

/**
 * The commands, by name. `progress` gets each line git reports during a pull or push;
 * `askpass` is what `listen` in askpass.js returned.
 */
export function backend({ progress = () => {}, askpass } = {}) {
  /** Running pull or push per repo: its process, and whether Stop was pressed. */
  const running = new Map();

  /** Starts `git -C <repo> <args>` with the environment every git run gets. */
  function start(repo, args, options) {
    return spawn("git", ["-C", repo, "-c", "core.quotepath=off", "--no-pager", ...args], {
      windowsHide: true,
      ...options,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: "0", // fail instead of waiting for a username/password nobody can type
        GIT_EDITOR: "true", // keep the default message instead of opening an editor nobody can see
        ...askpass?.env,
      },
    });
  }

  /** Waits for `child` to end; returns its exit code and its whole stdout. */
  function finished(child) {
    const out = [];
    child.stdout.on("data", (chunk) => out.push(chunk));
    return new Promise((resolve, reject) => {
      child.on("error", (e) => reject(new Error(`could not run git: ${e.message}`)));
      child.on("close", (code) => resolve({ code, stdout: Buffer.concat(out).toString() }));
    });
  }

  /** Runs git with `input` on stdin; returns stdout and stderr (hook output, warnings).
   * Any exit code in `ok` counts as success. */
  async function gitBoth(repo, args, { input, ok = [0] } = {}) {
    const child = start(repo, args, { stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
    child.stdin?.on("error", () => {}); // git ended without reading it all; its exit code says why
    child.stdin?.end(input);
    const err = [];
    child.stderr.on("data", (chunk) => err.push(chunk));
    const { code, stdout } = await finished(child);
    const stderr = Buffer.concat(err).toString();
    // Some failures, like `commit` with nothing staged, explain themselves on stdout.
    if (!ok.includes(code)) throw new Error((stderr || stdout).trim());
    return [stdout, stderr.trim()];
  }

  const git = async (repo, args, options) => (await gitBoth(repo, args, options))[0];

  /** Like `git`, but reports each line git writes to stderr, and can be stopped with `stop_remote`. */
  async function gitProgress(repo, args) {
    // Own process group (on Windows, taskkill follows the tree), so Stop also ends the fetch, ssh
    // and askpass processes git starts.
    const child = start(repo, args, { stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
    const run = { child, stopped: false };
    running.set(repo, run);
    const segments = [];
    let rest = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      const parts = (rest + chunk).split(/([\r\n])/);
      rest = parts.pop();
      for (let i = 0; i < parts.length; i += 2) {
        const text = parts[i].trim();
        if (!text) continue;
        progress(text);
        segments.push({ text, overwritten: parts[i + 1] === "\r" });
      }
    });
    try {
      const { code, stdout } = await finished(child);
      if (code === 0) return stdout;
      if (run.stopped) throw new Error("Stopped");
      if (rest.trim()) segments.push({ text: rest.trim(), overwritten: false });
      throw new Error(errorText(segments) || stdout.trim());
    } finally {
      if (running.get(repo) === run) running.delete(repo);
    }
  }

  /** Checks that stash `name` is still commit `sha`, so a changed stash list never hits the wrong one. */
  async function checkStash(repo, name, sha) {
    const current = await git(repo, ["rev-parse", "--verify", "--quiet", "--end-of-options", name], { ok: [0, 1] });
    if (!name.startsWith("stash@{") || current.trim() !== sha) {
      throw new Error("The stash list has changed; look at it again and retry");
    }
  }

  const commands = {
    /** Returns the repository's top-level directory. */
    open_repo: async ({ path }) => (await git(path, ["rev-parse", "--show-toplevel"])).trim(),

    /** Branches and tags. `current` is the branch HEAD points to; `ahead` and `behind` compare it
     * with its `upstream`, and are 0 for other branches. */
    async branches({ repo }) {
      const format =
        "--format=%(refname)%00%(refname:short)%00%(if)%(*objectname)%(then)%(*objectname)%(else)%(objectname)%(end)%00%(HEAD)%00%(upstream:short)";
      const out = await git(repo, ["for-each-ref", format, "refs/heads", "refs/remotes", "refs/tags"]);
      const list = lines(out)
        .map((line) => line.split("\0"))
        .filter(([full]) => !full.endsWith("/HEAD"))
        .map(([full, name, sha, head, upstream]) => ({
          name,
          kind: full.split("/")[1],
          sha,
          current: head === "*",
          upstream,
          ahead: 0,
          behind: 0,
        }));
      const current = list.find((b) => b.current && b.upstream);
      if (current) {
        // Fails if the upstream branch is gone, leaving 0 and 0.
        const counts = await git(repo, ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"]).catch(() => "0 0");
        [current.ahead, current.behind] = parseCounts(counts);
      }
      return list;
    },

    async log({ repo }) {
      const format = "--format=%H%x00%P%x00%an%x00%at%x00%D%x00%s";
      const out = await git(repo, ["log", "--exclude=refs/stash", "--all", "--date-order", "-n", LOG_LIMIT, format]);
      return lines(out).map((line) => {
        const [sha, parents, author, time, refs, subject] = line.split("\0");
        return { sha, parents: parents.split(" ").filter(Boolean), author, time: Number(time), subject, refs: refs.split(", ").filter(Boolean) };
      });
    },

    /** The commit header and stat as plain text. */
    async show({ repo, sha }) {
      checkSha(sha);
      return git(repo, ["show", "--no-color", "--format=fuller", "--stat", "--diff-merges=first-parent", sha]);
    },

    /** Files a commit changed (a merge: vs. its first parent), with the change letter in `index`. */
    async commit_files({ repo, sha }) {
      checkSha(sha);
      const args = ["diff-tree", "-r", "-z", "-M", "--root", "--no-commit-id", "--name-status", "--diff-merges=first-parent", sha];
      return parseNameStatus(await git(repo, args));
    },

    /** Diff of one file in a commit (a merge: vs. its first parent); `oldPath` keeps a rename whole. */
    async commit_diff({ repo, sha, path, oldPath }) {
      checkSha(sha);
      const args = ["--literal-pathspecs", "show", "--format=", "--no-color", "--no-ext-diff", "-M", "--diff-merges=first-parent", sha, "--", path];
      return git(repo, oldPath ? [...args, oldPath] : args);
    },

    /** Lists changed, staged, untracked and conflicted files. */
    status: async ({ repo }) => parseStatus(await git(repo, ["status", "--porcelain=v2", "-z", "--untracked-files=all"])),

    /** Diff of one file: HEAD vs index when `staged`, else index vs working tree.
     * `oldPath` lets a staged rename show as a rename; an untracked file shows as all added. */
    file_diff({ repo, path, oldPath, staged, untracked }) {
      if (untracked) {
        // --no-index exits 1 when the files differ.
        return git(repo, ["diff", "--no-color", "--no-ext-diff", "--no-index", "--", "/dev/null", path], { ok: [0, 1] });
      }
      // Literal pathspecs: names like `*.txt` or `:x` mean that exact file.
      const args = ["--literal-pathspecs", "diff", "--no-color", "--no-ext-diff", ...(staged ? ["--cached", "-M"] : []), "--", path];
      return git(repo, oldPath ? [...args, oldPath] : args);
    },

    /** Stages files: changes, new files and deletions. */
    async stage({ repo, paths }) {
      await git(repo, ["--literal-pathspecs", "add", "--", ...paths]);
    },

    /** Unstages files, keeping their working tree changes. */
    async unstage({ repo, paths }) {
      // Before the first commit there is no HEAD to restore from, so drop the files from the index.
      const born = await git(repo, ["rev-parse", "--verify", "-q", "HEAD"]).catch(() => "");
      const args = born ? ["restore", "--staged"] : ["rm", "--cached", "-q"];
      await git(repo, ["--literal-pathspecs", ...args, "--", ...paths]);
    },

    /** Commits the staged changes; returns git's summary and what hooks or git printed on stderr. */
    commit: ({ repo, message }) => gitBoth(repo, ["commit", "-F", "-"], { input: message }),

    /** Creates branch `name` at `start` (a commit or ref); with `checkout`, also switches to it.
     * Git itself rejects invalid names, with its own message. */
    async create_branch({ repo, name, start, checkout }) {
      // --end-of-options: a name like `-d` is never read as an option.
      await git(repo, checkout ? ["switch", "-c", name, "--end-of-options", start] : ["branch", "--end-of-options", name, start]);
    },

    /** Switches to local branch `name`. */
    async switch_branch({ repo, name }) {
      await git(repo, ["switch", "--end-of-options", name]);
    },

    /** Checks out remote branch `remote` (`origin/dev`) as the Check Out dialog chose:
     * `local` switches to local branch `name`, `fastForward` also fast-forwards it to `remote`,
     * `create` makes local branch `name` there (tracking `remote` if `track`), `overwrite` does the
     * same over an existing branch `name`, `detached` checks out the commit without a branch. */
    async checkout_remote({ repo, remote, action, name, track }) {
      const target = `refs/remotes/${remote}`;
      switch (action) {
        case "local":
          return commands.switch_branch({ repo, name });
        case "fastForward":
          await commands.switch_branch({ repo, name });
          await git(repo, ["merge", "--ff-only", "--end-of-options", target]);
          return;
        case "create":
        case "overwrite":
          await git(repo, ["switch", track ? "--track" : "--no-track", action === "create" ? "-c" : "-C", name, "--end-of-options", target]);
          return;
        case "detached":
          await git(repo, ["switch", "--detach", "--end-of-options", target]);
          return;
        default:
          throw new Error(`unknown checkout action: ${action}`);
      }
    },

    /** Commits local branch `local` has that remote branch `remote` lacks, and the reverse. */
    ahead_behind: async ({ repo, local, remote }) =>
      parseCounts(await git(repo, ["rev-list", "--left-right", "--count", `refs/heads/${local}...refs/remotes/${remote}`])),

    /** Current branch name, or empty when HEAD is detached. */
    head_branch: async ({ repo }) => (await git(repo, ["branch", "--show-current"])).trim(),

    /** Pulls like SmartGit: fetch all remotes, then merge or rebase as git config says
     * (`pull.rebase`), stashing local changes around it; `merge` merges even if config says rebase.
     * Returns git's output. */
    pull: ({ repo, merge }) => gitProgress(repo, ["pull", "--progress", "--all", "--autostash", ...(merge ? ["--no-rebase"] : [])]),

    /** Untracked files that the upstream branch has too, so they block a pull (checked after it fetched). */
    async blocking_untracked({ repo }) {
      const untracked = await git(repo, ["ls-files", "-z", "--others", "--exclude-standard"]);
      // Exit 128: no upstream, so nothing can block.
      const upstream = await git(repo, ["ls-tree", "-r", "-z", "--name-only", "@{upstream}"], { ok: [0, 128] });
      const incoming = new Set(upstream.split("\0"));
      return untracked.split("\0").filter((p) => p && incoming.has(p));
    },

    /** Saves untracked `paths` to a stash and removes them from the working tree. */
    async stash_untracked({ repo, paths }) {
      await git(repo, ["--literal-pathspecs", "stash", "push", "--include-untracked", "-m", "Untracked files before Pull", "--", ...paths]);
    },

    /** When a pull would rebase (per git config) and the local commits to rebase include a merge
     * commit, returns its short id; SmartGit then asks whether to merge instead. */
    async pull_merge_commit({ repo }) {
      const branch = await commands.head_branch({ repo });
      const setting = async (key) => (await git(repo, ["config", "--type=bool-or-str", "--get", key], { ok: [0, 1] })).trim();
      const rebase = (await setting(`branch.${branch}.rebase`)) || (await setting("pull.rebase"));
      // `merges` keeps merge commits when rebasing; plain and interactive rebases flatten them.
      if (!branch || !["true", "interactive", "i"].includes(rebase)) return null;
      // Exit 128: no upstream, so nothing to rebase onto.
      const out = await git(repo, ["rev-list", "--merges", "--max-count=1", "--abbrev-commit", "@{upstream}..HEAD"], { ok: [0, 128] });
      return out.trim() || null;
    },

    /** "rebasing", "merging", "cherry-picking" or "reverting" while one waits for conflicts to be resolved, else empty. */
    async repo_state({ repo }) {
      const dir = (await git(repo, ["rev-parse", "--absolute-git-dir"])).trim();
      const has = (name) => existsSync(join(dir, name));
      // `git am` also uses rebase-apply, marked by an `applying` file.
      if (has("rebase-merge") || (has("rebase-apply") && !has("rebase-apply/applying"))) return "rebasing";
      if (has("MERGE_HEAD")) return "merging";
      if (has("CHERRY_PICK_HEAD")) return "cherry-picking";
      if (has("REVERT_HEAD")) return "reverting";
      return "";
    },

    /** Continues the rebase, merge, cherry-pick or revert in progress, or aborts it when `abort`. */
    async finish_operation({ repo, abort }) {
      const names = { rebasing: "rebase", merging: "merge", "cherry-picking": "cherry-pick", reverting: "revert" };
      const operation = names[await commands.repo_state({ repo })];
      if (!operation) throw new Error("No rebase, merge, cherry-pick or revert in progress");
      await git(repo, [operation, abort ? "--abort" : "--continue"]);
    },

    /** Saved stashes, latest first (`stash@{0}`). `untracked` is the commit holding the stashed
     * untracked files, if any. */
    async stashes({ repo }) {
      const out = await git(repo, ["stash", "list", "--format=%gd%x1f%H%x1f%P%x1f%gs"]);
      return lines(out).map((line) => {
        const [name, sha, parents, ...message] = line.split("\x1f");
        return { name, sha, untracked: parents.split(" ")[2] ?? null, message: message.join("\x1f") };
      });
    },

    /** Applies stash `name` (commit `sha`) to the working tree; `index` restores staged changes too,
     * `drop` removes the stash once it applied cleanly. */
    async apply_stash({ repo, name, sha, index, drop }) {
      await checkStash(repo, name, sha);
      await git(repo, ["stash", drop ? "pop" : "apply", ...(index ? ["--index"] : []), name]);
    },

    /** Deletes stash `name` (commit `sha`). */
    async drop_stash({ repo, name, sha }) {
      await checkStash(repo, name, sha);
      await git(repo, ["stash", "drop", name]);
    },

    /** Names of the configured remotes. */
    remotes: async ({ repo }) => lines(await git(repo, ["remote"])),

    /** Pushes the current branch to its upstream; with `remote`, pushes it there under the same
     * name and makes that its upstream. */
    async push({ repo, remote }) {
      await gitProgress(repo, ["push", "--progress", ...(remote ? ["-u", "--end-of-options", remote, "HEAD"] : [])]);
    },

    /** Stops the pull or push running in `repo`. */
    async stop_remote({ repo }) {
      const run = running.get(repo);
      if (!run) return;
      run.stopped = true;
      const { pid } = run.child;
      const [command, args] =
        process.platform === "win32" ? ["taskkill", ["/T", "/F", "/PID", String(pid)]] : ["kill", ["-TERM", "--", `-${pid}`]];
      await new Promise((resolve, reject) =>
        spawn(command, args, { stdio: "ignore", windowsHide: true })
          .on("error", (e) => reject(new Error(`could not stop git: ${e.message}`)))
          .on("close", resolve),
      );
      // taskkill can miss processes a hook started; don't wait for them to let go of git's output.
      run.child.stdout.destroy();
      run.child.stderr.destroy();
    },

    /** Answer to a password prompt; null if cancelled. */
    askpass_answer({ id, answer }) {
      askpass?.answer(id, answer);
    },
  };
  return commands;
}
