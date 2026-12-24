/** Every vehicle, modelled in code. Bodies are smooth shells swept through cross-sections. */
import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { ModelId } from "./catalog";

const paint = (color: string, metal = 0.35) =>
  new MeshPhysicalMaterial({
    color,
    metalness: metal,
    roughness: 0.38,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.25,
  });
const plain = (color: string, roughness: number, metalness = 0, env = 1) =>
  new MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: env });

/** Shared finishes. Lamps glow brighter at night. */
export const finish = {
  glass: plain("#070b0e", 0.04, 0.1, 1.7),
  trim: plain("#101113", 0.5, 0.2),
  rubber: plain("#0c0c0d", 0.88),
  metal: plain("#c9ccd0", 0.24, 1),
  dark: plain("#2a2c30", 0.34, 0.9),
  leather: plain("#3a2117", 0.6),
  wood: plain("#7a4a26", 0.45),
  white: paint("#eceae3", 0),
  headlamp: new MeshStandardMaterial({
    color: "#fff6e0",
    emissive: "#fff0d0",
    emissiveIntensity: 1.6,
    roughness: 0.1,
  }),
  taillamp: new MeshStandardMaterial({
    color: "#5a0505",
    emissive: "#ff1a10",
    emissiveIntensity: 1.6,
    roughness: 0.15,
  }),
};

/** One cross-section: half width, lowest and highest point at distance z along the body. */
type Station = [z: number, w: number, lo: number, hi: number];

type ShellOptions = {
  /** Below 1 squares the section off; 1 is an ellipse. */
  square?: number;
  /** How much the sides tuck in at the bottom, 0 to 1. */
  tuck?: number;
  arches?: { z: number; y: number; r: number }[];
  /** Raises the body over the wheels. */
  fender?: number;
  along?: number;
  around?: number;
};

function curve(values: number[], t: number) {
  const n = values.length - 1;
  const f = Math.min(n - 1e-6, Math.max(0, t * n));
  const i = Math.floor(f);
  const u = f - i;
  const p1 = values[i];
  const p2 = values[i + 1];
  const p0 = i > 0 ? values[i - 1] : p1 * 2 - p2;
  const p3 = i < n - 1 ? values[i + 2] : p2 * 2 - p1;
  // Flattened tangents, so the surface never overshoots into bulges.
  const slope = (a: number, b: number, c: number) =>
    (b - a) * (c - b) <= 0 ? 0 : (2 * (b - a) * (c - b)) / (c - a);
  const m1 = slope(p0, p1, p2);
  const m2 = slope(p1, p2, p3);
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    p1 * (2 * u3 - 3 * u2 + 1) + m1 * (u3 - 2 * u2 + u) + p2 * (3 * u2 - 2 * u3) + m2 * (u3 - u2)
  );
}

type Face = { z: number; h: number; side: number };

/**
 * Sweeps cross-sections into a closed shell. `split` sends each patch to a material slot, so one
 * smooth surface can be part paint and part glass.
 */
function shell(stations: Station[], o: ShellOptions = {}, split?: (f: Face) => number) {
  const { square = 0.6, tuck = 0.12, arches = [], fender = 0, along = 72, around = 28 } = o;
  const col = (k: number) => stations.map((s) => s[k]);
  const [zs, ws, los, his] = [col(0), col(1), col(2), col(3)];
  const position: number[] = [];
  const slots: number[][] = [[], []];
  const info: Face[] = [];
  for (let i = 0; i <= along; i++) {
    const t = i / along;
    const z = curve(zs, t);
    const w = curve(ws, t);
    const lo = curve(los, t);
    const hi = curve(his, t);
    let arch = lo;
    let over = 0;
    for (const a of arches) {
      const d = Math.abs(z - a.z);
      if (d < a.r) arch = Math.max(arch, a.y + Math.sqrt(a.r * a.r - d * d));
      over = Math.max(over, Math.exp(-((d / (a.r * 1.15)) ** 2)));
    }
    for (let j = 0; j <= around; j++) {
      const a = Math.PI * (j / around);
      const c = Math.cos(a);
      const s = Math.sin(a);
      const h = Math.pow(s, square * 1.15);
      const y0 = lo + (hi - lo) * h;
      const side = Math.sign(c) * Math.pow(Math.abs(c), square);
      const edge = Math.abs(side);
      const x = side * w * (1 - tuck * (1 - h) ** 3) + side * over * fender * 0.35 * (1 - h);
      const y = Math.max(y0, Math.min(arch, hi)) + fender * over * edge ** 2 * h * 1.2;
      position.push(x, y, z);
      info.push({ z, h, side });
    }
  }
  const row = around + 1;
  for (let i = 0; i < along; i++) {
    for (let j = 0; j < around; j++) {
      const a = i * row + j;
      const b = a + row;
      const m = info[a];
      const q = info[b + 1];
      const slot = split
        ? split({ z: (m.z + q.z) / 2, h: (m.h + q.h) / 2, side: (m.side + q.side) / 2 })
        : 0;
      slots[slot].push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  for (const [i, flip] of [
    [0, true],
    [along, false],
  ] as const) {
    const centre = position.length / 3;
    const start = i * row;
    let y = 0;
    for (let j = 0; j < row; j++) y += position[(start + j) * 3 + 1] / row;
    position.push(0, y, position[start * 3 + 2]);
    for (let j = 0; j < around; j++) {
      const tri = [centre, start + j, start + j + 1];
      slots[0].push(...(flip ? tri.reverse() : tri));
    }
    const floor = [centre, start + row - 1, start];
    slots[0].push(...(flip ? floor.reverse() : floor));
  }
  const build = (index: number[]) => {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(position, 3));
    g.setIndex([...index]);
    return g;
  };
  // Normals come from the whole surface, so the join between paint and glass stays smooth.
  const whole = build([...slots[0], ...slots[1]]);
  whole.computeVertexNormals();
  // Direction check: a point on the roof has to face up.
  const mid = Math.floor(along / 2) * row + Math.floor(around / 2);
  const inside = whole.attributes.normal.getY(mid) < 0;
  if (inside) {
    const n = whole.attributes.normal;
    for (let k = 0; k < n.array.length; k++) n.array[k] *= -1;
  }
  return slots.map((index) => {
    const oriented = inside ? index.slice().reverse() : index;
    const g = build(oriented);
    g.setAttribute("normal", whole.attributes.normal);
    return g;
  });
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0) =>
  new BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z);
