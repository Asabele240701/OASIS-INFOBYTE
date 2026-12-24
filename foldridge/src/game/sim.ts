import { MODELS } from "./catalog.ts";
import { heightAt, WATER } from "./terrain.ts";

export const CLEARANCE = 1.55;

const GRAVITY = 4.2;
const LIFT = 18;
const DRAG = 0.4;
const TURN = 2.1;
const MOUSE = 0.00215;
const PITCH_LIMIT = 1.02;

export type Sim = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  yawRate: number;
  speed: number;
  agl: number;
  grounded: boolean;
  impact: number;
  /** Set by the plane model being flown. */
  maxSpeed: number;
  thrust: number;
  flying: boolean;
  paused: boolean;
  hadLock: boolean;
  keys: Set<string>;
  keysOverride: Set<string> | null;
  steerOverride: number | null;
  lookDx: number;
  lookDy: number;
  thrustAxis: number;
  steerAxis: number;
  climb: boolean;
  descend: boolean;
  padSteer: number;
  padThrust: number;
  padClimb: boolean;
  padDescend: boolean;
  spawnX: number;
  spawnY: number;
  spawnZ: number;
};

function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}

export function findSpawn() {
  let bestX = 0;
  let bestZ = 70;
  let bestH = heightAt(0, 70);
  let bestScore = -Infinity;
  for (let i = 0; i < 56; i++) {
    const a = -0.95 + (i % 14) * 0.13;
    const r = 48 + Math.floor(i / 14) * 18;
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    const h = heightAt(x, z);
    const slope =
      Math.abs(heightAt(x + 3, z) - heightAt(x - 3, z)) +
      Math.abs(heightAt(x, z + 3) - heightAt(x, z - 3));
    let score = h > 3.2 && h < 11 ? 10 : -Math.abs(h - 6.5) * 0.4;
    score -= slope * 1.7;
    score -= Math.abs(x) * 0.02;
    if (z < 24) score -= 5;
    if (score > bestScore) {
      bestScore = score;
      bestX = x;
      bestZ = z;
      bestH = h;
    }
  }
  return { x: bestX, y: bestH + 18, z: bestZ };
}

export function createSim(): Sim {
  const spawn = findSpawn();
  return {
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: -0.12,
    roll: 0,
    yawRate: 0,
    speed: 0,
    agl: 18,
    grounded: false,
    impact: 0,
    maxSpeed: MODELS.plane.max,
    thrust: MODELS.plane.power,
    flying: false,
    paused: false,
    hadLock: false,
    keys: new Set(),
    keysOverride: null,
    steerOverride: null,
    lookDx: 0,
    lookDy: 0,
    thrustAxis: 0,
    steerAxis: 0,
    climb: false,
    descend: false,
    padSteer: 0,
    padThrust: 0,
    padClimb: false,
    padDescend: false,
    spawnX: spawn.x,
    spawnY: spawn.y,
    spawnZ: spawn.z,
  };
}

export function resetSim(sim: Sim) {
  sim.x = sim.spawnX;
  sim.y = sim.spawnY;
  sim.z = sim.spawnZ;
  sim.vx = 0;
  sim.vy = 0;
  sim.vz = 0;
  sim.yaw = 0;
  sim.pitch = -0.12;
  sim.roll = 0;
  sim.yawRate = 0;
  sim.speed = 0;
  sim.impact = 0;
  sim.grounded = false;
  sim.agl = 18;
}

export function held(sim: Sim, ...codes: string[]) {
  const keys = sim.keysOverride ?? sim.keys;
  for (const code of codes) {
    if (keys.has(code)) return true;
  }
  return false;
}

