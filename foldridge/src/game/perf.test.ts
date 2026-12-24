import assert from "node:assert/strict";
import { test } from "node:test";
import { createFrameLimiter, createGovernor } from "./perf.ts";

function countRendered(hz: number, seconds: number) {
  const limiter = createFrameLimiter(60);
  let n = 0;
  for (let i = 0; i < hz * seconds; i++) if (limiter.shouldRender((i * 1000) / hz)) n++;
  return n / seconds;
}

test("limiter renders every frame on a 60 Hz display", () => {
  assert.equal(countRendered(60, 10), 60);
});

test("limiter caps 120 Hz and 144 Hz displays at 60 fps", () => {
  assert.ok(Math.abs(countRendered(120, 10) - 60) <= 0.2);
  assert.ok(Math.abs(countRendered(144, 10) - 60) <= 0.2);
});

test("limiter tolerates jittery 60 Hz timing", () => {
  const limiter = createFrameLimiter(60);
  let t = 0;
  let n = 0;
  for (let i = 0; i < 600; i++) {
    t += 1000 / 60 + (i % 2 ? 1.5 : -1.5);
    if (limiter.shouldRender(t)) n++;
  }
  assert.equal(n, 600);
});

/** Simulates frames rendered at `fps` on a display of `hz` for `seconds`. */
function run(
  gov: ReturnType<typeof createGovernor>,
  start: number,
  hz: number,
  fps: number,
  seconds: number,
) {
  const dt = 1000 / hz;
  let t = start;
  let owed = 0;
  for (let i = 0; i < hz * seconds; i++) {
    t += dt;
    owed += fps / hz;
    const rendered = owed >= 1;
    if (rendered) owed -= 1;
    gov.sample(t, dt, rendered);
  }
  return t;
}

test("governor holds level when 60 fps is met", () => {
  const gov = createGovernor(0);
  run(gov, 0, 60, 60, 20);
  assert.equal(gov.level, 0);
});

test("governor drops levels while the frame rate stays low", () => {
  const gov = createGovernor(0);
  run(gov, 0, 60, 40, 12);
  assert.ok(gov.level >= 2, `level ${gov.level}`);
});

test("governor does not punish a display capped at 30 Hz", () => {
  const gov = createGovernor(0);
  run(gov, 0, 30, 30, 20);
  assert.equal(gov.level, 0);
});

test("governor raises again after sustained headroom", () => {
  const gov = createGovernor(3);
  run(gov, 0, 60, 60, 20);
  assert.ok(gov.level < 3);
});

test("governor stops retrying a level that just failed", () => {
  const gov = createGovernor(1);
  let t = run(gov, 0, 60, 60, 14); // raises to 0
  assert.equal(gov.level, 0);
  t = run(gov, t, 60, 40, 5); // fails quickly at 0 -> back to 1, 0 is now off limits
  assert.equal(gov.level, 1);
  run(gov, t, 60, 60, 40);
  assert.equal(gov.level, 1);
});

test("a GPU that is slow from the first frame still drops, once the display is known", () => {
  const gov = createGovernor(0);
  for (let i = 0; i < 12; i++) gov.observe(1000 / 60);
  run(gov, 0, 30, 30, 8);
  assert.ok(gov.level >= 1, `level ${gov.level}`);
});

test("changing preset restarts the levels but remembers the display", () => {
  const gov = createGovernor(0);
  const t = run(gov, 0, 60, 60, 2);
  gov.configure(t, 0, 1);
  run(gov, t, 30, 30, 20);
  assert.equal(gov.level, 1);
});

test("a long gap such as a hidden tab is ignored", () => {
  const gov = createGovernor(0);
  let t = run(gov, 0, 60, 60, 3);
  t += 5000;
  gov.sample(t, 5000, true);
  run(gov, t, 60, 60, 5);
  assert.equal(gov.level, 0);
});

test("governor drops levels when a slow GPU also slows the frame callbacks", () => {
  const gov = createGovernor(0);
  const t = run(gov, 0, 60, 60, 2); // title screen keeps up
  run(gov, t, 40, 40, 6); // flying: browser now only calls back 40 times a second
  assert.ok(gov.level >= 1, `level ${gov.level}`);
});
