// The AI settings shared with other apps through app-launcher (see electron/shared.js).
import { inApp, invoke } from "../storage";
import type { AiSettings } from "../types";

const APP = "habit-rpg";

const toShared = (ai: Partial<AiSettings>) => ({
  claude: { via: ai.claudeVia, key: ai.claudeKey },
  apps: { [APP]: { claudeModel: ai.claudeModel, comfyUrl: ai.comfyUrl, launcher: ai.launcher } },
});

/** Kept by other apps too, so shared only once changed here: empty ones would erase theirs. */
const changesOf = (ai: Partial<AiSettings>) => ({
  ...toShared(ai),
  cloudflare: ai.cloudflare,
  apps: { ...toShared(ai).apps, ...(ai.imageServer && { "obsidian-clone": { imageServer: ai.imageServer } }) },
});

/** What other apps and the launcher set, to put over `ai`; null when nothing is shared. */
export async function openShared(ai: AiSettings): Promise<Partial<AiSettings> | null> {
  if (!inApp) return null;
  const shared = await invoke<any>("open_shared", { own: toShared(ai) }).catch((e) => console.error("shared settings failed", e));
  if (!shared) return null;
  const own = shared.apps?.[APP];
  const server = shared.apps?.["obsidian-clone"]?.imageServer;
  const text = (v: unknown, or: string) => (typeof v === "string" ? v : or);
  return {
    claudeVia: shared.claude?.via === "api" ? "api" : "code",
    claudeKey: text(shared.claude?.key, ai.claudeKey),
    claudeModel: text(own?.claudeModel, ai.claudeModel),
    comfyUrl: text(own?.comfyUrl, ai.comfyUrl),
    launcher: text(own?.launcher, ai.launcher),
    cloudflare: { accountId: text(shared.cloudflare?.accountId, ai.cloudflare.accountId), apiToken: text(shared.cloudflare?.apiToken, ai.cloudflare.apiToken) },
    imageServer: { baseUrl: text(server?.baseUrl, ai.imageServer.baseUrl), model: text(server?.model, ai.imageServer.model), apiKey: text(server?.apiKey, ai.imageServer.apiKey) },
  };
}

/** Shares the settings the player just changed. */
export function share(changes: Partial<AiSettings>): void {
  if (inApp) invoke("save_shared", { changes: changesOf(changes) }).catch((e) => console.error("sharing settings failed", e));
}
