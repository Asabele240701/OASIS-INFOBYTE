/** The game clock: 30 minutes of day, then 30 minutes of night, counted while you play. */
export const HALF_CYCLE = 30 * 60;
export const CYCLE = HALF_CYCLE * 2;
/** Sunset and sunrise each take this long, centred on the change. */
export const TWILIGHT = 100;
/** Just after sunrise. */
export const MORNING = TWILIGHT / 2;

const wrap = (t: number) => ((t % CYCLE) + CYCLE) % CYCLE;

export const isNight = (clock: number) => wrap(clock) >= HALF_CYCLE;

/** 0 in daylight, 1 at night, in between at sunset and sunrise. */
export function darkness(clock: number) {
  const t = wrap(clock);
  const half = TWILIGHT / 2;
  const ease = (x: number) => x * x * (3 - 2 * x);
  if (t < half) return 1 - ease((t + half) / TWILIGHT);
  if (t > CYCLE - half) return 1 - ease((t - CYCLE + half) / TWILIGHT);
  return ease(Math.min(1, Math.max(0, (t - HALF_CYCLE + half) / TWILIGHT)));
}

export const advance = (clock: number, seconds: number) => wrap(clock + seconds);

/** The clock right after the next sunset or sunrise, for the day and night button. */
export const skipAhead = (clock: number) => (isNight(clock) ? MORNING : HALF_CYCLE + MORNING);

export function readClock(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? wrap(value) : MORNING;
}