function wrapPi(d: number) {
  let a = d;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function stepSim(sim: Sim, dt: number) {
  if (!sim.flying || sim.paused) {
    sim.lookDx = 0;
    sim.lookDy = 0;
    sim.speed = Math.hypot(sim.vx, sim.vy, sim.vz);
    return;
  }

  const prevYaw = sim.yaw;
  sim.yaw -= sim.lookDx * MOUSE;
  sim.pitch -= sim.lookDy * MOUSE;
  sim.lookDx = 0;
  sim.lookDy = 0;
  sim.pitch = clamp(sim.pitch, -PITCH_LIMIT, PITCH_LIMIT);

  let steer = 0;
  if (held(sim, "KeyA", "ArrowLeft")) steer += 1;
  if (held(sim, "KeyD", "ArrowRight")) steer -= 1;
  steer += sim.steerAxis + sim.padSteer;
  if (sim.steerOverride !== null) steer = sim.steerOverride;
  steer = clamp(steer, -1, 1);

  const speedNow = Math.hypot(sim.vx, sim.vy, sim.vz);
  const speedFactor = 0.65 + 0.35 * Math.min(1, speedNow / 18);
  sim.yaw += steer * TURN * speedFactor * dt;

  const instantRate = wrapPi(sim.yaw - prevYaw) / Math.max(dt, 1 / 240);
  sim.yawRate += (instantRate - sim.yawRate) * Math.min(1, dt * 8);
  const targetRoll = clamp(sim.yawRate * 0.26, -0.72, 0.72);
  sim.roll += (targetRoll - sim.roll) * Math.min(1, dt * 6);

  const cp = Math.cos(sim.pitch);
  const sp = Math.sin(sim.pitch);
  const sy = Math.sin(sim.yaw);
  const cy = Math.cos(sim.yaw);
  const fx = -sy * cp;
  const fy = sp;
  const fz = -cy * cp;

  let thrust = 0;
  if (held(sim, "KeyW", "ArrowUp")) thrust += 1;
  if (held(sim, "KeyS", "ArrowDown")) thrust -= 1;
  thrust += sim.thrustAxis + sim.padThrust;
  thrust = clamp(thrust, -1, 1);

  sim.vx += fx * thrust * sim.thrust * dt;
  sim.vy += fy * thrust * sim.thrust * dt;
  sim.vz += fz * thrust * sim.thrust * dt;

  if (sim.climb || sim.padClimb || held(sim, "Space")) sim.vy += LIFT * dt;
  if (sim.descend || sim.padDescend || held(sim, "ShiftLeft", "ShiftRight")) {
    sim.vy -= LIFT * dt;
  }

  sim.vy -= GRAVITY * dt;

  const previewGround = heightAt(sim.x, sim.z);
  const previewSurface = previewGround < WATER ? WATER : previewGround;
  const previewAlt = sim.y - previewSurface;
  if (previewAlt < 2.6 && sim.vy < 0) {
    sim.vy += (1 - clamp(previewAlt / 2.6, 0, 1)) * 9 * dt;
  }

  // Wheels roll to a stop on land once the throttle is closed, so a landing can be finished.
  const rolling = sim.grounded && thrust === 0 && previewGround >= WATER;
  const drag = Math.exp(-(rolling ? 2 : DRAG) * dt);
  sim.vx *= drag;
  sim.vy *= drag;
  sim.vz *= drag;

  const sp2 = sim.vx * sim.vx + sim.vy * sim.vy + sim.vz * sim.vz;
  const max2 = sim.maxSpeed * sim.maxSpeed;
  if (sp2 > max2) {
    const scale = sim.maxSpeed / Math.sqrt(sp2);
    sim.vx *= scale;
    sim.vy *= scale;
    sim.vz *= scale;
  }

  sim.x += sim.vx * dt;
  sim.y += sim.vy * dt;
  sim.z += sim.vz * dt;

  const ground = heightAt(sim.x, sim.z);
  const onWater = ground < WATER;
  const surface = onWater ? WATER : ground;
  const floor = surface + CLEARANCE;
  sim.grounded = false;

  if (sim.y < floor) {
    const fallSpeed = sim.vy;
    sim.y = floor;
    sim.grounded = true;
    if (onWater) {
      if (sim.vy < 0) {
        if (fallSpeed < -8) sim.impact = Math.min(1, sim.impact + (-fallSpeed - 8) / 18);
        sim.vy = 0;
      }
    } else {
      const e = 1.4;
      const hL = heightAt(sim.x - e, sim.z);
      const hR = heightAt(sim.x + e, sim.z);
      const hD = heightAt(sim.x, sim.z - e);
      const hU = heightAt(sim.x, sim.z + e);
      let nx = (hL - hR) / (2 * e);
      let nz = (hD - hU) / (2 * e);
      let ny = 1;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      const vn = sim.vx * nx + sim.vy * ny + sim.vz * nz;
      if (vn < 0) {
        if (vn < -8) sim.impact = Math.min(1, sim.impact + (-vn - 8) / 18);
        sim.vx -= vn * nx;
        sim.vy -= vn * ny;
        sim.vz -= vn * nz;
      }
    }
  } else if (sim.y - floor < 0.25 && sim.vy <= 0.35) {
    sim.grounded = true;
  }

  sim.impact = Math.max(0, sim.impact - dt * 1.6);
  sim.speed = Math.hypot(sim.vx, sim.vy, sim.vz);
  const shown = Math.max(heightAt(sim.x, sim.z), WATER);
  sim.agl = Math.max(0, sim.y - shown - CLEARANCE);
}