const ball = (rx: number, ry: number, rz: number, x: number, y: number, z: number) =>
  new SphereGeometry(1, 20, 14).scale(rx, ry, rz).translate(x, y, z);
const tube = (r: number, ...points: [number, number, number][]) =>
  new TubeGeometry(
    new CatmullRomCurve3(
      points.map((p) => new Vector3(...p)),
      false,
      "catmullrom",
      0.2,
    ),
    points.length * 8,
    r,
    8,
  );
const mirror = (make: (side: number) => BufferGeometry) => [make(-1), make(1)];

type Parts = Map<Material, BufferGeometry[]>;

function assemble(parts: Parts) {
  const group = new Group();
  for (const [material, list] of parts) {
    const flat = list.map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      for (const name of Object.keys(n.attributes)) {
        if (name !== "position" && name !== "normal") n.deleteAttribute(name);
      }
      return n;
    });
    const mesh = new Mesh(mergeGeometries(flat), material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

function kit() {
  const parts: Parts = new Map();
  return {
    parts,
    add(material: Material, ...geos: BufferGeometry[]) {
      parts.set(material, [...(parts.get(material) ?? []), ...geos]);
    },
  };
}

type WheelStyle = { r: number; width: number; spokes: number; knobs: boolean };

function wheel({ r, width, spokes, knobs }: WheelStyle) {
  const k = kit();
  const w = width / 2;
  const rim = r * (knobs ? 0.56 : 0.7);
  const profile = [
    [rim, -w * 0.82],
    [r * 0.93, -w],
    [r * 0.99, -w * 0.72],
    [r, 0],
    [r * 0.99, w * 0.72],
    [r * 0.93, w],
    [rim, w * 0.82],
  ].map(([x, y]) => new Vector2(x, y));
  k.add(finish.rubber, new LatheGeometry(profile, 36).rotateZ(Math.PI / 2));
  if (knobs) {
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      k.add(
        finish.rubber,
        new BoxGeometry(width * 0.42, 0.05, 0.07)
          .translate(((i % 2) - 0.5) * width * 0.5, r, 0)
          .rotateX(a),
      );
    }
  }
  k.add(
    finish.dark,
    new CylinderGeometry(rim, rim, width * 0.7, 28, 1, true).rotateZ(Math.PI / 2),
    new CylinderGeometry(rim * 0.62, rim * 0.62, width * 0.2, 24).rotateZ(Math.PI / 2),
  );
  for (const side of [-1, 1]) {
    k.add(
      finish.metal,
      new TorusGeometry(rim * 0.98, r * 0.035, 8, 36)
        .rotateY(Math.PI / 2)
        .translate(side * w * 0.84, 0, 0),
      ball(width * 0.14, rim * 0.2, rim * 0.2, side * w * 0.62, 0, 0),
    );
    for (let i = 0; i < spokes; i++) {
      for (const split of [-0.11, 0.11]) {
        k.add(
          finish.metal,
          new BoxGeometry(width * 0.12, rim * 0.92, rim * 0.13)
            .translate(side * w * 0.66, rim * 0.5, 0)
            .rotateX((i / spokes) * Math.PI * 2 + split),
        );
      }
    }
  }
  return assemble(k.parts);
}

export type VehicleModel = {
  root: Group;
  /** Turning wheels; the first two steer. */
  wheels: Group[];
  wheelRadius: number;
};

