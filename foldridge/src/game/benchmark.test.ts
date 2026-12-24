import assert from "node:assert/strict";
import { test } from "node:test";
import { createBenchmark, recommend, summarize } from "./benchmark.ts";

test("summary reports the average and the slow tail", () => {
  const r = summarize("high", [...Array(90).fill(1000 / 60), ...Array(10).fill(1000 / 30)]);
  assert.ok(r.average > 50 && r.average < 60);
  assert.ok(Math.abs(r.slowest - 30) < 0.01);
});

test("recommends the best preset that stays smooth", () => {
  const high = { quality: "high", average: 41, slowest: 28 } as const;
  const medium = { quality: "medium", average: 60, slowest: 58 } as const;
  const low = { quality: "low", average: 60, slowest: 60 } as const;
  assert.equal(recommend([high, medium, low]), "medium");
  assert.equal(recommend([{ ...high, average: 60, slowest: 57 }, medium, low]), "high");
  assert.equal(recommend([high, { ...medium, slowest: 31 }, low]), "low");
  assert.equal(recommend([high]), "low");
});

test("measures all three presets in turn", () => {
  const bench = createBenchmark(0);
  const seen = new Set<string>();
  for (let t = 0; !bench.done && t < 60_000; t += 20) {
    seen.add(bench.quality);
    bench.frame(t);
  }
  assert.ok(bench.done);
  assert.deepEqual([...seen], ["high", "medium", "low"]);
  for (const r of bench.results) assert.ok(Math.abs(r.average - 50) < 0.5);
});
