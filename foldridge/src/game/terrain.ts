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

/** Village centres; `y` is the height the ground is levelled to. The first two share an island, so the first jobs need no crossing. */
export const VILLAGES = [
  { name: "Saltmarsh", island: "Foldridge", x: 94, z: 40, y: 9.5 },
  { name: "Highfold", island: "Foldridge", x: -74, z: 58, y: 14.5 },
  { name: "Cinder Row", island: "Emberholt", x: -352, z: -280, y: 16 },
  { name: "Reedwick", island: "Longmere", x: 356, z: -126, y: 10 },
  { name: "Gannet Point", island: "Skerry", x: 96, z: 436, y: 15 },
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

/** Shape of the land before villages and roads are levelled into it. */
function rawHeight(x: number, z: number) {
  let h = 0;
  for (const island of ISLANDS) h = Math.max(h, islandHeight(island, x, z));
  return h;
}

/** Size of one terrain grid square, in metres. */
export const TERRAIN_CELL = 2;
export const segmentsFor = (island: Island) => Math.ceil((island.radius * 2) / TERRAIN_CELL);

export const ROAD_HALF_WIDTH = 3.8;
/** Distances to the road are stored up to this many metres. */
const ROAD_REACH = 18;
const LOOP_POINTS = 420;

export type Road = { points: { x: number; y: number; z: number }[]; closed: boolean };

type Grid = {
  island: Island;
  size: number;
  half: number;
  height: Float32Array;
  road: Float32Array;
};

function smoothLoop(values: number[], reach: number, passes: number) {
  let v = values;
  for (let p = 0; p < passes; p++) {
    v = v.map((_, i) => {
      let sum = 0;
      for (let k = -reach; k <= reach; k++) sum += v[(i + k + v.length) % v.length];
      return sum / (reach * 2 + 1);
    });
  }
  return v;
}

/** A coast road round each island, with a side road into every village. */
function planRoads(): Road[] {
  return ISLANDS.flatMap((island) => {
    const angles = Array.from({ length: LOOP_POINTS }, (_, i) => (i / LOOP_POINTS) * Math.PI * 2);
    const far = smoothLoop(
      angles.map((a) => {
        let r = island.radius;
        while (r > 30 && rawHeight(island.x + Math.cos(a) * r, island.z + Math.sin(a) * r) < 4.6) {
          r -= 2;
        }
        return r - 7;
      }),
      9,
      3,
    );
    const xz = angles.map((a, i) => ({
      x: island.x + Math.cos(a) * far[i],
      z: island.z + Math.sin(a) * far[i],
    }));
    const villages = VILLAGES.filter((v) => v.island === island.name);
    let y = smoothLoop(
      xz.map((p) => Math.max(WATER + 1.6, rawHeight(p.x, p.z))),
      7,
      3,
    );
    // Climb or drop to village level where the road runs past one.
    y = smoothLoop(
      y.map((h, i) => {
        let out = h;
        for (const v of villages) {
          const near = 1 - smoothstep(20, 60, Math.hypot(xz[i].x - v.x, xz[i].z - v.z));
          out += (v.y - out) * near;
        }
        return out;
      }),
      4,
      2,
    );
    const loop = xz.map((p, i) => ({ x: p.x, y: y[i], z: p.z }));
    const spurs = villages.map((v): Road => {
      const join = loop.reduce((a, b) =>
        Math.hypot(a.x - v.x, a.z - v.z) < Math.hypot(b.x - v.x, b.z - v.z) ? a : b,
      );
      const length = Math.hypot(join.x - v.x, join.z - v.z);
      const steps = Math.max(2, Math.ceil(length / 2));
      const points = Array.from({ length: steps + 1 }, (_, i) => {
        const t = i / steps;
        return {
          x: v.x + (join.x - v.x) * t,
          y: v.y + (join.y - v.y) * smoothstep(Math.min(0.6, 18 / length), 1, t),
          z: v.z + (join.z - v.z) * t,
        };
      });
      return { points, closed: false };
    });
    return [{ points: loop, closed: true }, ...spurs];
  });
}

/** Writes distance to the road and road height into a grid, for every corner near a road. */
function stampRoad(grid: Grid, road: Road, level: Float32Array) {
  const { points, closed } = road;
  const corner = (v: number, origin: number) => (v - origin + grid.half) / TERRAIN_CELL;
  for (let i = 0; i < points.length - (closed ? 0 : 1); i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const x0 = Math.floor(corner(Math.min(a.x, b.x) - ROAD_REACH, grid.island.x));
    const x1 = Math.ceil(corner(Math.max(a.x, b.x) + ROAD_REACH, grid.island.x));
    const z0 = Math.floor(corner(Math.min(a.z, b.z) - ROAD_REACH, grid.island.z));
    const z1 = Math.ceil(corner(Math.max(a.z, b.z) + ROAD_REACH, grid.island.z));
    if (x1 < 0 || z1 < 0 || x0 >= grid.size || z0 >= grid.size) continue;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz || 1;
    for (let iz = Math.max(0, z0); iz <= Math.min(grid.size - 1, z1); iz++) {
      for (let ix = Math.max(0, x0); ix <= Math.min(grid.size - 1, x1); ix++) {
        const x = grid.island.x - grid.half + ix * TERRAIN_CELL;
        const z = grid.island.z - grid.half + iz * TERRAIN_CELL;
        const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / len2, 0, 1);
        const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
        const k = iz * grid.size + ix;
        if (d >= grid.road[k]) continue;
        grid.road[k] = d;
        level[k] = a.y + (b.y - a.y) * t;
      }
    }
  }
}

