/** Built-in speed test: flies the same lap on each preset and recommends one. */
import { QUALITIES, type Quality } from "./quality.ts";

const WARMUP_MS = 1500;
const MEASURE_MS = 5000;
export const STAGE_MS = WARMUP_MS + MEASURE_MS;

export type BenchResult = {
  quality: Quality;
  /** Average frames per second. */
  average: number;
  /** Frame rate during the slowest 5% of frames: this is what stutter feels like. */
  slowest: number;
};

export function summarize(quality: Quality, frameTimes: number[]): BenchResult {
  if (frameTimes.length === 0) return { quality, average: 0, slowest: 0 };
  const sorted = [...frameTimes].sort((a, b) => a - b);
  const total = sorted.reduce((sum, t) => sum + t, 0);
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  return { quality, average: (1000 * sorted.length) / total, slowest: 1000 / p95 };
}

/** Best-looking preset that stays near the target (60) and rarely dips under 3/4 of it (45). */
export function recommend(results: BenchResult[], target = 60): Quality {
  const ok = results.find((r) => r.average >= target * 0.95 && r.slowest >= target * 0.75);
  return ok?.quality ?? "low";
}

export function createBenchmark(now: number) {
  let stage = 0;
  let stageStart = now;
  let last = now;
  let times: number[] = [];
  const results: BenchResult[] = [];
  return {
    results,
    get done() {
      return stage >= QUALITIES.length;
    },
    get quality(): Quality {
      return QUALITIES[Math.min(stage, QUALITIES.length - 1)];
    },
    /** Milliseconds into this lap, so every preset flies the same path. */
    lapTime(at: number) {
      return at - stageStart;
    },
    /** Call once per drawn frame. */
    frame(at: number) {
      const elapsed = at - stageStart;
      if (elapsed > WARMUP_MS) times.push(at - last);
      last = at;
      if (elapsed < STAGE_MS) return;
      results.push(summarize(QUALITIES[stage], times));
      stage++;
      stageStart = at;
      times = [];
    },
  };
}