function onWheels(
  body: Group,
  style: WheelStyle,
  x: number,
  front: number,
  back: number,
): VehicleModel {
  const root = new Group();
  root.add(body);
  const proto = wheel(style);
  const wheels = [
    [-x, front],
    [x, front],
    [-x, back],
    [x, back],
  ].map(([wx, wz]) => {
    const g = new Group();
    g.position.set(wx, style.r, wz);
    g.rotation.order = "YXZ";
    g.add(...proto.clone().children);
    root.add(g);
    return g;
  });
  return { root, wheels, wheelRadius: style.r };
}

function roadster(color = "#c8102e"): VehicleModel {
  const k = kit();
  const body = paint(color, 0.45);
  const r = 0.35;
  const arches = [
    { z: 1.34, y: r, r: 0.42 },
    { z: -1.3, y: r, r: 0.43 },
  ];
  const [main, seams] = shell(
    [
      [2.2, 0.62, 0.27, 0.46],
      [2.12, 0.8, 0.21, 0.53],
      [1.85, 0.89, 0.17, 0.62],
      [1.34, 0.93, 0.16, 0.72],
      [0.7, 0.9, 0.16, 0.81],
      [0.0, 0.89, 0.16, 0.86],
      [-0.7, 0.92, 0.17, 0.91],
      [-1.3, 0.96, 0.18, 0.96],
      [-1.8, 0.93, 0.24, 0.96],
      [-2.12, 0.84, 0.34, 0.92],
      [-2.2, 0.72, 0.42, 0.84],
    ],
    { square: 0.52, tuck: 0.14, arches, fender: 0.055, along: 220, around: 36 },
    // Shut lines of the doors and boot.
    ({ z, h, side }) =>
      (h < 0.86 &&
        Math.abs(side) > 0.55 &&
        (Math.abs(z - 0.66) < 0.01 || Math.abs(z + 0.5) < 0.01)) ||
      (h > 0.8 && Math.abs(z + 1.86) < 0.01)
        ? 1
        : 0,
  );
  k.add(body, main);
  k.add(finish.trim, seams);
  const [roof, glass] = shell(
    [
      [1.02, 0.5, 0.74, 0.76],
      [0.62, 0.68, 0.76, 0.99],
      [0.15, 0.72, 0.78, 1.2],
      [-0.35, 0.71, 0.8, 1.24],
      [-0.9, 0.64, 0.84, 1.14],
      [-1.5, 0.5, 0.88, 0.99],
      [-1.75, 0.4, 0.88, 0.93],
    ],
    { square: 0.7, tuck: -0.12, along: 60, around: 28 },
    ({ z, h }) => ((h > 0.93 && z < 0.12 && z > -0.8) || Math.abs(z + 0.42) < 0.05 ? 0 : 1),
  );
  k.add(finish.trim, roof);
  k.add(finish.glass, glass);
  k.add(
    finish.trim,
    box(1.2, 0.3, 3.5, 0, 0.36, 0),
    box(1.36, 0.03, 0.3, 0, 0.19, 2.02),
    box(0.92, 0.12, 0.1, 0, 0.36, 2.165),
    ...mirror((s) => ball(0.13, 0.055, 0.1, s * 0.64, 0.36, 2.06)),
    box(1.5, 0.2, 0.24, 0, 0.33, -2.05),
    ...[-0.5, -0.25, 0, 0.25, 0.5].map((x) => box(0.025, 0.16, 0.34, x, 0.27, -2.08)),
    ...mirror((s) => box(0.09, 0.05, 1.7, s * 0.88, 0.19, 0)),
    ...mirror((s) => ball(0.02, 0.1, 0.2, s * 0.905, 0.58, -0.62)),
    ...mirror((s) => box(0.05, 0.17, 0.09, s * 0.58, 1.05, -1.98, 0.2)),
    // Spoiler.
    new ExtrudeGeometry(
      new Shape([
        new Vector2(-0.17, 0),
        new Vector2(-0.02, 0.028),
        new Vector2(0.15, 0.012),
        new Vector2(0.17, 0),
        new Vector2(0, -0.006),
      ]),
      { depth: 1.7, bevelEnabled: false },
    )
      .rotateY(Math.PI / 2)
      .translate(-0.85, 1.15, -2.0),
  );
  k.add(
    body,
    ...mirror((s) => ball(0.12, 0.065, 0.09, s * 0.93, 0.97, 0.52)),
    ...mirror((s) => box(0.16, 0.025, 0.05, s * 0.82, 0.93, 0.5)),
  );
  k.add(
    finish.headlamp,
    ...mirror((s) => ball(0.16, 0.022, 0.15, s * 0.6, 0.548, 2.0)),
    ...mirror((s) => ball(0.11, 0.01, 0.04, s * 0.66, 0.44, 2.14)),
  );
  k.add(
    finish.taillamp,
    box(1.3, 0.035, 0.05, 0, 0.77, -2.185),
    ...mirror((s) => ball(0.2, 0.042, 0.05, s * 0.55, 0.77, -2.17)),
  );
  k.add(
    finish.metal,
    ...mirror((s) =>
      new CylinderGeometry(0.055, 0.06, 0.16, 16, 1, true)
        .rotateX(Math.PI / 2)
        .translate(s * 0.32, 0.36, -2.2),
    ),
  );
  return onWheels(assemble(k.parts), { r, width: 0.27, spokes: 5, knobs: false }, 0.83, 1.34, -1.3);
}

