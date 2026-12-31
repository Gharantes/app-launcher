import type { Family } from "../../../../shared/images/profiles.ts";

/** See ../hardware.js; in bytes. */
export type Hardware = { vram: number | null; ram: number };
export type Fit = "fits" | "slow" | "big";

export const FITS: Record<Fit, { label: string; about: string }> = {
  fits: { label: "Fits your GPU", about: "It should run entirely on your graphics card" },
  slow: { label: "Slow", about: "It's more than your graphics card's memory holds, so part of it would run from RAM" },
  big: { label: "Too big", about: "It probably needs more memory than this computer has" },
};

/** How a model that needs `need` bytes would run, or null when the graphics card isn't known. An estimate. */
export function fitOf(need: number, { vram, ram }: Hardware): Fit | null {
  if (!vram) return null;
  // The system and other programs need most of the RAM.
  return need <= vram ? "fits" : need <= vram + ram / 3 ? "slow" : "big";
}

/** What a text model needs: itself, its context and what the screen uses. */
export const textNeed = (size: number) => size + 2e9;

/** What a checkpoint needs to draw at its usual size. Its file's size doesn't tell, as ComfyUI loads it in parts and at half precision. */
export const imageNeed = (family: Family) => (family === "sd15" ? 4e9 : 8e9);
