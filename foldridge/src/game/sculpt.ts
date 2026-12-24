/** Smooth shapes from distance formulas, turned into meshes with surface nets. */
import { BufferGeometry, Color, Float32BufferAttribute } from "three";

/** Distance to a surface: negative inside, metres. */
export type Field = (x: number, y: number, z: number) => number;
export type V3 = readonly [number, number, number];

/** Blends two shapes over a distance k, like clay pressed together. */
export function join(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
/** Cuts b out of a, with an edge softened over k. */
export const carve = (a: number, b: number, k: number) => -join(-a, b, k);

export function egg(x: number, y: number, z: number, c: V3, r: V3) {
  const px = x - c[0];
  const py = y - c[1];
  const pz = z - c[2];
  const k0 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
  const k1 = Math.hypot(px / r[0] ** 2, py / r[1] ** 2, pz / r[2] ** 2);
  return k1 < 1e-9 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
}

/** A limb from a to b whose radius goes from ra to rb. */
export function limb(x: number, y: number, z: number, a: V3, b: V3, ra: number, rb: number) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const px = x - a[0];
  const py = y - a[1];
  const pz = z - a[2];
  const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)));
  return Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - (ra + (rb - ra) * t);
}

export function block(x: number, y: number, z: number, c: V3, half: V3, round: number) {
  const qx = Math.abs(x - c[0]) - half[0] + round;
  const qy = Math.abs(y - c[1]) - half[1] + round;
  const qz = Math.abs(z - c[2]) - half[2] + round;
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) +
    Math.min(Math.max(qx, qy, qz), 0) -
    round
  );
}

const BLOCK = 6;

/** Meshes the surface inside the box, with exact normals taken from the field. */
export function sculpt(
  field: Field,
  min: V3,
  max: V3,
  cell: number,
  paint?: (x: number, y: number, z: number, out: Color) => void,
) {
  const n = [0, 1, 2].map((i) => Math.ceil((max[i] - min[i]) / cell / BLOCK) * BLOCK + 1);
  const [nx, ny, nz] = n;
  const grid = new Float32Array(nx * ny * nz);
  const exact = new Uint8Array(nx * ny * nz);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const half = (BLOCK * cell) / 2;
  // Whole blocks far from the surface are filled without looking closer.
  for (let k = 0; k < nz - 1; k += BLOCK) {
    for (let j = 0; j < ny - 1; j += BLOCK) {
      for (let i = 0; i < nx - 1; i += BLOCK) {
        const mid = field(
          min[0] + i * cell + half,
          min[1] + j * cell + half,
          min[2] + k * cell + half,
        );
        const near = Math.abs(mid) < half * 2.4;
        for (let c = k; c <= k + BLOCK; c++) {
          for (let b = j; b <= j + BLOCK; b++) {
            for (let a = i; a <= i + BLOCK; a++) {
              const g = at(a, b, c);
              if (near) {
                if (!exact[g]) {
                  exact[g] = 1;
                  grid[g] = field(min[0] + a * cell, min[1] + b * cell, min[2] + c * cell);
                }
              } else if (grid[g] === 0) grid[g] = mid;
            }
          }
        }
      }
    }
  }
  const ids = new Int32Array(nx * ny * nz).fill(-1);
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const tint = new Color();
  const e = cell * 0.4;
  const edges = [
    [0, 1],
    [2, 3],
    [4, 5],
    [6, 7],
    [0, 2],
    [1, 3],
    [4, 6],
    [5, 7],
    [0, 4],
    [1, 5],
    [2, 6],
    [3, 7],
  ];
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let inside = 0;
        for (let c = 0; c < 8; c++) {
          v[c] = grid[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))];
          if (v[c] < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        let x = 0;
        let y = 0;
        let z = 0;
        let count = 0;
        for (const [a, b] of edges) {
          if (v[a] < 0 === v[b] < 0) continue;
          const t = v[a] / (v[a] - v[b]);
          x += (a & 1) + ((b & 1) - (a & 1)) * t;
          y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
          z += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
          count++;
        }
        x = min[0] + (i + x / count) * cell;
        y = min[1] + (j + y / count) * cell;
        z = min[2] + (k + z / count) * cell;
        const gx = field(x + e, y, z) - field(x - e, y, z);
        const gy = field(x, y + e, z) - field(x, y - e, z);
        const gz = field(x, y, z + e) - field(x, y, z - e);
        const len = Math.hypot(gx, gy, gz) || 1;
        ids[at(i, j, k)] = position.length / 3;
        position.push(x, y, z);
        normal.push(gx / len, gy / len, gz / len);
        if (paint) {
          paint(x, y, z, tint);
          color.push(tint.r, tint.g, tint.b);
        }
      }
    }
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) index.push(a, c, b, a, d, c);
    else index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const here = grid[at(i, j, k)] < 0;
        if (here !== grid[at(i + 1, j, k)] < 0)
          quad(
            ids[at(i, j - 1, k - 1)],
            ids[at(i, j, k - 1)],
            ids[at(i, j, k)],
            ids[at(i, j - 1, k)],
            !here,
          );
        if (here !== grid[at(i, j + 1, k)] < 0)
          quad(
            ids[at(i - 1, j, k - 1)],
            ids[at(i - 1, j, k)],
            ids[at(i, j, k)],
            ids[at(i, j, k - 1)],
            !here,
          );
        if (here !== grid[at(i, j, k + 1)] < 0)
          quad(
            ids[at(i - 1, j - 1, k)],
            ids[at(i, j - 1, k)],
            ids[at(i, j, k)],
            ids[at(i - 1, j, k)],
            !here,
          );
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(position, 3));
  geo.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  if (paint) geo.setAttribute("color", new Float32BufferAttribute(color, 3));
  geo.setIndex(index);
  return geo;
}
