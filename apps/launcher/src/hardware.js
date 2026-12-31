// How much memory this computer has to run models with.
import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { totalmem } from "node:os";
import { join } from "node:path";

// reg fails when it can't read one of the keys, but still tells the others.
const output = (program, args) => new Promise((done) => execFile(program, args, { windowsHide: true }, (_, out) => done(out ?? "")));

/** The bytes in what `reg query` tells of each graphics card. */
export const parseRegistry = (text) => [...text.matchAll(/REG_QWORD\s+(0x[\da-f]+)/gi)].map((m) => Number(m[1]));

/** The bytes in nvidia-smi's answer, which has a line of MiB for each card. */
export const parseNvidia = (text) => [...text.matchAll(/^\d+/gm)].map((m) => Number(m[0]) * 2 ** 20);

const DISPLAY = "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}";
const CARDS = "/sys/class/drm";

async function cards() {
  if (process.platform === "win32") return parseRegistry(await output("reg", ["query", DISPLAY, "/s", "/v", "HardwareInformation.qwMemorySize"]));
  const nvidia = parseNvidia(await output("nvidia-smi", ["--query-gpu=memory.total", "--format=csv,noheader,nounits"]));
  const amd = (existsSync(CARDS) ? readdirSync(CARDS) : []).map((card) => join(CARDS, card, "device/mem_info_vram_total")).filter(existsSync);
  return [...nvidia, ...amd.map((file) => Number(readFileSync(file, "utf8")))];
}

/** In bytes; `vram` is of the graphics card with the most memory, or null when it can't be told. */
export async function hardware() {
  return { vram: Math.max(0, ...(await cards())) || null, ram: totalmem() };
}
