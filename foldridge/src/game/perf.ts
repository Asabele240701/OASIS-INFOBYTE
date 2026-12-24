/** Frame pacing and automatic quality scaling that aim for a steady 60 fps. */

export const TARGET_FPS = 60;

/**
 * Caps rendering at `fps` on fast displays (120/144 Hz) by following a fixed schedule,
 * so the average never exceeds the cap. On a 60 Hz display every frame passes.
 */
export function createFrameLimiter(fps = TARGET_FPS) {
  const interval = 1000 / fps;
  const tolerance = Math.min(4, interval * 0.25);
  let next = -Infinity;
  return {
    shouldRender(now: number) {
      if (now < next - tolerance) return false;
      next = now - next > interval ? now + interval : next + interval;
      return true;
    },
    reset() {
      next = -Infinity;
    },
  };
}

export type PerfLevel = {
  /** Multiplier on the device pixel ratio. */
  resolution: number;
  shadowMapSize: number;
  /** Whether shadows may be drawn at this level (still off when the player picked Low). */
  shadows: boolean;
};

/** Ordered best-first: each step costs a little less to draw. */
export const PERF_LEVELS: PerfLevel[] = [
  { resolution: 1, shadowMapSize: 2048, shadows: true },
  { resolution: 1, shadowMapSize: 1024, shadows: true },
  { resolution: 0.85, shadowMapSize: 1024, shadows: true },
  { resolution: 0.72, shadowMapSize: 1024, shadows: true },
  { resolution: 0.72, shadowMapSize: 1024, shadows: false },
  { resolution: 0.6, shadowMapSize: 1024, shadows: false },
];

const WINDOW_MS = 1000;
const GRACE_MS = 2000;
const BAD_WINDOWS_TO_DROP = 2;
const GOOD_WINDOWS_TO_RAISE = 10;
const UNSTABLE_AFTER_RAISE_MS = 6000;

/**
 * Watches the real frame rate once a second. Two slow seconds in a row drop one level;
 * ten smooth seconds raise one. If a raise is followed quickly by a drop, that level is
 * remembered as too expensive and not tried again.
 *
 * The goal is the lower of 60 fps and what the display can show, so a 50 Hz screen or a
 * phone in low-power mode (30 Hz) is not mistaken for a slow GPU.
 */
export function createGovernor(startLevel = 0, maxLevel = PERF_LEVELS.length - 1) {
  let level = startLevel;
  let best = 0;
  let windowStart = -1;
  let frames = 0;
  let minEver = Infinity;
  let displayInterval = 1000 / TARGET_FPS;
  let graceUntil = 0;
  let bad = 0;
  let good = 0;
  let raisedAt = -Infinity;
  let fps = TARGET_FPS;

  function restart(now: number) {
    windowStart = now;
    frames = 0;
    bad = 0;
    good = 0;
    graceUntil = now + GRACE_MS;
  }

  return {
    get level() {
      return level;
    },
    get fps() {
      return fps;
    },
    get target() {
      return Math.min(TARGET_FPS, 1000 / displayInterval);
    },
    /** Learn the display's refresh rate from callbacks where nothing is being drawn. */
    observe(rafDelta: number) {
      if (rafDelta > 0) minEver = Math.min(minEver, rafDelta);
    },
    /** Start over with a different set of levels, keeping what is known about the display. */
    configure(now: number, start: number, max: number) {
      level = start;
      maxLevel = max;
      best = 0;
      raisedAt = -Infinity;
      restart(now);
    },
    /** Call after a pause, tab switch or settings change so the hiccup isn't counted. */
    reset(now: number) {
      restart(now);
    },
    /**
     * Feed every animation-frame callback. `rafDelta` is the time since the previous callback
     * (rendered or not); `rendered` says whether this one drew. Returns true when the level changed.
     */
    sample(now: number, rafDelta: number, rendered: boolean) {
      if (windowStart < 0 || rafDelta > 250) {
        restart(now);
        return false;
      }
      // Fastest callback seen this session approximates the display refresh. A slow GPU also
      // slows the callbacks, so a per-second minimum would hide the very slowdown we look for.
      if (rafDelta > 0) minEver = Math.min(minEver, rafDelta);
      if (rendered) frames++;
      const elapsed = now - windowStart;
      if (elapsed < WINDOW_MS) return false;

      fps = (frames * 1000) / elapsed;
      if (Number.isFinite(minEver)) {
        // Allow a little jitter: a 60 Hz display often reports 16.4-16.9 ms.
        displayInterval = Math.max(1000 / TARGET_FPS, minEver * 0.97);
      }
      windowStart = now;
      frames = 0;
      if (now < graceUntil) return false;

      const target = Math.min(TARGET_FPS, 1000 / displayInterval);
      if (fps < target * 0.9) {
        good = 0;
        if (++bad >= BAD_WINDOWS_TO_DROP && level < maxLevel) {
          if (now - raisedAt < UNSTABLE_AFTER_RAISE_MS) best = level + 1;
          level++;
          restart(now);
          return true;
        }
      } else if (fps >= target * 0.97) {
        bad = 0;
        if (++good >= GOOD_WINDOWS_TO_RAISE && level > best) {
          level--;
          raisedAt = now;
          restart(now);
          return true;
        }
      } else {
        bad = 0;
        good = 0;
      }
      return false;
    },
  };
}
