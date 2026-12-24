import assert from "node:assert/strict";
import { test } from "node:test";
import { CHARACTER_IDS, isCharacter } from "./characters.ts";
import {
  CYCLE,
  HALF_CYCLE,
  MORNING,
  advance,
  darkness,
  isNight,
  readClock,
  skipAhead,
} from "./daynight.ts";

test("day and night last 30 minutes each and repeat", () => {
  assert.equal(HALF_CYCLE, 1800);
  assert.equal(isNight(1799), false);
  assert.equal(isNight(1801), true);
  assert.equal(isNight(3601), false);
  let clock = MORNING;
  for (let i = 0; i < 60 * 1800; i++) clock = advance(clock, 1 / 60);
  assert.equal(isNight(clock), true);
});

test("the light changes smoothly, with no jump anywhere in the cycle", () => {
  assert.equal(darkness(900), 0);
  assert.equal(darkness(2700), 1);
  for (let t = 0; t < CYCLE + 10; t += 0.5) {
    assert.ok(Math.abs(darkness(t + 0.5) - darkness(t)) < 0.01, `jump at ${t}`);
  }
});

test("the button skips to the other half and gives it a full turn", () => {
  assert.equal(isNight(skipAhead(900)), true);
  assert.equal(isNight(skipAhead(2700)), false);
  assert.equal(darkness(skipAhead(900)), 1);
  assert.equal(darkness(skipAhead(2700)), 0);
});

test("saved values that make no sense fall back safely", () => {
  assert.equal(readClock("x"), MORNING);
  assert.equal(readClock(NaN), MORNING);
  assert.equal(isCharacter("toString"), false);
  assert.ok(CHARACTER_IDS.every(isCharacter));
});
