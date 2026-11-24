export const WATER = 1.2;
export const WORLD = 460;
export const ISLAND = 198;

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

export function heightAt(x: number, z: number) {
  const ang = Math.atan2(z, x);
  const warp =
    0.84 + 0.16 * Math.sin(ang * 3 + 0.7) * (0.7 + 0.3 * Math.sin(ang * 5.2 + 1.4));
  const radial = ISLAND * warp;
  const coast = 1 - smoothstep(radial * 0.52, radial, Math.hypot(x, z));
  const n = fbm(x * 0.0104 + 18.2, z * 0.0104 - 7.4);
  const hills = fbm(x * 0.022 + 3.1, z * 0.022 + 9.6);
  const ridgeN = fbm(x * 0.016 + hills * 2.4, z * 0.016 - 1.4);
  const ridge = 1 - Math.abs(ridgeN * 2 - 1);
  const shape = n * 0.56 + ridge * 0.3 + hills * 0.14;
  return shape * 33 * coast * coast;
}
