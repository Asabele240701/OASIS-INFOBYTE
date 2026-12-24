import assert from "node:assert/strict";
import { test } from "node:test";
import { detectQuality, isSoftwareRenderer, nextQuality, stepsFor } from "./quality.ts";

test("integrated graphics on Ubuntu start on medium", () => {
  for (const gpu of [
    "ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)",
    "ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics (TGL GT2), OpenGL 4.6)",
    "Intel(R) HD Graphics, or similar",
    "ANGLE (AMD, AMD Radeon Graphics (radeonsi, renoir), OpenGL 4.6)",
    "",
  ]) {
    assert.equal(detectQuality(gpu, false), "medium", gpu);
  }
});

test("dedicated graphics start on high", () => {
  for (const gpu of [
    "ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3060/PCIe/SSE2, OpenGL 4.5)",
    "ANGLE (AMD, AMD Radeon RX 6600 (radeonsi, navi23), OpenGL 4.6)",
    "ANGLE (Intel, Mesa Intel(R) Arc(tm) A750 Graphics (DG2), OpenGL 4.6)",
    "Apple M1",
  ]) {
    assert.equal(detectQuality(gpu, false), "high", gpu);
  }
});

test("phones and CPU-drawn browsers start on low", () => {
  assert.equal(detectQuality("Apple GPU", true), "low");
  const mesa = "ANGLE (Mesa, llvmpipe (LLVM 17.0.6, 256 bits), OpenGL 4.5)";
  assert.equal(detectQuality(mesa, false), "low");
  assert.ok(isSoftwareRenderer(mesa));
});

test("every governor step changes something", () => {
  for (const q of ["high", "medium", "low"] as const) {
    const keys = stepsFor(q).map((s) => `${s.resolution}/${s.shadowMapSize}`);
    assert.equal(new Set(keys).size, keys.length, q);
    assert.equal(stepsFor(q)[0].resolution, 1);
  }
  assert.ok(stepsFor("low").every((s) => s.shadowMapSize === 0));
  assert.equal(stepsFor("medium")[0].shadowMapSize, 1024);
});

test("the button cycles through all presets", () => {
  assert.equal(nextQuality("high"), "medium");
  assert.equal(nextQuality("medium"), "low");
  assert.equal(nextQuality("low"), "high");
});