let cache: { grids: Grid[]; roads: Road[] } | null = null;

/** Builds the land once: raw shape, then roads and village greens levelled into it. */
function land() {
  if (cache) return cache;
  const roads = planRoads();
  const grids = ISLANDS.map((island): Grid => {
    const segments = segmentsFor(island);
    const size = segments + 1;
    const half = (segments * TERRAIN_CELL) / 2;
    const count = size * size;
    const grid: Grid = {
      island,
      size,
      half,
      height: new Float32Array(count),
      road: new Float32Array(count).fill(ROAD_REACH),
    };
    const level = new Float32Array(count);
    for (const road of roads) stampRoad(grid, road, level);
    const greens = VILLAGES.filter((v) => v.island === island.name);
    for (let iz = 0; iz < size; iz++) {
      for (let ix = 0; ix < size; ix++) {
        const x = island.x - half + ix * TERRAIN_CELL;
        const z = island.z - half + iz * TERRAIN_CELL;
        const k = iz * size + ix;
        let h = islandHeight(island, x, z);
        for (const v of greens) {
          h += (v.y - h) * (1 - smoothstep(20, 40, Math.hypot(x - v.x, z - v.z)));
        }
        h += (level[k] - h) * (1 - smoothstep(ROAD_HALF_WIDTH + 2.4, ROAD_REACH - 1, grid.road[k]));
        grid.height[k] = h;
      }
    }
    return grid;
  });
  cache = { grids, roads };
  return cache;
}

export const roads = () => land().roads;

/** The height grid of an island, as drawn. Row by row, west to east, north to south. */
export const gridOf = (island: Island) => land().grids[ISLANDS.indexOf(island)];

/** Reads a grid the way its triangles are drawn, so physics and picture always agree. */
function sample(grid: Grid, values: Float32Array, x: number, z: number) {
  const gx = (x - grid.island.x + grid.half) / TERRAIN_CELL;
  const gz = (z - grid.island.z + grid.half) / TERRAIN_CELL;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  if (ix < 0 || iz < 0 || ix >= grid.size - 1 || iz >= grid.size - 1) return null;
  const fx = gx - ix;
  const fz = gz - iz;
  const k = iz * grid.size + ix;
  const right = values[k + 1];
  const below = values[k + grid.size];
  if (fx + fz <= 1) return values[k] + (right - values[k]) * fx + (below - values[k]) * fz;
  const corner = values[k + grid.size + 1];
  return corner + (below - corner) * (1 - fx) + (right - corner) * (1 - fz);
}

function gridAt(x: number, z: number) {
  return land().grids.find((g) => Math.hypot(x - g.island.x, z - g.island.z) < g.island.radius);
}

/** Height of the ground, exactly as drawn. */
export function heightAt(x: number, z: number) {
  const grid = gridAt(x, z);
  return grid ? (sample(grid, grid.height, x, z) ?? 0) : 0;
}

/** Metres to the middle of the nearest road, up to ROAD_REACH. */
export function roadDistance(x: number, z: number) {
  const grid = gridAt(x, z);
  return grid ? (sample(grid, grid.road, x, z) ?? ROAD_REACH) : ROAD_REACH;
}

/** Taller islands stretch the same bands of beach, grass, rock and snow up their slopes. */
export function bandHeight(island: Island, h: number) {
  return h < 5 ? h : 5 + (h - 5) * Math.min(1, 33 / island.relief);
}

export function islandAt(x: number, z: number) {
  return ISLANDS.find((i) => Math.hypot(x - i.x, z - i.z) < i.radius)?.name ?? "Open sea";
}
