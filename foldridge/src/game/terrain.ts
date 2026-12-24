export const WATER = 1.2;

export type Island = {
  name: string;
  x: number;
  z: number;
  /** Land never reaches further than this from the centre. */
  radius: number;
  /** Height scale; the tallest peaks reach roughly 80% of it. */
  relief: number;
  /** Shifts the noise so every island has its own shape. */
  seed: number;
};

/** The sea between islands is open water; their radii never overlap. */
export const ISLANDS: Island[] = [
  { name: "Foldridge", x: 0, z: 0, radius: 198, relief: 33, seed: 0 },
  { name: "Emberholt", x: -350, z: -330, radius: 185, relief: 62, seed: 41 },
  { name: "Longmere", x: 410, z: -90, radius: 165, relief: 24, seed: 87 },
  { name: "Skerry", x: 60, z: 400, radius: 135, relief: 30, seed: 133 },
];

export const HEIGHT_STOPS: { h: number; hex: string }[] = [
  { h: 0, hex: "#cbbfa6" },
  { h: 1.8, hex: "#3e6b46" },
  { h: 5.4, hex: "#507a38" },
  { h: 9.6, hex: "#7c8944" },
  { h: 14.2, hex: "#8d7350" },
  { h: 18.2, hex: "#a89884" },
  { h: 22.4, hex: "#e8e4da" },
];

function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash2(ix: number, iz: number) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function fade(t: number) {
  return t * t * (3 - 2 * t);
}

function noise(x: number, z: number) {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const tx = fade(x - x0);
  const tz = fade(z - z0);
  const v00 = hash2(x0, z0);
  const v10 = hash2(x0 + 1, z0);
  const v01 = hash2(x0, z0 + 1);
  const v11 = hash2(x0 + 1, z0 + 1);
  const a = v00 + (v10 - v00) * tx;
  const b = v01 + (v11 - v01) * tx;
  return a + (b - a) * tz;
}

function fbm(x: number, z: number) {
  let amp = 0.5;
  let sum = 0;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < 5; i++) {
    sum += amp * noise(x * freq, z * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

function islandHeight(island: Island, wx: number, wz: number) {
  const x = wx - island.x;
  const z = wz - island.z;
  const from = Math.hypot(x, z);
  if (from >= island.radius) return 0;
  const ang = Math.atan2(z, x) + island.seed;
  const warp = 0.84 + 0.16 * Math.sin(ang * 3 + 0.7) * (0.7 + 0.3 * Math.sin(ang * 5 + 1.4));
  const radial = island.radius * warp;
  const coast = 1 - smoothstep(radial * 0.52, radial, from);
  const sx = x + island.seed * 37;
  const sz = z - island.seed * 23;
  const n = fbm(sx * 0.0104 + 18.2, sz * 0.0104 - 7.4);
  const hills = fbm(sx * 0.022 + 3.1, sz * 0.022 + 9.6);
  const ridgeN = fbm(sx * 0.016 + hills * 2.4, sz * 0.016 - 1.4);
  const ridge = 1 - Math.abs(ridgeN * 2 - 1);
  const shape = n * 0.56 + ridge * 0.3 + hills * 0.14;
  return shape * island.relief * coast * coast;
}

export function heightAt(x: number, z: number) {
  let h = 0;
  for (const island of ISLANDS) h = Math.max(h, islandHeight(island, x, z));
  return h;
}

/** Size of one terrain grid square, in metres. */
export const TERRAIN_CELL = 3;
export const segmentsFor = (island: Island) => Math.ceil((island.radius * 2) / TERRAIN_CELL);

/** Height of the drawn, faceted ground: the exact height sampled at grid corners. */
export function drawnHeightAt(x: number, z: number) {
  const island = ISLANDS.find((i) => Math.hypot(x - i.x, z - i.z) < i.radius);
  if (!island) return heightAt(x, z);
  const half = (segmentsFor(island) * TERRAIN_CELL) / 2;
  const gx = (x - island.x + half) / TERRAIN_CELL;
  const gz = (z - island.z + half) / TERRAIN_CELL;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const at = (i: number, j: number) =>
    heightAt(island.x - half + i * TERRAIN_CELL, island.z - half + j * TERRAIN_CELL);
  const right = at(ix + 1, iz);
  const below = at(ix, iz + 1);
  if (fx + fz <= 1) {
    const corner = at(ix, iz);
    return corner + (right - corner) * fx + (below - corner) * fz;
  }
  const corner = at(ix + 1, iz + 1);
  return corner + (below - corner) * (1 - fx) + (right - corner) * (1 - fz);
}

/** Taller islands stretch the same bands of beach, grass, rock and snow up their slopes. */
export function bandHeight(island: Island, h: number) {
  return h < 5 ? h : 5 + (h - 5) * Math.min(1, 33 / island.relief);
}

export function islandAt(x: number, z: number) {
  return ISLANDS.find((i) => Math.hypot(x - i.x, z - i.z) < i.radius)?.name ?? "Open sea";
}
