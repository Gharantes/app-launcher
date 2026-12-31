import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

/** Writes the answer to a download to `to`, and checks its hash. */
export async function saveChecked(res, to, { algorithm, encoding, expected, onProgress, signal }) {
  const total = Number(res.headers.get("content-length"));
  const hash = createHash(algorithm);
  let done = 0;
  let shown = 0;
  await pipeline(
    Readable.fromWeb(res.body),
    async function* (chunks) {
      for await (const chunk of chunks) {
        hash.update(chunk);
        done += chunk.length;
        // A model comes in too many chunks to report each one.
        if (total && done / total - shown >= 0.001) onProgress((shown = done / total));
        yield chunk;
      }
    },
    createWriteStream(to),
    { signal },
  );
  if (hash.digest(encoding) !== expected) throw new Error("The download is damaged. Try again.");
}