function jeep(color: string, roofColor: string, patrol: boolean): VehicleModel {
  const k = kit();
  const body = paint(color, 0.15);
  const top = paint(roofColor, 0.05);
  const r = 0.43;
  const arches = [
    { z: 1.12, y: r, r: 0.54 },
    { z: -1.12, y: r, r: 0.54 },
  ];
  const [main, seams] = shell(
    [
      [1.78, 0.6, 0.55, 0.96],
      [1.7, 0.74, 0.48, 1.05],
      [1.2, 0.8, 0.46, 1.1],
      [0.55, 0.82, 0.46, 1.14],
      [0, 0.84, 0.46, 1.14],
      [-1.2, 0.84, 0.46, 1.14],
      [-1.68, 0.82, 0.5, 1.13],
      [-1.76, 0.76, 0.56, 1.06],
    ],
    { square: 0.24, tuck: 0.05, arches, fender: 0.03, along: 170, around: 36 },
    ({ z, h, side }) =>
      (h < 0.9 &&
        Math.abs(side) > 0.8 &&
        [0.52, -0.36, -1.0].some((p) => Math.abs(z - p) < 0.011)) ||
      (h > 0.9 && Math.abs(z - 0.72) < 0.011)
        ? 1
        : 0,
  );
  k.add(body, main);
  k.add(finish.trim, seams);
  const pillars = [0.5, -0.36, -1.0, -1.66];
  const [frame, glass] = shell(
    [
      [0.72, 0.72, 1.1, 1.14],
      [0.62, 0.74, 1.1, 1.3],
      [0.36, 0.73, 1.1, 1.78],
      [0, 0.73, 1.1, 1.84],
      [-1.0, 0.73, 1.1, 1.84],
      [-1.62, 0.72, 1.1, 1.8],
      [-1.72, 0.7, 1.1, 1.66],
    ],
    { square: 0.22, tuck: -0.09, along: 80, around: 36 },
    ({ z, h, side }) => {
      if (h > 0.88 && z < 0.34) return 0;
      if (Math.abs(side) > 0.9 && pillars.some((p) => Math.abs(z - p) < 0.06)) return 0;
      return z < -1.66 && Math.abs(side) > 0.8 ? 0 : 1;
    },
  );
  k.add(top, frame);
  k.add(finish.glass, glass);
  k.add(
    finish.trim,
    box(1.1, 0.4, 3.0, 0, 0.62, 0),
    box(1.62, 0.17, 0.2, 0, 0.6, 1.84),
    box(1.6, 0.16, 0.18, 0, 0.62, -1.82),
    box(0.8, 0.24, 0.05, 0, 0.86, 1.775),
    // Flared arches.
    ...arches.flatMap((a) =>
      mirror((s) =>
        new TorusGeometry(a.r, 0.055, 8, 24, Math.PI)
          .rotateY(Math.PI / 2)
          .scale(1.9, 1, 1)
          .translate(s * 0.84, a.y, a.z),
      ),
    ),
    ...mirror((s) => box(0.16, 0.07, 1.15, s * 0.86, 0.46, 0)),
    ...mirror((s) => ball(0.05, 0.12, 0.09, s * 0.95, 1.28, 0.52)),
  );
  k.add(
    finish.metal,
    ...[-0.3, -0.18, -0.06, 0.06, 0.18, 0.3].map((x) => box(0.035, 0.2, 0.04, x, 0.86, 1.8)),
    ...mirror((s) => new TorusGeometry(0.125, 0.018, 8, 24).translate(s * 0.56, 0.87, 1.775)),
    tube(0.028, [-0.5, 0.62, 1.92], [-0.46, 1.0, 1.97], [0.46, 1.0, 1.97], [0.5, 0.62, 1.92]),
  );
  k.add(finish.headlamp, ...mirror((s) => ball(0.115, 0.115, 0.05, s * 0.56, 0.87, 1.765)));
  k.add(finish.taillamp, ...mirror((s) => box(0.1, 0.24, 0.05, s * 0.7, 0.92, -1.76)));
  const spare = wheel({ r: 0.4, width: 0.26, spokes: 5, knobs: true });
  for (const m of spare.children as Mesh[]) {
    k.add(
      m.material as Material,
      m.geometry
        .clone()
        .rotateY(Math.PI / 2)
        .translate(0, 1.02, -1.92),
    );
  }
  if (patrol) {
    k.add(
      paint("#16386f", 0.3),
      box(1.7, 0.2, 1.9, 0, 0.86, -0.3),
      box(0.9, 0.02, 0.7, 0, 1.125, 1.2),
    );
    k.add(finish.trim, box(1.2, 0.06, 0.3, 0, 1.87, -0.2));
  } else {
    const rail = (s: number) =>
      tube(0.022, [s * 0.62, 1.93, 0.1], [s * 0.64, 1.95, -0.7], [s * 0.62, 1.93, -1.5]);
    k.add(
      finish.trim,
      ...mirror(rail),
      ...[0.1, -0.3, -0.7, -1.1, -1.5].map((z) =>
        tube(0.018, [-0.62, 1.94, z], [0, 1.94, z], [0.62, 1.94, z]),
      ),
    );
    k.add(finish.leather, box(0.7, 0.22, 0.5, 0.12, 2.06, -0.95));
    k.add(finish.wood, box(0.4, 0.26, 0.44, -0.3, 2.08, -0.35));
  }
  return onWheels(assemble(k.parts), { r, width: 0.3, spokes: 5, knobs: true }, 0.8, 1.12, -1.12);
}

