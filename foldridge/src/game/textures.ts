/** Every surface texture is painted in code at start-up, so there is nothing to download. */
import {
  CanvasTexture,
  DataArrayTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  type Texture,
} from "three";

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth noise that repeats every `period` cells, so textures tile without seams. */
function tileNoise(seed: number, period: number) {
  const rand = mulberry32(seed);
  const table = Float32Array.from({ length: period * period }, rand);
  return (x: number, y: number) => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    let fx = x - x0;
    let fy = y - y0;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const ax = ((x0 % period) + period) % period;
    const ay = ((y0 % period) + period) % period;
    const bx = (ax + 1) % period;
    const by = (ay + 1) % period;
    const top = table[ay * period + ax] * (1 - fx) + table[ay * period + bx] * fx;
    const low = table[by * period + ax] * (1 - fx) + table[by * period + bx] * fx;
    return top * (1 - fy) + low * fy;
  };
}

function tileFbm(seed: number, base: number, octaves: number) {
  const layers = Array.from({ length: octaves }, (_, i) => tileNoise(seed + i, base << i));
  return (u: number, v: number) => {
    let sum = 0;
    let amp = 0.5;
    let total = 0;
    layers.forEach((n, i) => {
      const f = base << i;
      sum += n(u * f, v * f) * amp;
      total += amp;
      amp *= 0.55;
    });
    return sum / total;
  };
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const step = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
type RGB = [number, number, number];
const blend = (a: RGB, b: RGB, t: number): RGB => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
  mix(a[2], b[2], t),
];

function finish<T extends Texture>(t: T, srgb: boolean) {
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.needsUpdate = true;
  return t;
}

const GROUND = 512;

/** Layers: 0 grass, 1 rock, 2 sand, 3 gravel. Alpha holds surface height for blending and bumps. */
/** Thousands of short blades lying in every direction, drawn as a height field. */
function lyingBlades() {
  const h = new Float32Array(GROUND * GROUND);
  const rand = mulberry32(37);
  const N = 26000;
  for (let i = 0; i < N; i++) {
    let x = rand() * GROUND;
    let y = rand() * GROUND;
    let a = rand() * Math.PI * 2;
    const bend = (rand() - 0.5) * 0.12;
    const top = 0.25 + (i / N) * 0.45 + rand() * 0.3;
    const length = 9 + rand() * 13;
    for (let s = 0; s < length; s++) {
      const k = (Math.floor(y) & (GROUND - 1)) * GROUND + (Math.floor(x) & (GROUND - 1));
      h[k] = top * (0.55 + (0.45 * s) / length);
      x += Math.cos(a);
      y += Math.sin(a);
      a += bend;
    }
  }
  return h;
}

/** Small round stones, each with its own tint. */
function pebbles() {
  const height = new Float32Array(GROUND * GROUND);
  const tint = new Float32Array(GROUND * GROUND);
  const rand = mulberry32(71);
  for (let i = 0; i < 9000; i++) {
    const cx = rand() * GROUND;
    const cy = rand() * GROUND;
    const r = 2 + rand() ** 3 * 7;
    const shade = rand();
    const top = 0.45 + rand() * 0.55;
    for (let y = -Math.ceil(r); y <= r; y++) {
      for (let x = -Math.ceil(r); x <= r; x++) {
        const d = (x * x + y * y) / (r * r);
        if (d > 1) continue;
        const k =
          (Math.floor(cy + y) & (GROUND - 1)) * GROUND + (Math.floor(cx + x) & (GROUND - 1));
        const dome = top * Math.sqrt(1 - d * 0.85);
        if (dome > height[k]) {
          height[k] = dome;
          tint[k] = shade;
        }
      }
    }
  }
  return { height, tint };
}

