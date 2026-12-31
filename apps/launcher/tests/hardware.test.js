// Checks of telling which models this computer can run.
import assert from "node:assert/strict";
import { test } from "node:test";
import { hardware, parseNvidia, parseRegistry } from "../src/hardware.js";
import { fitOf, imageNeed, textNeed } from "../src/page/fit.ts";

test("the graphics cards' memory is read", async () => {
  assert.deepEqual(parseRegistry("\r\nHKEY\\0000\r\n    HardwareInformation.qwMemorySize    REG_QWORD    0x200000000\r\n\r\nEnd of search: 1 match(es) found.\r\n"), [2 ** 33]);
  assert.deepEqual(parseNvidia("8192\n24576\n"), [2 ** 33, 3 * 2 ** 33]);
  assert.deepEqual([parseRegistry(""), parseNvidia("NVIDIA-SMI has failed")], [[], []]);
  const { vram, ram } = await hardware();
  assert.ok(ram > 0 && (vram === null || vram > 0));
});

test("models are told by how they would run", () => {
  const pc = { vram: 2 ** 33, ram: 2 ** 34 };
  assert.deepEqual([4.9e9, 7.5e9, 14e9].map((size) => fitOf(textNeed(size), pc)), ["fits", "slow", "big"]);
  assert.deepEqual(["sd15", "pony"].map((family) => fitOf(imageNeed(family), pc)), ["fits", "fits"]);
  assert.equal(fitOf(imageNeed("sdxl"), { ...pc, vram: 2 ** 32 }), "slow");
  assert.equal(fitOf(1, { ...pc, vram: null }), null);
});