function buggy(): VehicleModel {
  const k = kit();
  const body = paint("#f2a200", 0.2);
  const frame = finish.dark;
  const [nose] = shell(
    [
      [1.75, 0.16, 0.58, 0.68],
      [1.5, 0.36, 0.5, 0.86],
      [1.0, 0.5, 0.46, 0.98],
      [0.5, 0.56, 0.44, 1.02],
      [0.38, 0.55, 0.44, 0.98],
    ],
    { square: 0.6, tuck: 0.2, along: 40 },
  );
  k.add(body, nose);
  k.add(
    body,
    ...mirror((s) => ball(0.09, 0.24, 0.72, s * 0.6, 0.62, -0.35)),
    ...mirror((s) => ball(0.16, 0.035, 0.42, s * 0.92, 1.04, 1.28)),
    ...mirror((s) => ball(0.2, 0.035, 0.45, s * 0.92, 1.2, -1.2)),
  );
  k.add(finish.trim, box(1.15, 0.08, 2.4, 0, 0.44, -0.3), box(0.9, 0.05, 1.0, 0, 1.86, -0.35));
  for (const s of [-1, 1]) {
    k.add(
      frame,
      tube(
        0.035,
        [s * 0.5, 0.95, 0.75],
        [s * 0.52, 1.55, 0.3],
        [s * 0.48, 1.86, 0.02],
        [s * 0.48, 1.86, -0.75],
        [s * 0.5, 1.3, -1.2],
        [s * 0.4, 0.7, -1.65],
      ),
      tube(
        0.03,
        [s * 0.58, 0.5, 0.6],
        [s * 0.64, 0.95, 0.1],
        [s * 0.6, 1.0, -0.8],
        [s * 0.45, 0.6, -1.5],
      ),
      tube(0.03, [s * 0.48, 1.86, -0.75], [s * 0.62, 1.4, -0.75], [s * 0.6, 0.5, -0.75]),
      // Suspension arms.
      tube(0.028, [s * 0.3, 0.6, 1.2], [s * 0.6, 0.58, 1.25], [s * 0.88, 0.5, 1.28]),
      tube(0.028, [s * 0.3, 0.6, -1.2], [s * 0.6, 0.58, -1.2], [s * 0.88, 0.54, -1.2]),
    );
    k.add(
      finish.metal,
      new CylinderGeometry(0.05, 0.05, 0.55, 12).rotateZ(s * 0.5).translate(s * 0.62, 0.86, 1.22),
      new CylinderGeometry(0.055, 0.055, 0.6, 12)
        .rotateZ(s * 0.45)
        .translate(s * 0.64, 0.95, -1.15),
      tube(0.04, [s * 0.2, 0.9, -1.35], [s * 0.3, 1.1, -1.7], [s * 0.3, 1.2, -1.95]),
    );
    k.add(
      finish.trim,
      box(0.42, 0.14, 0.45, s * 0.27, 0.6, -0.2),
      new BoxGeometry(0.4, 0.72, 0.12).rotateX(-0.2).translate(s * 0.27, 0.95, -0.48),
      ball(0.13, 0.1, 0.06, s * 0.27, 1.4, -0.57),
    );
  }
  k.add(
    finish.dark,
    box(0.55, 0.4, 0.6, 0, 0.75, -1.25),
    new CylinderGeometry(0.16, 0.16, 0.3, 16).rotateX(Math.PI / 2).translate(0, 1.05, -1.25),
    new TorusGeometry(0.15, 0.018, 8, 20).rotateX(-0.4).translate(-0.27, 1.05, 0.25),
  );
  k.add(
    finish.headlamp,
    ...mirror((s) => ball(0.1, 0.1, 0.05, s * 0.24, 0.82, 1.55)),
    ...[-0.33, -0.11, 0.11, 0.33].map((x) => ball(0.075, 0.075, 0.04, x, 1.95, 0.05)),
  );
  k.add(finish.taillamp, ...mirror((s) => ball(0.07, 0.07, 0.04, s * 0.36, 0.98, -1.66)));
  return onWheels(
    assemble(k.parts),
    { r: 0.5, width: 0.4, spokes: 6, knobs: true },
    0.98,
    1.28,
    -1.2,
  );
}

