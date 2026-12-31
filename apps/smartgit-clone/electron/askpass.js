// Password prompts: git and ssh run askpass.sh as their askpass helper. It runs this file, which
// relays each prompt to the app over a loopback socket.
// shortcut: the OpenSSH that comes with Windows can't run a script, so it can't ask; add a small .exe if it must.
import { randomBytes } from "node:crypto";
import { connect, createServer } from "node:net";
import { fileURLToPath } from "node:url";

const PROMPT_LIMIT = 64 * 1024;

/**
 * Listens for the helper on a loopback port; `ask(id, prompt)` must lead to `answer(id, text)`.
 * `env` holds the variables that make git and ssh ask through the app.
 */
export async function listen(ask) {
  const token = randomBytes(16).toString("hex");
  const pending = new Map();
  let lastId = 0;
  // The helper closes its side after the prompt, and still waits for the reply.
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    let text = "";
    let id;
    socket.setEncoding("utf8");
    socket.on("error", () => {}); // the helper was stopped
    socket.on("close", () => pending.delete(id));
    socket.on("data", (chunk) => {
      text += chunk;
      if (text.length > PROMPT_LIMIT) socket.destroy();
    });
    // The request is "<token>\n<prompt>".
    socket.on("end", () => {
      const split = text.indexOf("\n");
      if (split < 0 || text.slice(0, split) !== token) return socket.end();
      id = ++lastId;
      pending.set(id, socket);
      ask(id, text.slice(split + 1));
    });
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const script = fileURLToPath(new URL("askpass.sh", import.meta.url));
  return {
    env: {
      SMARTGIT_CLONE_ASKPASS: `${server.address().port} ${token}`,
      SMARTGIT_CLONE_NODE: process.execPath,
      SMARTGIT_CLONE_RELAY: fileURLToPath(import.meta.url),
      GIT_ASKPASS: script,
      SSH_ASKPASS: script,
      SSH_ASKPASS_REQUIRE: "force",
    },
    /** Hands the user's answer (null if cancelled) to the helper waiting on prompt `id`. */
    answer(id, text) {
      pending.get(id)?.end(text === null ? "cancel" : `ok\n${text}`);
      pending.delete(id);
    },
    /** Stops listening and cancels the prompts still open. */
    close() {
      server.close();
      for (const socket of pending.values()) socket.end("cancel");
      pending.clear();
    },
  };
}

/** Helper side: sends `prompt` to the app named by `value` and returns the answer; throws if cancelled. */
export async function relay(value, prompt) {
  const [port, token] = value.split(" ");
  const socket = connect(Number(port), "127.0.0.1");
  socket.setEncoding("utf8");
  socket.end(`${token}\n${prompt}`);
  let reply = "";
  for await (const chunk of socket) reply += chunk;
  if (!reply.startsWith("ok\n")) throw new Error("cancelled");
  return reply.slice(3);
}

if (import.meta.main) {
  try {
    console.log(await relay(process.env.SMARTGIT_CLONE_ASKPASS, process.argv[2]));
  } catch {
    process.exitCode = 1;
  }
}