export function groundTextures() {
  const data = new Uint8Array(GROUND * GROUND * 4 * 4);
  const paint = (layer: number, at: (u: number, v: number) => [RGB, number]) => {
    let k = layer * GROUND * GROUND * 4;
    for (let y = 0; y < GROUND; y++) {
      for (let x = 0; x < GROUND; x++) {
        const [c, h] = at(x / GROUND, y / GROUND);
        data[k++] = c[0];
        data[k++] = c[1];
        data[k++] = c[2];
        data[k++] = Math.max(0, Math.min(255, h * 255));
      }
    }
  };
  const soft = tileFbm(11, 4, 5);
  const fine = tileFbm(23, 32, 4);
  const turf = lyingBlades();
  paint(0, (u, v) => {
    const k = Math.floor(v * GROUND) * GROUND + Math.floor(u * GROUND);
    const h = turf[k] * 0.8 + fine(u, v) * 0.2;
    const c = blend([44, 54, 26], [126, 134, 68], step(0.1, 0.95, h));
    return [blend(c, [150, 134, 84], step(0.5, 0.75, soft(u, v)) * 0.45), h];
  });
  const crack = tileFbm(51, 5, 5);
  const strata = tileFbm(61, 3, 4);
  paint(1, (u, v) => {
    const ridge = 1 - Math.abs(crack(u, v) * 2 - 1);
    const cracks = step(0.9, 0.995, ridge);
    const h = strata(u, v) * 0.55 + fine(u, v) * 0.45 - cracks * 0.45;
    const c = blend([88, 80, 70], [168, 156, 138], step(0.2, 0.75, h));
    return [blend(c, [46, 41, 36], cracks * 0.75), h + 0.1];
  });
  paint(2, (u, v) => {
    const ripple = 0.5 + 0.5 * Math.sin((v * 14 + soft(u, v) * 2.2) * Math.PI * 2);
    const h = ripple * 0.4 + fine(u, v) * 0.6;
    return [blend([186, 160, 118], [232, 212, 172], step(0.2, 0.8, h)), h];
  });
  const stones = pebbles();
  paint(3, (u, v) => {
    const k = Math.floor(v * GROUND) * GROUND + Math.floor(u * GROUND);
    const h = stones.height[k] * 0.8 + fine(u, v) * 0.2;
    const c = blend([84, 78, 69], [172, 163, 147], h);
    return [blend(c, [128, 110, 88], stones.tint[k] * 0.5), h];
  });
  const t = new DataArrayTexture(data, GROUND, GROUND, 4);
  t.format = RGBAFormat;
  return finish(t, true);
}

/** Ripples for water: xy slope in red and green, plain noise in blue and alpha. */
export function rippleTexture() {
  const n = 256;
  const a = tileFbm(91, 6, 5);
  const b = tileFbm(97, 5, 5);
  const c = tileFbm(103, 8, 4);
  const h = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) h[y * n + x] = a(x / n, y / n);
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const k = y * n + x;
      const dx = h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)];
      const dy = h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x];
      data[k * 4] = 128 + Math.max(-127, Math.min(127, dx * 1500));
      data[k * 4 + 1] = 128 + Math.max(-127, Math.min(127, dy * 1500));
      data[k * 4 + 2] = b(x / n, y / n) * 255;
      data[k * 4 + 3] = c(x / n, y / n) * 255;
    }
  }
  return finish(new DataTexture(data, n, n, RGBAFormat), false);
}

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  return finish(new CanvasTexture(c), srgb);
}

/** See-through picture whose clear pixels keep a leaf colour, so edges never turn dark. */
function cutout(size: number, fill: RGB, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  draw(g);
  const src = g.getImageData(0, 0, size, size).data;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = ((size - 1 - y) * size + x) * 4;
      const to = (y * size + x) * 4;
      const clear = src[from + 3] < 90;
      for (let k = 0; k < 3; k++) data[to + k] = clear ? fill[k] : src[from + k];
      data[to + 3] = src[from + 3];
    }
  }
  return finish(new DataTexture(data, size, size, RGBAFormat), true);
}

/** Asphalt, 8 m wide by 12 m long: worn tyre tracks, edge lines and a dashed centre line. */
export function roadTexture() {
  const w = 512;
  const h = 768;
  return canvas(w, h, (g) => {
    const image = g.createImageData(w, h);
    const grain = tileNoise(5, 256);
    const patch = tileFbm(7, 3, 5);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const u = x / w;
        const v = y / h;
        const track = Math.exp(-(((Math.abs(Math.abs(u - 0.5) - 0.25) - 0.09) / 0.04) ** 2));
        const seam = 1 - Math.abs(patch(u, v) * 2 - 1) > 0.987 ? -16 : 0;
        const s =
          62 + (grain(u * 256, v * 256) - 0.5) * 34 + (patch(v, u) - 0.5) * 30 - track * 9 + seam;
        image.data.set([s, s * 1.0, s * 1.03, 255], (y * w + x) * 4);
      }
    }
    g.putImageData(image, 0, 0);
    const rand = mulberry32(9);
    const line = (x: number, y: number, lw: number, lh: number, color: string) => {
      g.fillStyle = color;
      g.fillRect(x, y, lw, lh);
      // Worn paint.
      g.fillStyle = "rgba(62,62,64,0.55)";
      for (let i = 0; i < (lw * lh) / 26; i++) {
        g.fillRect(x + rand() * lw, y + rand() * lh, 1 + rand() * 2, 1 + rand() * 3);
      }
    };
    line(w * 0.055, 0, 10, h, "#e6e3da");
    line(w * 0.945 - 10, 0, 10, h, "#e6e3da");
    line(w / 2 - 6, h * 0.15, 12, h * 0.36, "#e8b23a");
    line(w / 2 - 6, h * 0.65, 12, h * 0.2, "#e8b23a");
  });
}