type HullStation = [z: number, w: number, keel: number, deck: number];

/** V-shaped hull with an inset deck. */
function hull(stations: HullStation[], flare: number) {
  const along = 48;
  const around = 20;
  const col = (k: number) => stations.map((s) => s[k]);
  const [zs, ws, ks, ds] = [col(0), col(1), col(2), col(3)];
  const skin: number[] = [];
  const deck: number[] = [];
  const skinIndex: number[] = [];
  const deckIndex: number[] = [];
  for (let i = 0; i <= along; i++) {
    const t = i / along;
    const z = curve(zs, t);
    const w = curve(ws, t);
    const keel = curve(ks, t);
    const top = curve(ds, t);
    for (let j = 0; j <= around; j++) {
      const u = (j / around) * 2 - 1;
      const v = Math.abs(u);
      skin.push(Math.sign(u) * w * v ** flare, keel + (top - keel) * v ** 1.7, z);
    }
    deck.push(-w * 0.97, top - 0.05, z, w * 0.97, top - 0.05, z);
  }
  const row = around + 1;
  for (let i = 0; i < along; i++) {
    for (let j = 0; j < around; j++) {
      const a = i * row + j;
      skinIndex.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
    const d = i * 2;
    deckIndex.push(d, d + 1, d + 2, d + 1, d + 3, d + 2);
  }
  // Close the stern, whichever end of the list it is on.
  const stern = zs[0] < zs[zs.length - 1] ? 0 : along;
  const centre = skin.length / 3;
  skin.push(0, curve(ds, stern / along), curve(zs, stern / along));
  for (let j = 0; j < around; j++) {
    const a = stern * row + j;
    skinIndex.push(centre, a, a + 1, centre, a + 1, a);
  }
  const make = (p: number[], index: number[]) => {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(p, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  };
  const outside = make(skin, skinIndex);
  // The keel has to face down.
  const keelAt = Math.floor(along / 2) * row + around / 2;
  if (outside.attributes.normal.getY(keelAt) > 0) {
    outside.setIndex(skinIndex.slice().reverse());
    outside.computeVertexNormals();
  }
  const floor = make(deck, deckIndex);
  if (floor.attributes.normal.getY(4) < 0) {
    floor.setIndex(deckIndex.slice().reverse());
    floor.computeVertexNormals();
  }
  return { outside, floor };
}

function outboard(x: number, z: number) {
  return {
    cowl: ball(0.19, 0.24, 0.28, x, 0.92, z - 0.12),
    leg: box(0.1, 0.95, 0.2, x, 0.32, z - 0.14),
  };
}

function speedboat(): VehicleModel {
  const k = kit();
  const red = paint("#0b2f6b", 0.4);
  const { outside, floor } = hull(
    [
      [-2.5, 0.86, -0.28, 0.52],
      [-1.2, 0.95, -0.32, 0.55],
      [0.4, 0.95, -0.32, 0.62],
      [1.8, 0.68, -0.18, 0.72],
      [2.9, 0.26, 0.2, 0.82],
      [3.4, 0.02, 0.62, 0.86],
    ],
    0.62,
  );
  k.add(red, outside);
  k.add(finish.wood, floor);
  const [bow] = shell(
    [
      [3.3, 0.03, 0.8, 0.86],
      [2.6, 0.36, 0.72, 0.95],
      [1.6, 0.74, 0.62, 1.0],
      [0.75, 0.88, 0.58, 0.98],
    ],
    { square: 0.9, tuck: 0, along: 40 },
  );
  k.add(finish.white, bow);
  const [, screen] = shell(
    [
      [1.25, 0.5, 0.94, 0.97],
      [0.95, 0.7, 0.92, 1.22],
      [0.7, 0.78, 0.9, 1.34],
      [0.66, 0.78, 0.9, 1.34],
    ],
    { square: 0.6, tuck: 0, along: 24 },
    () => 1,
  );
  k.add(finish.glass, screen);
  for (const s of [-1, 1]) {
    k.add(
      finish.leather,
      box(0.5, 0.18, 0.5, s * 0.38, 0.74, -0.1),
      new BoxGeometry(0.5, 0.5, 0.12).rotateX(-0.15).translate(s * 0.38, 1.02, -0.36),
    );
    k.add(
      finish.metal,
      tube(0.02, [s * 0.86, 0.6, 0.4], [s * 0.92, 0.76, -0.8], [s * 0.84, 0.58, -2.2]),
    );
    const motor = outboard(s * 0.36, -2.6);
    k.add(finish.white, motor.cowl);
    k.add(finish.dark, motor.leg);
  }
  k.add(finish.leather, box(1.5, 0.24, 0.55, 0, 0.7, -1.7), box(1.5, 0.4, 0.12, 0, 0.92, -2.0));
  return { root: assemble(k.parts), wheels: [], wheelRadius: 1 };
}

function fishingBoat(): VehicleModel {
  const k = kit();
  const { outside, floor } = hull(
    [
      [-2.4, 0.92, -0.3, 0.6],
      [-1.0, 1.05, -0.36, 0.6],
      [0.6, 1.02, -0.34, 0.68],
      [1.8, 0.7, -0.2, 0.84],
      [2.6, 0.3, 0.15, 1.0],
      [2.95, 0.03, 0.6, 1.08],
    ],
    0.45,
  );
  k.add(finish.white, outside);
  k.add(finish.wood, floor);
  const [cabin, glass] = shell(
    [
      [1.0, 0.58, 0.55, 1.4],
      [0.92, 0.62, 0.55, 1.95],
      [0.0, 0.64, 0.55, 2.02],
      [-0.35, 0.62, 0.55, 1.98],
      [-0.42, 0.56, 0.55, 1.9],
    ],
    { square: 0.2, tuck: 0, along: 50, around: 36 },
    ({ h, z, side }) =>
      h > 0.48 &&
      h < 0.86 &&
      z < 0.98 &&
      Math.abs(z - 0.3) > 0.05 &&
      (Math.abs(side) > 0.85 ? z < 0.8 && z > -0.28 : true)
        ? 1
        : 0,
  );
  k.add(paint("#1f6f78", 0.1), cabin, box(2.04, 0.08, 0.05, 0, 0.6, -2.4));
  k.add(finish.glass, glass);
  k.add(finish.white, box(1.5, 0.07, 1.75, 0, 2.05, 0.28));
  k.add(
    finish.metal,
    tube(
      0.022,
      [-0.95, 0.62, 0.9],
      [-0.7, 1.15, 1.7],
      [0, 1.4, 2.75],
      [0.7, 1.15, 1.7],
      [0.95, 0.62, 0.9],
    ),
    tube(0.03, [0, 2.05, -0.2], [0, 2.6, -0.25], [0, 3.1, -0.3]),
    ...mirror((s) => tube(0.014, [s * 0.6, 1.0, -1.9], [s * 0.8, 2.0, -2.5], [s * 1.0, 2.9, -3.3])),
  );
  k.add(
    finish.rubber,
    ...[-1.4, -0.2, 1.0].flatMap((z) =>
      mirror((s) =>
        new TorusGeometry(0.17, 0.07, 8, 18).rotateY(Math.PI / 2).translate(s * 1.06, 0.36, z),
      ),
    ),
  );
  k.add(finish.wood, box(0.6, 0.4, 0.5, 0.45, 0.78, -1.3), box(1.6, 0.08, 0.3, 0, 0.86, -2.05));
  const motor = outboard(0, -2.5);
  k.add(finish.trim, motor.cowl, motor.leg);
  k.add(finish.headlamp, ball(0.07, 0.07, 0.07, 0, 2.18, 0.95));
  return { root: assemble(k.parts), wheels: [], wheelRadius: 1 };
}

function wing(span: number, chord: number, thick: number) {
  const s = new Shape();
  s.moveTo(chord * 0.32, 0);
  s.quadraticCurveTo(chord * 0.3, thick, 0, thick);
  s.quadraticCurveTo(-chord * 0.4, thick * 0.7, -chord * 0.68, 0);
  s.quadraticCurveTo(-chord * 0.2, -thick * 0.35, chord * 0.32, 0);
  return new ExtrudeGeometry(s, {
    depth: span,
    bevelEnabled: true,
    bevelSize: thick * 0.3,
    bevelThickness: thick * 0.8,
    bevelSegments: 3,
    curveSegments: 14,
  })
    .rotateY(-Math.PI / 2)
    .translate(span / 2, 0, 0);
}

/** Smooth ellipse-section body, for the plane and its floats. */
function pod(stations: [z: number, w: number, lo: number, hi: number][], square = 1) {
  const upper = shell(stations, { square, tuck: 0, along: 44, around: 20 })[0];
  // The underside is the same shell turned over and squashed onto the same line.
  const lower = shell(
    stations.map(([z, w, lo, hi]) => [z, w, -lo, -lo + (hi - lo) * 0.62]),
    { square, tuck: 0, along: 44, around: 20 },
  )[0].rotateZ(Math.PI);
  return [upper, lower];
}

export function floatplane() {
  const k = kit();
  const body = paint("#ece8dc", 0.05);
  const trim = paint("#c8402a", 0.25);
  k.add(
    body,
    ...pod([
      [1.22, 0.17, 0, 0.16],
      [1.0, 0.24, 0, 0.23],
      [0.5, 0.29, 0, 0.27],
      [0.0, 0.29, 0, 0.27],
      [-0.6, 0.2, 0.01, 0.2],
      [-1.1, 0.09, 0.03, 0.12],
      [-1.3, 0.04, 0.05, 0.1],
    ]),
  );
  const [cabin, glass] = shell(
    [
      [0.78, 0.18, 0.2, 0.24],
      [0.58, 0.24, 0.2, 0.44],
      [0.3, 0.25, 0.2, 0.52],
      [-0.2, 0.24, 0.18, 0.5],
      [-0.55, 0.16, 0.16, 0.34],
      [-0.75, 0.08, 0.14, 0.2],
    ],
    { square: 0.6, tuck: 0, along: 50 },
    ({ z, h }) => ((h > 0.9 && z < 0.4) || z < -0.32 || Math.abs(z - 0.12) < 0.025 ? 0 : 1),
  );
  k.add(body, cabin, wing(3.5, 0.72, 0.055).translate(0, 0.54, 0.16));
  k.add(finish.glass, glass);
  k.add(
    trim,
    ...mirror((s) => wing(0.42, 0.74, 0.06).translate(s * 1.56, 0.54, 0.16)),
    wing(1.3, 0.38, 0.03).translate(0, 0.12, -1.12),
    new ExtrudeGeometry(
      new Shape([
        new Vector2(0.24, 0),
        new Vector2(-0.1, 0.52),
        new Vector2(-0.26, 0.54),
        new Vector2(-0.22, 0),
      ]),
      {
        depth: 0.025,
        bevelEnabled: true,
        bevelSize: 0.015,
        bevelThickness: 0.012,
        bevelSegments: 2,
      },
    )
      .rotateY(-Math.PI / 2)
      .translate(0.012, 0.08, -1.12),
    ...mirror((s) => box(0.012, 0.05, 1.5, s * 0.286, 0.06, 0.15)),
  );
  k.add(
    finish.dark,
    new CylinderGeometry(0.17, 0.2, 0.1, 24).rotateX(Math.PI / 2).translate(0, 0.05, 1.25),
  );
  for (const s of [-1, 1]) {
    k.add(
      trim,
      ...pod(
        [
          [1.45, 0.02, 0, 0.03],
          [1.2, 0.1, 0, 0.09],
          [0.6, 0.15, 0, 0.11],
          [-0.3, 0.14, 0, 0.1],
          [-1.05, 0.05, 0.02, 0.06],
        ],
        0.75,
      ).map((g) => g.translate(s * 0.64, -0.98, 0)),
    );
    k.add(
      finish.metal,
      tube(0.022, [s * 0.2, -0.06, 0.65], [s * 0.42, -0.45, 0.62], [s * 0.62, -0.9, 0.6]),
      tube(0.022, [s * 0.2, -0.04, -0.2], [s * 0.42, -0.45, -0.2], [s * 0.62, -0.9, -0.2]),
      tube(0.018, [s * 0.26, 0.02, 0.35], [s * 0.7, 0.28, 0.28], [s * 1.12, 0.53, 0.22]),
    );
    k.add(
      finish.rubber,
      new CylinderGeometry(0.075, 0.075, 0.06, 16)
        .rotateZ(Math.PI / 2)
        .translate(s * 0.78, -1.06, 0.1),
    );
  }
  k.add(
    finish.metal,
    tube(0.018, [-0.62, -0.92, 0.6], [0, -0.92, 0.6], [0.62, -0.92, 0.6]),
    tube(0.018, [-0.62, -0.92, -0.2], [0, -0.92, -0.2], [0.62, -0.92, -0.2]),
  );
  const craft = assemble(k.parts);
  const p = kit();
  for (let i = 0; i < 3; i++) {
    p.add(
      finish.trim,
      new SphereGeometry(1, 12, 8)
        .scale(0.055, 0.31, 0.014)
        .rotateY(0.45)
        .translate(0, 0.32, 0)
        .rotateZ((i / 3) * Math.PI * 2),
    );
  }
  p.add(finish.metal, ball(0.085, 0.085, 0.16, 0, 0, 0.03));
  const prop = assemble(p.parts);
  prop.position.set(0, 0.05, 1.32);
  craft.add(prop);
  craft.scale.setScalar(1.35);
  return { craft, prop, livery: { body, trim } };
}

export function buildVehicle(id: ModelId | "patrol"): VehicleModel {
  if (id === "roadster") return roadster();
  if (id === "buggy") return buggy();
  if (id === "speedboat") return speedboat();
  if (id === "boat") return fishingBoat();
  if (id === "patrol") return jeep("#e9ebee", "#e9ebee", true);
  return jeep("#b3491c", "#ded8c8", false);
}