/** A clump of leaves on a clear background. */
export function leafTexture() {
  return cutout(256, [66, 92, 30], (g) => {
    const rand = mulberry32(21);
    for (let i = 0; i < 300; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * 104;
      const light = i / 300;
      g.save();
      g.translate(128 + Math.cos(a) * r, 128 + Math.sin(a) * r);
      g.rotate(rand() * Math.PI * 2);
      const l = 34 + light * 52 + rand() * 18;
      g.fillStyle = `rgb(${l * 1.02 + 6}, ${l * 1.38 + 16}, ${l * 0.42})`;
      g.beginPath();
      g.ellipse(0, 0, 13 + rand() * 6, 5.5 + rand() * 3, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(210,225,140,0.35)";
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(-13, 0);
      g.lineTo(13, 0);
      g.stroke();
      g.restore();
    }
  });
}

/** One fir branch, stem at the bottom, tip at the top. */
export function needleTexture() {
  return cutout(256, [34, 66, 36], (g) => {
    const rand = mulberry32(33);
    const twig = (x0: number, y0: number, angle: number, length: number, depth: number) => {
      const x1 = x0 + Math.sin(angle) * length;
      const y1 = y0 - Math.cos(angle) * length;
      g.strokeStyle = "#4a3a28";
      g.lineWidth = depth === 0 ? 5 : 2.2;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
      const count = length * (depth === 0 ? 0.6 : 0.95);
      for (let i = 0; i < count; i++) {
        const t = i / count;
        const side = i % 2 ? 1 : -1;
        const a = angle + side * (0.7 + rand() * 0.4);
        const l = (depth === 0 ? 10 : 11) * (1 - t * 0.5);
        const s = 40 + rand() * 56 + t * 22;
        g.strokeStyle = `rgb(${s * 0.62}, ${s * 1.12 + 10}, ${s * 0.6 + 4})`;
        g.lineWidth = 2.6;
        g.beginPath();
        g.moveTo(mix(x0, x1, t), mix(y0, y1, t));
        g.lineTo(mix(x0, x1, t) + Math.sin(a) * l, mix(y0, y1, t) - Math.cos(a) * l);
        g.stroke();
      }
      if (depth > 0) return;
      for (let i = 1; i < 8; i++) {
        const t = i / 8;
        for (const side of [-1, 1]) {
          const reach = (84 * (1 - t) + 20) * (0.75 + rand() * 0.4);
          twig(mix(x0, x1, t), mix(y0, y1, t), angle + side * (0.95 - t * 0.35), reach, 1);
        }
      }
    };
    twig(128, 254, 0, 226, 0);
  });
}

export function barkTexture() {
  return canvas(128, 256, (g) => {
    const image = g.createImageData(128, 256);
    const n = tileNoise(41, 32);
    const f = tileFbm(43, 8, 4);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 128; x++) {
        const s =
          n((x / 128) * 32, (y / 256) * 8 + f(x / 128, y / 256)) * 0.6 + f(x / 128, y / 256) * 0.4;
        image.data.set([50 + s * 74, 38 + s * 60, 28 + s * 46, 255], (y * 128 + x) * 4);
      }
    }
    g.putImageData(image, 0, 0);
  });
}

/** Clay roof tiles in overlapping rows. */
export function tileTexture() {
  return canvas(256, 256, (g) => {
    const rand = mulberry32(55);
    for (let row = 0; row < 8; row++) {
      for (let col = -1; col < 9; col++) {
        const x = col * 32 + (row % 2) * 16;
        const y = row * 32;
        const l = 0.75 + rand() * 0.4;
        const shade = g.createLinearGradient(x, 0, x + 32, 0);
        const tone = (k: number) => `rgb(${168 * k * l}, ${82 * k * l}, ${54 * k * l})`;
        shade.addColorStop(0, tone(0.5));
        shade.addColorStop(0.45, tone(1.15));
        shade.addColorStop(1, tone(0.55));
        g.fillStyle = shade;
        g.fillRect(x, y, 32, 32);
        g.fillStyle = "rgba(20,8,4,0.55)";
        g.fillRect(x, y + 28, 32, 4);
      }
    }
  });
}

export function plasterTexture() {
  return canvas(256, 256, (g) => {
    const image = g.createImageData(256, 256);
    const f = tileFbm(81, 4, 6);
    const grain = tileNoise(83, 128);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const s = 205 + (f(x / 256, y / 256) - 0.5) * 70 + (grain(x / 2, y / 2) - 0.5) * 24;
        image.data.set([s, s * 0.985, s * 0.95, 255], (y * 256 + x) * 4);
      }
    }
    g.putImageData(image, 0, 0);
  });
}
