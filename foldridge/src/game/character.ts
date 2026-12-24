/** Builds a playable character: a sculpted body in layers of clothing, on a skeleton. */
import {
  Bone,
  BufferAttribute,
  Color,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  TorusGeometry,
  Uint16BufferAttribute,
  type BufferGeometry,
  type Material,
} from "three";
import type { Look } from "./characters";
import { block, carve, egg, join, limb, sculpt as mesh, type Field, type V3 } from "./sculpt";

const LASH = new Color("#1a100c");

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** How far the arms stand off the body while it is sculpted. */
const ARM = 0.38;
const HEAD: V3 = [0, 1.652, 0.008];

function measure(look: Look) {
  const sw = 0.15 * look.shoulders;
  const shoulder = [sw, 1.405, -0.012] as const;
  const along = (d: number, z = 0): V3 => [
    shoulder[0] + Math.sin(ARM) * d,
    shoulder[1] - Math.cos(ARM) * d,
    shoulder[2] + z,
  ];
  return {
    shoulder: shoulder as V3,
    elbow: along(0.285, -0.004),
    wrist: along(0.535, 0.012),
    hip: [0.088 * look.hips, 0.925, 0] as V3,
    knee: [0.095, 0.5, 0.008] as V3,
    ankle: [0.1, 0.085, -0.012] as V3,
  };
}
type Frame = ReturnType<typeof measure>;

const torsoField =
  (look: Look, m: Frame): Field =>
  (x, y, z) => {
    const ax = Math.abs(x);
    let d = egg(x, y, z, [0, 1.275, -0.008], [0.148 * look.shoulders, 0.185, 0.105]);
    d = join(d, limb(ax, y, z, [0.03, 1.425, -0.02], m.shoulder, 0.05, 0.047), 0.07);
    d = join(d, egg(x, y, z, [0, 1.09, 0], [0.131 * look.waist, 0.16, 0.095 * look.waist]), 0.08);
    d = join(d, egg(x, y, z, [0, 0.95, -0.008], [0.158 * look.hips, 0.115, 0.112]), 0.08);
    // Shoulder blades, chest and the small of the back.
    d = join(d, egg(ax, y, z, [0.07, 1.31, 0.055], [0.075, 0.062, 0.05]), 0.05);
    if (look.bust)
      d = join(d, egg(ax, y, z, [0.068, 1.265, 0.072], [0.058, 0.06, 0.05 * look.bust]), 0.04);
    return d;
  };

const armField =
  (m: Frame): Field =>
  (x, y, z) => {
    const ax = Math.abs(x);
    let d = limb(ax, y, z, m.shoulder, m.elbow, 0.045, 0.037);
    d = join(
      d,
      egg(
        ax,
        y,
        z,
        [mix(m.shoulder[0], m.elbow[0], 0.45), mix(m.shoulder[1], m.elbow[1], 0.45), 0.008],
        [0.039, 0.09, 0.042],
      ),
      0.04,
    );
    d = join(d, limb(ax, y, z, m.elbow, m.wrist, 0.039, 0.026), 0.02);
    return join(
      d,
      egg(
        ax,
        y,
        z,
        [mix(m.elbow[0], m.wrist[0], 0.28), mix(m.elbow[1], m.wrist[1], 0.28), 0],
        [0.04, 0.075, 0.038],
      ),
      0.03,
    );
  };

const legField =
  (m: Frame): Field =>
  (x, y, z) => {
    const ax = Math.abs(x);
    let d = limb(ax, y, z, m.hip, m.knee, 0.083, 0.05);
    d = join(d, limb(ax, y, z, m.knee, m.ankle, 0.049, 0.034), 0.03);
    return join(d, egg(ax, y, z, [0.099, 0.37, -0.022], [0.05, 0.12, 0.05]), 0.04);
  };

const headField =
  (look: Look): Field =>
  (wx, wy, wz) => {
    const x = Math.abs(wx);
    const y = wy - HEAD[1];
    const z = wz - HEAD[2];
    const j = look.jaw;
    let d = egg(x, y, z, [0, 0.036, -0.014], [0.077, 0.088, 0.096]);
    d = join(d, egg(x, y, z, [0, -0.02, 0.022], [0.063, 0.085, 0.068]), 0.03);
    d = join(d, egg(x, y, z, [0, -0.074, 0.026], [0.05 * j, 0.034, 0.048]), 0.035);
    d = join(d, limb(x, y, z, [0.05 * j, -0.05, -0.01], [0.02, -0.092, 0.05], 0.014, 0.014), 0.03);
    d = join(d, egg(x, y, z, [0, -0.096, 0.066], [0.02 * j, 0.014, 0.014]), 0.02);
    d = join(d, egg(x, y, z, [0.043, -0.02, 0.054], [0.023, 0.017, 0.021]), 0.025);
    // Brow, sockets and lids.
    d = join(d, limb(x, y, z, [0.012, 0.02, 0.083], [0.044, 0.02, 0.066], 0.009, 0.007), 0.018);
    d = carve(d, egg(x, y, z, [0.032, 0.001, 0.097], [0.018, 0.012, 0.014]), 0.014);
    d = join(d, egg(x, y, z, [0.0318, 0.0012, 0.0735], [0.0152, 0.0142, 0.0142]), 0.004);
    // Nose.
    d = join(d, limb(x, y, z, [0, 0.012, 0.082], [0, -0.026, 0.1], 0.0068, 0.0095), 0.014);
    d = join(d, egg(x, y, z, [0, -0.031, 0.103], [0.0115, 0.0098, 0.0105]), 0.008);
    d = join(d, egg(x, y, z, [0.0115, -0.035, 0.092], [0.0075, 0.0068, 0.0095]), 0.006);
    d = carve(d, egg(x, y, z, [0.0062, -0.042, 0.0985], [0.0034, 0.004, 0.005]), 0.003);
    // Mouth.
    d = join(d, egg(x, y, z, [0, -0.064, 0.068], [0.031, 0.022, 0.022]), 0.02);
    d = join(
      d,
      limb(x, y, z, [0.004, -0.0605, 0.0905], [0.021, -0.0652, 0.0805], 0.0048, 0.0026),
      0.005,
    );
    d = join(d, limb(x, y, z, [0, -0.0725, 0.0895], [0.017, -0.069, 0.0815], 0.0062, 0.003), 0.005);
    d = carve(
      d,
      limb(x, y, z, [0, -0.0662, 0.0965], [0.0235, -0.0662, 0.084], 0.0014, 0.001),
      0.003,
    );
    // Ears.
    let ear = egg(x, y, z, [0.0785, -0.003, -0.008], [0.0085, 0.029, 0.0175]);
    ear = carve(ear, egg(x, y, z, [0.0885, 0.0, -0.004], [0.007, 0.017, 0.0095]), 0.004);
    d = join(d, ear, 0.008);
    // The almond opening of the eye.
    const tilt = y - 0.001 - (x - 0.0318) * 0.1;
    d = carve(d, egg(x, tilt, z, [0.0318, 0, 0.094], [0.0134, 0.0072, 0.018]), 0.002);
    const neck = limb(x, wy, wz, [0, 1.42, -0.022], [0, 1.6, -0.008], 0.058, 0.05);
    return join(d, neck, 0.03);
  };

/** Skull shape used to seat hair and hats. */
const skull = (x: number, y: number, z: number, grow: number) =>
  join(
    egg(x, y, z, [0, 0.036, -0.014], [0.077 + grow, 0.088 + grow, 0.096 + grow]),
    egg(x, y, z, [0, -0.02, -0.016], [0.066 + grow, 0.075 + grow, 0.074 + grow]),
    0.03,
  );

/** Positive in front of and below the hairline. */
const hairline = (x: number, y: number, z: number) => {
  const front = 0.066 - x * x * 5;
  return Math.max(-Infinity, (z - 0.035) * 0.55 - (y - front) * 0.9 - (y > front ? 0.02 : 0));
};

function hairField(look: Look): Field | null {
  const hat = Boolean(look.hat);
  const strands = (x: number, y: number, z: number, f: number) =>
    Math.sin(Math.atan2(x, z + 0.02) * f + Math.sin(y * 45) * 1.4) * 0.0022 +
    Math.sin(Math.atan2(x, z + 0.02) * f * 2.3 + y * 70) * 0.0012;
  const wrap =
    (f: (x: number, y: number, z: number) => number): Field =>
    (x, y, z) =>
      f(x, y - HEAD[1], z - HEAD[2]);
  if (look.hair === "none") return null;
  if (look.hair === "crop") {
    return wrap((x, y, z) => {
      const ax = Math.abs(x);
      const d = skull(x, y, z, hat ? 0.003 : 0.007) - strands(x, y, z, 40) * 0.5;
      const nape = -0.055 - y;
      const face = hairline(ax, y, z);
      const aroundEar = 0.026 - Math.hypot(y + 0.004, z - 0.002);
      return Math.max(d, face, nape, aroundEar);
    });
  }
  if (look.hair === "afro") {
    return wrap((x, y, z) => {
      // Warped waves never line up into a grid, so they read as curls.
      const wx = x + Math.sin(y * 83 + z * 47) * 0.012;
      const wy = y + Math.sin(z * 71 + x * 59) * 0.012;
      const wz = z + Math.sin(x * 77 + y * 53) * 0.012;
      const curl =
        (Math.sin(wx * 170) * Math.sin(wy * 185) * Math.sin(wz * 160) * 0.6 +
          Math.sin(wx * 70 + wz * 45) * Math.sin(wy * 62 + 1) * 0.4) *
        0.009;
      const d = egg(x, y, z, [0, 0.056, -0.03], [0.142, 0.128, 0.132]) - curl;
      return carve(d, egg(x, y, z, [0, -0.045, 0.098], [0.086, 0.112, 0.092]), 0.02);
    });
  }
  if (look.hair === "bun") {
    return wrap((x, y, z) => {
      const ax = Math.abs(x);
      const cap = Math.max(
        skull(x, y, z, 0.009) - Math.sin(Math.atan2(x, y + 0.02) * 46) * 0.0013,
        hairline(ax, y, z),
        -0.06 - y,
        0.024 - Math.hypot(y + 0.006, z - 0.004),
      );
      const twist =
        Math.sin(Math.atan2(y - 0.115, x) * 3 + Math.hypot(x, y - 0.115) * 160) * 0.0028;
      const bun = egg(x, y, z, [0, 0.118, -0.082], [0.046, 0.04, 0.044]) - twist;
      // Two loose strands by the temples.
      const loose = limb(ax, y, z, [0.066, 0.045, 0.045], [0.074, -0.05, 0.046], 0.0055, 0.0018);
      return Math.min(join(cap, bun, 0.012), loose);
    });
  }
  // Longer styles: a parted fall of hair round a face opening.
  const long = look.hair === "long";
  return wrap((x, y, z) => {
    const ax = Math.abs(x);
    const wave =
      Math.sin(y * (long ? 38 : 62) + z * 30 + Math.sign(x) * 0.8) * (long ? 0.004 : 0.008);
    let d = skull(x, y, z, 0.017);
    const end = long ? -0.2 : -0.085;
    const fall = Math.max(
      egg(
        x,
        y,
        z,
        [0, long ? -0.085 : -0.045, -0.032],
        [0.092 + (long ? 0.004 : 0.012), long ? 0.18 : 0.14, 0.08],
      ) + wave,
      end - y + Math.sin(x * 90) * 0.008,
    );
    d = join(d, fall, 0.03) - strands(x, y, z, 34);
    const part =
      Math.abs(x - 0.022) < 0.03 ? smooth(0.012, 0, Math.abs(x - 0.022)) * smooth(0.06, 0.1, y) : 0;
    d += part * 0.007;
    const open = egg(ax, y, z, [0, -0.045, 0.1], [0.063, 0.118, 0.1]);
    return carve(d, open, 0.012);
  });
}

type Weigh = (x: number, y: number, z: number) => [bone: number, weight: number][];

const BONES = {
  hips: 0,
  spine: 1,
  chest: 2,
  head: 3,
  armL: 4,
  foreL: 5,
  handL: 6,
  armR: 7,
  foreR: 8,
  handR: 9,
  thighL: 10,
  shinL: 11,
  footL: 12,
  thighR: 13,
  shinR: 14,
  footR: 15,
};

function skeletonFor(m: Frame) {
  const flip = (p: V3): V3 => [-p[0], p[1], p[2]];
  const spots: [V3, number][] = [
    [[0, 0.95, 0], -1],
    [[0, 1.06, 0], 0],
    [[0, 1.2, -0.01], 1],
    [[0, 1.52, -0.012], 2],
    [m.shoulder, 2],
    [m.elbow, 4],
    [m.wrist, 5],
    [flip(m.shoulder), 2],
    [flip(m.elbow), 7],
    [flip(m.wrist), 8],
    [m.hip, 0],
    [m.knee, 10],
    [m.ankle, 11],
    [flip(m.hip), 0],
    [flip(m.knee), 13],
    [flip(m.ankle), 14],
  ];
  const bones = spots.map(() => new Bone());
  spots.forEach(([p, parent], i) => {
    const from = parent < 0 ? [0, 0, 0] : spots[parent][0];
    bones[i].position.set(p[0] - from[0], p[1] - from[1], p[2] - from[2]);
    if (parent >= 0) bones[parent].add(bones[i]);
  });
  return bones;
}

/** Shares each point between the bones around it, so joints bend softly. */
function weights(m: Frame): Weigh {
  const B = BONES;
  return (x, y, z) => {
    const left = x >= 0;
    const ax = Math.abs(x);
    const arm = left ? [B.armL, B.foreL, B.handL] : [B.armR, B.foreR, B.handR];
    const leg = left ? [B.thighL, B.shinL, B.footL] : [B.thighR, B.shinR, B.footR];
    // How far along the arm, and whether this point is on the arm at all.
    const ex = Math.sin(ARM);
    const ey = -Math.cos(ARM);
    const s = (ax - m.shoulder[0]) * ex + (y - m.shoulder[1]) * ey;
    const off = Math.abs((ax - m.shoulder[0]) * -ey + (y - m.shoulder[1]) * ex);
    const armness =
      smooth(-0.035, 0.055, s + (ax - m.shoulder[0]) * 0.7) *
      smooth(
        mix(0.13, 0.084, smooth(0.03, 0.14, s)),
        mix(0.075, 0.068, smooth(0.03, 0.14, s)),
        off,
      ) *
      smooth(0.8, 0.86, y + ax * 0.6);
    const out: [number, number][] = [];
    if (armness > 0) {
      const bend = smooth(0.245, 0.325, s);
      const hand = smooth(0.52, 0.55, s);
      out.push(
        [arm[0], armness * (1 - bend)],
        [arm[1], armness * bend * (1 - hand)],
        [arm[2], armness * hand],
      );
    }
    const rest = 1 - armness;
    if (rest <= 0) return out;
    if (y > 1.12) {
      const head = smooth(1.46, 1.56, y);
      const chest = smooth(1.1, 1.24, y);
      out.push(
        [B.spine, rest * (1 - chest)],
        [B.chest, rest * chest * (1 - head)],
        [B.head, rest * head],
      );
      return out;
    }
    const spine = smooth(0.96, 1.08, y);
    const thigh = (1 - smooth(0.82, 0.97, y + (z < 0 ? 0.02 : 0))) * (1 - spine);
    const shin = 1 - smooth(0.455, 0.545, y);
    const foot = 1 - smooth(0.07, 0.115, y);
    const side = smooth(-0.02, 0.02, ax);
    const other = left ? B.thighR : B.thighL;
    out.push(
      [B.spine, rest * spine],
      [B.hips, rest * (1 - spine) * (1 - thigh)],
      [leg[0], rest * thigh * (1 - shin) * (0.5 + side * 0.5)],
      [other, rest * thigh * (1 - shin) * (0.5 - side * 0.5)],
      [leg[1], rest * thigh * shin * (1 - foot)],
      [leg[2], rest * thigh * shin * foot],
    );
    return out;
  };
}

function attach(geo: BufferGeometry, weigh: Weigh) {
  const pos = geo.attributes.position;
  const joints = new Uint16Array(pos.count * 4);
  const share = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const top = weigh(pos.getX(i), pos.getY(i), pos.getZ(i))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    const sum = top.reduce((s, w) => s + w[1], 0) || 1;
    top.forEach(([b, w], k) => {
      joints[i * 4 + k] = b;
      share[i * 4 + k] = w / sum;
    });
  }
  geo.setAttribute("skinIndex", new Uint16BufferAttribute(joints, 4));
  geo.setAttribute("skinWeight", new BufferAttribute(share, 4));
  return geo;
}

/** Cloth with a fine weave up close. */
function cloth(roughness: number, sheen: number) {
  const mat = new MeshPhysicalMaterial({
    vertexColors: true,
    roughness,
    sheen,
    sheenRoughness: 0.6,
    sheenColor: new Color("#8a8a90"),
    envMapIntensity: 0.8,
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRest;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRest = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRest;")
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        vec3 wv = vRest * 1500.0;
        float fine = 1.0 - smoothstep(0.6, 2.4, length(fwidth(wv)));
        diffuseColor.rgb *= 1.0 + (sin(wv.x + wv.z + wv.y) * sin(wv.x + wv.z - wv.y)) * 0.16 * fine;`,
      );
  };
  mat.customProgramCacheKey = () => "cloth";
  return mat;
}

export type Character = {
  root: Group;
  /** `stride` is the phase of the walk; `effort` is 0 standing and 1 running flat out. */
  pose: (stride: number, effort: number, time: number) => void;
  dispose: () => void;
};

/** `fine` is for close-ups; without it the mesh is about half as dense, for play. */
export function buildCharacter(look: Look, fine: boolean): Character {
  const sculpt = (f: Field, min: V3, max: V3, cell: number, paint?: Parameters<typeof mesh>[4]) =>
    mesh(f, min, max, cell * (fine ? 1.1 : 1.6), paint);
  const m = measure(look);
  const weigh = weights(m);
  const torso = torsoField(look, m);
  const arms = armField(m);
  const legs = legField(m);
  const head = headField(look);
  const bones = skeletonFor(m);
  const skeleton = new Skeleton(bones);
  const body = new Group();
  body.add(bones[0]);
  bones[0].updateMatrixWorld(true);
  skeleton.calculateInverses();

  const root = new Group();
  root.add(body);
  body.scale.setScalar(look.height);
  const mats = new Set<Material>();
  const geos = new Set<BufferGeometry>();
  const wear = (geo: BufferGeometry, mat: Material, only?: number) => {
    attach(geo, only === undefined ? weigh : () => [[only, 1]]);
    const part = new SkinnedMesh(geo, mat);
    part.bind(skeleton, body.matrixWorld.clone().identity());
    part.frustumCulled = false;
    part.castShadow = part.receiveShadow = true;
    body.add(part);
    mats.add(mat);
    geos.add(geo);
  };
  /** Solid pieces that ride on the head. */
  const onHead = (geo: BufferGeometry, mat: Material) => {
    const part = new Mesh(geo, mat);
    part.position.set(HEAD[0], HEAD[1] - 1.52, HEAD[2] + 0.012);
    part.castShadow = true;
    bones[BONES.head].add(part);
    mats.add(mat);
    geos.add(geo);
  };

  const skinTone = new Color(look.skin);
  const lips = new Color(look.lips);
  const blush = skinTone.clone().lerp(new Color("#b23a28"), 0.28);
  const shade = skinTone.clone().multiplyScalar(0.72);
  const hairTone = new Color(look.hairColor);
  const skin = new MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.52,
    sheen: 0.2,
    sheenRoughness: 0.5,
    sheenColor: skinTone.clone().lerp(new Color("#ff5a3a"), 0.45),
    envMapIntensity: 0.8,
  });

  wear(
    sculpt(head, [-0.1, 1.44, -0.12], [0.1, 1.8, 0.135], 0.0032, (x, wy, wz, out) => {
      const ax = Math.abs(x);
      const y = wy - HEAD[1];
      const z = wz - HEAD[2];
      out.copy(skinTone);
      out.lerp(blush, smooth(0.034, 0.008, Math.hypot(ax - 0.045, y + 0.022, z - 0.07)) * 0.28);
      out.lerp(blush, smooth(0.02, 0.006, Math.hypot(ax, y + 0.031, z - 0.108)) * 0.3);
      out.lerp(blush, smooth(0.07, 0.082, ax) * 0.4);
      out.lerp(
        shade,
        smooth(0.021, 0.013, Math.hypot(ax - 0.032, (y - 0.001) * 1.3)) * (z > 0.05 ? 0.55 : 0),
      );
      const mouth = Math.min(
        limb(ax, y, z, [0.004, -0.0605, 0.0905], [0.021, -0.0652, 0.0805], 0.0052, 0.003),
        limb(ax, y, z, [0, -0.0725, 0.0895], [0.017, -0.069, 0.0815], 0.0066, 0.0034),
      );
      out.lerp(lips, smooth(0.004, 0.0008, mouth));
      out.multiplyScalar(
        1 -
          0.4 *
            smooth(
              0.0032,
              0.001,
              limb(ax, y, z, [0, -0.0662, 0.094], [0.022, -0.0662, 0.083], 0.001, 0.0006),
            ),
      );
      // Lash line round the opening, then the brows.
      const lash = egg(
        ax,
        y - 0.001 - (ax - 0.0318) * 0.1,
        z,
        [0.0318, 0, 0.094],
        [0.0134, 0.0072, 0.018],
      );
      if (z > 0.06) out.lerp(LASH, smooth(0.0022, 0.0004, lash) * (y > 0.002 ? 0.85 : 0.35));
      const by = 0.0215 - (ax - 0.032) ** 2 * 11 + (ax - 0.032) * 0.05;
      const thick = 0.0036 * smooth(0.054, 0.03, ax);
      if (z > 0.045 && ax > 0.011 && ax < 0.054)
        out.lerp(hairTone, smooth(0.0022, 0, Math.abs(y - by) - thick) * 0.85);
      if (look.beard) out.lerp(hairTone, beardAt(ax, y, z) * 0.5);
    }),
    skin,
  );

  // Eyes: white, iris, pupil and a wet surface.
  const eyeMat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.08,
    envMapIntensity: 1.2,
  });
  const eye = new SphereGeometry(0.0128, 40, 40).rotateX(Math.PI / 2);
  const tints = new Float32Array(eye.attributes.position.count * 3);
  const iris = new Color(look.eyes);
  for (let i = 0; i < eye.attributes.position.count; i++) {
    const r = Math.hypot(eye.attributes.position.getX(i), eye.attributes.position.getY(i));
    const front = eye.attributes.position.getZ(i) > 0;
    const c = new Color("#e6ddd6");
    if (front && r < 0.0062) c.copy(iris).multiplyScalar(r > 0.0052 ? 0.45 : 1.25);
    if (front && r < 0.0027) c.set("#050404");
    c.toArray(tints, i * 3);
  }
  eye.setAttribute("color", new BufferAttribute(tints, 3));
  for (const s of [-1, 1])
    onHead(eye.clone().translate(s * 0.0318, 0.0012, 0.0735 - 0.012), eyeMat);
  geos.add(eye);

  // Hair, beard and hat.
  const hairMat = new MeshPhysicalMaterial({
    color: look.hairColor,
    roughness: look.hair === "afro" ? 0.9 : 0.42,
    sheen: 0.5,
    sheenRoughness: 0.4,
    sheenColor: hairTone.clone().lerp(new Color("#c9a27a"), 0.35),
    envMapIntensity: 0.7,
  });
  const hair = hairField(look);
  if (hair)
    wear(sculpt(hair, [-0.16, 1.4, -0.18], [0.16, 1.86, 0.14], 0.0042), hairMat, BONES.head);
  if (look.beard) {
    const beard: Field = (x, wy, wz) => {
      const y = wy - HEAD[1];
      const z = wz - HEAD[2];
      const ax = Math.abs(x);
      const fuzz = Math.sin(x * 260 + Math.sin(y * 170) * 2) * Math.sin(y * 120 + z * 90) * 0.0007;
      return Math.max(head(x, wy, wz) - 0.0075 * beardAt(ax, y, z) + 0.0016 - fuzz, -0.128 - y);
    };
    wear(sculpt(beard, [-0.08, 1.52, -0.02], [0.08, 1.67, 0.13], 0.0036), hairMat, BONES.head);
  }
  if (look.hat) {
    const hatMat = cloth(0.9, 0.25);
    const tone = new Color(look.hat.color);
    const beanie = look.hat.kind === "beanie";
    const hat: Field = (x, wy, wz) => {
      const y = wy - HEAD[1];
      const z = wz - HEAD[2];
      const a = Math.atan2(x, z + 0.014);
      const low = beanie ? 0.03 + z * 0.12 : 0.05 + z * 0.06;
      if (beanie) {
        const cuff = y < low + 0.034 ? 0.0055 : 0;
        const d =
          egg(x, y, z, [0, 0.045, -0.014], [0.09, 0.1, 0.108]) - cuff - Math.sin(a * 44) * 0.0016;
        return Math.max(d, low - y);
      }
      const seam = 0.0012 * smooth(0.05, 0, Math.abs(Math.sin(a * 3)));
      const crown = Math.max(
        egg(x, y, z, [0, 0.045, -0.014], [0.088, 0.086, 0.107]) + seam,
        low - y,
      );
      const button = egg(x, y, z, [0, 0.132, -0.014], [0.007, 0.004, 0.007]);
      const dip = 0.054 - x * x * 3.2 - Math.max(0, z - 0.08) * 0.22;
      const brim = Math.max(
        Math.hypot(x / 0.082, (z - 0.075) / 0.088) * 0.08 - 0.08,
        Math.abs(y - dip) - 0.0032,
        0.06 - z,
      );
      return Math.min(join(crown, brim, 0.006), button);
    };
    wear(
      sculpt(hat, [-0.11, 1.64, -0.15], [0.11, 1.83, 0.2], 0.0042, (_x, wy, wz, out) => {
        out.copy(tone);
        if (!beanie && wz - HEAD[2] > 0.088 && wy < HEAD[1] + 0.06) out.multiplyScalar(0.78);
      }),
      hatMat,
      BONES.head,
    );
  }
  if (look.glasses || look.goggles) {
    const frame = new MeshStandardMaterial({
      color: look.goggles ? "#5a3a22" : "#1b1c1f",
      roughness: 0.3,
      metalness: 0.5,
    });
    const lens = new MeshPhysicalMaterial({
      color: look.goggles ? "#c98a2c" : "#dfe8ea",
      roughness: 0.03,
      transparent: true,
      opacity: look.goggles ? 0.85 : 0.14,
      envMapIntensity: 2,
    });
    const y = look.goggles ? 0.082 : -0.001;
    const z = look.goggles ? 0.108 : 0.092;
    const tilt = look.goggles ? -0.55 : 0;
    const r = look.goggles ? 0.027 : 0.021;
    for (const s of [-1, 1]) {
      onHead(
        new TorusGeometry(r, look.goggles ? 0.0055 : 0.0017, 10, 36)
          .rotateX(tilt)
          .rotateY(s * 0.14)
          .translate(s * 0.0335, y, z),
        frame,
      );
      onHead(
        new SphereGeometry(r, 20, 14)
          .scale(1, 1, 0.16)
          .rotateX(tilt)
          .rotateY(s * 0.14)
          .translate(s * 0.0335, y, z),
        lens,
      );
      if (look.glasses)
        onHead(
          new TorusGeometry(0.0785, 0.0015, 6, 20, 1.25)
            .rotateX(Math.PI / 2)
            .rotateY(s > 0 ? -0.05 : Math.PI + 0.05 + 1.25 - Math.PI + Math.PI)
            .scale(1, 1, 1.15)
            .translate(0, 0.002, 0),
          frame,
        );
    }
    onHead(
      new TorusGeometry(0.0125, look.goggles ? 0.004 : 0.0015, 8, 16, Math.PI).translate(
        0,
        y,
        z + 0.004,
      ),
      frame,
    );
    if (look.goggles) {
      const strap: Field = (x, wy, wz) => {
        const py = wy - HEAD[1];
        const pz = wz - HEAD[2];
        const outer = hair ? hair(x, wy, wz) : skull(x, py, pz, 0.01);
        return Math.max(
          Math.abs(outer) - 0.0045,
          Math.abs(py - 0.045 - pz * 0.42) - 0.011,
          pz - 0.1,
        );
      };
      wear(
        sculpt(strap, [-0.16, 1.62, -0.18], [0.16, 1.8, 0.11], 0.0042, (_x, _y, _z, o) =>
          o.set("#3a2416"),
        ),
        cloth(0.7, 0),
        BONES.head,
      );
    }
  }

  // Hands: a palm, four curled fingers and a thumb.
  const down: V3 = [Math.sin(ARM), -Math.cos(ARM), 0];
  const across: V3 = [Math.cos(ARM), Math.sin(ARM), 0];
  const hand = (s: number, inward: number, z: number): V3 => [
    m.wrist[0] + down[0] * s - across[0] * inward,
    m.wrist[1] + down[1] * s - across[1] * inward,
    m.wrist[2] + z,
  ];
  const fingers = [-0.03, -0.0105, 0.0095, 0.0285].map((z, i) => {
    const length = [0.055, 0.068, 0.074, 0.066][i];
    return [
      hand(0.082, 0.003, z),
      hand(0.082 + length * 0.55, 0.009, z * 1.06),
      hand(0.082 + length * 0.95, 0.028, z * 1.02),
    ];
  });
  const thumb = [hand(0.025, 0.008, 0.026), hand(0.062, 0.018, 0.05), hand(0.092, 0.024, 0.052)];
  const palmA = hand(0.028, 0.002, -0.014);
  const palmB = hand(0.074, 0.003, -0.018);
  const palmC = hand(0.028, 0.002, 0.014);
  const palmD = hand(0.074, 0.003, 0.018);
  const hands: Field = (x, y, z) => {
    const ax = Math.abs(x);
    let d = limb(ax, y, z, hand(-0.06, 0, 0), hand(0.01, 0, 0), 0.026, 0.0225);
    d = join(d, limb(ax, y, z, palmA, palmB, 0.0165, 0.0135), 0.018);
    d = join(d, limb(ax, y, z, palmC, palmD, 0.0175, 0.0135), 0.018);
    for (const [a, b, c] of fingers) {
      const f = join(
        limb(ax, y, z, a, b, 0.0098, 0.0084),
        limb(ax, y, z, b, c, 0.0084, 0.0066),
        0.003,
      );
      d = join(d, f, 0.006);
    }
    const t = join(
      limb(ax, y, z, thumb[0], thumb[1], 0.0135, 0.0105),
      limb(ax, y, z, thumb[1], thumb[2], 0.0105, 0.0078),
      0.004,
    );
    return join(d, t, 0.012);
  };
  const paintSkin = (_x: number, _y: number, _z: number, out: Color) => void out.copy(skinTone);
  const shortSleeves = look.top.sleeves === "short";
  const wx = m.wrist[0];
  const wy = m.wrist[1];
  for (const s of [-1, 1]) {
    const lo: V3 = [s > 0 ? wx - 0.07 : -wx - 0.13, wy - 0.2, -0.07];
    wear(sculpt(hands, lo, [lo[0] + 0.2, wy + 0.05, 0.09], 0.0036, paintSkin), skin);
    if (shortSleeves) {
      const bare: Field = (x, y, z) => Math.max(arms(x, y, z), y - 1.34);
      const at = s > 0 ? m.shoulder[0] - 0.05 : -wx - 0.06;
      wear(
        sculpt(
          bare,
          [at, wy - 0.02, -0.08],
          [at + wx - m.shoulder[0] + 0.12, 1.36, 0.08],
          0.008,
          paintSkin,
        ),
        skin,
      );
    }
  }

  // Clothes.
  const fabric = cloth(0.88, 0.2);
  const topTone = new Color(look.top.color);
  const trim = new Color(look.top.trim);
  const shirtTone = new Color(look.shirt);
  const folds = (x: number, y: number, z: number) => {
    const ax = Math.abs(x);
    const elbow = smooth(0.14, 0.02, Math.hypot(ax - m.elbow[0], y - m.elbow[1]));
    const waist = smooth(0.1, 0.01, Math.abs(y - 1.03));
    return (
      Math.sin(y * 150 + ax * 90 + z * 60) * 0.0018 * elbow +
      Math.sin(y * 105 + Math.sin(x * 22 + z * 15) * 1.6) * 0.0032 * waist +
      Math.sin(ax * 38 + y * 26 + z * 41) * 0.0022
    );
  };
  const hem = 0.915;
  const sleeveAt = (ax: number, y: number) =>
    (ax - m.shoulder[0]) * down[0] + (y - m.shoulder[1]) * down[1];
  const cuff = shortSleeves ? 0.2 : 0.525;
  const top: Field = (x, y, z) => {
    const ax = Math.abs(x);
    const along = sleeveAt(ax, y);
    const isArm = smooth(m.shoulder[0], m.shoulder[0] + 0.06, ax);
    const cuffRib =
      smooth(0.05, 0.035, Math.abs(cuff - 0.0 - along) + (isArm > 0.5 ? 0 : 1)) * 0.004;
    const hemRib = smooth(0.05, 0.035, y - hem) * 0.0045;
    const loose = mix(0.017, shortSleeves ? 0.017 : 0.013, isArm);
    let d = join(torso(x, y, z), arms(x, y, z), 0.035) - loose - folds(x, y, z) - cuffRib - hemRib;
    d = carve(d, y - hem, 0.014);
    if (isArm > 0) d = carve(d, cuff - along + (1 - isArm) * 0.6, 0.012);
    // Collar or hood round the neck.
    const nx = x;
    const nz = z + 0.02;
    const around = Math.hypot(nx * 0.95, nz) - 0.074;
    if (look.top.hood) {
      const hood = egg(x, y, z, [0, 1.462, -0.075], [0.115, 0.05, 0.066]);
      const roll = Math.hypot(around - 0.012, y - 1.478 + z * 0.22) - 0.021;
      d = join(d, join(hood, roll, 0.03), 0.018);
    } else {
      const stand = Math.max(
        Math.abs(around - (1.5 - y) * 0.35) - 0.0055,
        Math.abs(y - 1.475 + z * 0.3) - 0.03,
      );
      d = join(d, stand, 0.012);
    }
    d = Math.max(d, -Math.max(around + 0.008, 1.445 - z * 0.3 - y));
    if (look.top.open) {
      const gap = 0.032 + smooth(1.2, 1.46, y) * 0.03 + smooth(1.1, 0.92, y) * 0.03;
      d = carve(d, Math.max(ax - gap, 0.02 - z), 0.012);
    }
    return d;
  };
  const armReach = m.wrist[0] + 0.09;
  wear(
    sculpt(top, [-armReach, 0.86, -0.2], [armReach, 1.56, 0.18], 0.0085, (x, y, z, out) => {
      const ax = Math.abs(x);
      const along = sleeveAt(ax, y);
      const isArm = ax > m.shoulder[0] + 0.03;
      out.copy(topTone);
      if (isArm ? cuff - along < 0.034 : y - hem < 0.036)
        out.copy(trim).multiplyScalar(0.92 + Math.sin((x + z) * 700) * 0.08);
      if (!look.top.open && ax < 0.0065 && z > 0 && y < 1.5) out.copy(trim);
      if (look.top.hood && Math.hypot(x, z + 0.02) < 0.083 && y > 1.45) out.copy(trim);

      out.multiplyScalar(0.94 + 0.06 * Math.sin(x * 31 + y * 23));
    }),
    fabric,
  );
  if (look.top.open) {
    const shirt: Field = (x, y, z) => {
      const neck = Math.hypot(x * 0.92, z + 0.018) - 0.071;
      return Math.max(
        torso(x, y, z) - 0.007 - Math.sin(y * 60 + x * 30) * 0.0014,
        0.9 - y,
        -Math.max(neck, 1.44 - z * 0.45 - y),
        // Only where the open jacket shows it, so it can never poke through.
        z > 0
          ? Math.abs(x) - 0.052 - smooth(1.2, 1.46, y) * 0.03 - smooth(1.1, 0.92, y) * 0.03
          : 1.36 - y,
      );
    };
    wear(
      sculpt(shirt, [-0.12, 0.88, -0.16], [0.12, 1.5, 0.17], 0.0085, (x, y, z, out) => {
        out.copy(shirtTone);
        if (Math.hypot(x * 0.92, z + 0.018) < 0.083 && y > 1.4) out.multiplyScalar(0.82);
      }),
      fabric,
    );
    wear(
      sculpt(
        (x, y, z) => Math.max(torso(x, y, z), 1.3 - y),
        [-0.12, 1.28, -0.1],
        [0.12, 1.5, 0.13],
        0.008,
        paintSkin,
      ),
      skin,
    );
  }

  const legTone = new Color(look.legs.color);
  const end = look.legs.short ? 0.53 : 0.085;
  const trousers: Field = (x, y, z) => {
    const ax = Math.abs(x);
    const knee = smooth(0.12, 0.01, Math.abs(y - 0.5));
    const stack = look.legs.short ? 0 : smooth(0.22, 0.09, y);
    const crease =
      Math.sin(y * 120 + ax * 40 + z * 70) * 0.0026 * knee +
      Math.sin(y * 170 + z * 30) * 0.0036 * stack +
      Math.sin(y * 24 + ax * 50 + z * 35) * 0.002;
    const loose = look.legs.short
      ? mix(0.02, 0.012, smooth(0.6, 0.85, y))
      : mix(0.019, 0.01, smooth(0.45, 0.85, y));
    const seat = Math.max(torso(x, y, z) - 0.006, y - 1.02);
    const d = join(legs(x, y, z) - loose - crease, seat, 0.05);
    return Math.max(d, end - y - (z < 0 ? z * 0.1 : 0), 0.0035 * smooth(0.8, 0.7, y) - ax);
  };
  wear(
    sculpt(trousers, [-0.22, end - 0.03, -0.17], [0.22, 1.05, 0.17], 0.0085, (x, y, _z, out) => {
      const ax = Math.abs(x);
      out.copy(legTone).multiplyScalar(0.93 + 0.07 * Math.sin(y * 19 + x * 27));
      if (y < end + 0.022) out.multiplyScalar(0.82);
      if (y > 0.985) out.set("#2a1d14");
      if (y < 0.9 && Math.abs(ax - m.hip[0] - 0.088) < 0.004) out.multiplyScalar(0.7);
    }),
    cloth(0.9, 0.2),
  );
  if (look.legs.short)
    wear(
      sculpt(
        (x, y, z) => Math.max(legs(x, y, z), y - 0.6, 0.06 - y),
        [-0.18, 0.05, -0.1],
        [0.18, 0.62, 0.08],
        0.008,
        paintSkin,
      ),
      skin,
    );

  // Trainers.
  const shoeTone = new Color(look.shoes.color);
  const soleTone = new Color(look.shoes.sole);
  const shoes: Field = (x, y, z) => {
    const ax = Math.abs(x) - 0.103 - (z > 0 ? z * 0.1 : 0);
    const wide = 0.041 + smooth(0, 0.12, z) * 0.008 - smooth(0.13, 0.21, z) * 0.012;
    let d = egg(ax, y, z, [0, 0.045, 0.02], [0.044, 0.062, 0.1]);
    d = join(d, egg(ax, y, z, [0, 0.032, 0.115], [0.046, 0.042, 0.085]), 0.04);
    d = join(d, limb(ax, y, z, [0, 0.06, -0.02], [0, 0.118, -0.018], 0.044, 0.041), 0.03);
    d = Math.max(d, 0.012 - y, y - 0.122 - Math.abs(z + 0.018) * 0.12);
    const outline = Math.max(
      Math.hypot(ax / wide, (z - 0.06) / 0.14) * wide - wide,
      Math.abs(y - 0.016) - 0.015,
    );
    const lace =
      z > 0.035 && z < 0.105 && Math.abs(ax) < 0.02 ? Math.max(0, Math.sin(z * 330)) * 0.0028 : 0;
    return Math.min(d - lace, outline - 0.004);
  };
  wear(
    sculpt(shoes, [-0.19, -0.01, -0.1], [0.19, 0.15, 0.23], 0.005, (x, y, z, out) => {
      out.copy(y < 0.0345 ? soleTone : shoeTone);
      const ax = Math.abs(x) - 0.103 - Math.max(0, z) * 0.1;
      if (y >= 0.0345 && z > 0.035 && z < 0.105 && Math.abs(ax) < 0.02) out.copy(soleTone);
      if (y > 0.112) out.multiplyScalar(0.6);
    }),
    cloth(0.7, 0.1),
  );

  if (look.pack) {
    const tone = new Color(look.pack);
    const pack: Field = (x, y, z) => {
      let d = block(x, y, z, [0, 1.235, -0.195], [0.125, 0.185, 0.068], 0.05);
      d = join(d, block(x, y, z, [0, 1.155, -0.27], [0.092, 0.085, 0.03], 0.026), 0.008);
      d += smooth(0.005, 0, Math.abs(y - 1.345)) * 0.003 + Math.sin(x * 40 + y * 30) * 0.0016;
      d = Math.min(d, Math.hypot(Math.hypot(x, y - 1.425) - 0.03, z + 0.17) - 0.006);
      // Straps hug whatever the jacket does underneath.
      const ax = Math.abs(x);
      const strap = Math.max(
        Math.abs(top(x, y, z) - 0.005) - 0.0055,
        Math.abs(ax - 0.092 - smooth(1.3, 1.12, y) * 0.03) - 0.021,
        1.1 - y,
      );
      return Math.min(d, strap);
    };
    wear(
      sculpt(pack, [-0.2, 1.0, -0.32], [0.2, 1.52, 0.18], 0.0085, (_x, y, z, out) => {
        out.copy(tone);
        if (z > -0.12) out.set("#26262a");
        else if (y > 1.345) out.multiplyScalar(0.72);
        if (z < -0.29 && Math.abs(y - 1.205) < 0.006) out.set("#e2d8c0");
      }),
      cloth(0.8, 0.15),
      undefined,
    );
  }

  const B = BONES;
  return {
    root,
    pose(stride, effort, time) {
      const run = smooth(0.35, 0.9, effort);
      const go = smooth(0, 0.12, effort);
      const sin = Math.sin(stride);
      const breath = Math.sin(time * 1.7);
      const sway = Math.sin(time * 0.7) * (1 - go);
      const amp = go * mix(0.48, 0.92, run);
      const bone = (i: number, x: number, y = 0, z = 0) => bones[i].rotation.set(x, y, z);
      const drop = go * (Math.cos(stride * 2) * mix(0.012, 0.034, run) - mix(0.012, 0.045, run));
      bones[B.hips].position.set(sway * 0.012 + sin * 0.01 * go, 0.95 + drop, 0);
      bone(B.hips, run * 0.1, sin * 0.12 * go, -sway * 0.025);
      bone(B.spine, run * 0.1 + breath * 0.006, -sin * 0.1 * go, sway * 0.03);
      bone(B.chest, run * 0.06 + breath * 0.012, -sin * 0.16 * go, sway * 0.02);
      bone(
        B.head,
        -run * 0.2 - breath * 0.01,
        sin * 0.12 * go + Math.sin(time * 0.43) * 0.16 * (1 - go),
        0,
      );
      (
        [
          [B.thighL, 1],
          [B.thighR, -1],
        ] as const
      ).forEach(([thigh, side]) => {
        const swing = sin * side;
        const lift = Math.max(0, Math.cos(stride) * side);
        const stand = (1 - go) * (side * sway > 0 ? 0.03 : 0.1);
        const bend = go * (mix(0.16, 0.4, run) + lift * mix(0.75, 1.45, run)) + stand;
        bone(thigh, -swing * amp - go * mix(0.05, 0.25, run) - stand * 0.5, 0, side * 0.012);
        bone(thigh + 1, bend);
        bone(
          thigh + 2,
          swing * amp * 0.5 - bend * 0.35 + go * lift * 0.35 - stand * 0.2,
          side * 0.12 * (1 - go),
        );
      });
      (
        [
          [B.armL, 1],
          [B.armR, -1],
        ] as const
      ).forEach(([arm, side]) => {
        const swing = sin * side * amp;
        bone(
          arm,
          swing * mix(0.85, 0.95, run) + 0.03 + run * 0.12,
          0,
          -side * (ARM - 0.13 - run * 0.08 - breath * 0.006),
        );
        bone(arm + 1, -0.2 - go * 0.12 - run * 1.25 + swing * 0.25, 0, -side * 0.06);
        bone(arm + 2, -0.05, 0, -side * 0.05);
      });
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((mat) => mat.dispose());
      skeleton.dispose();
    },
  };
}

/** 1 where a beard grows, fading out at its edges. */
function beardAt(ax: number, y: number, z: number) {
  const jaw = smooth(-0.036, -0.056, y + Math.max(0, 0.06 - z) * -0.35 + (ax > 0.05 ? -0.012 : 0));
  const lip = smooth(-0.044, -0.05, y) * smooth(0.034, 0.026, ax);
  const mouth = smooth(0.0045, 0.0085, Math.hypot(Math.max(0, ax - 0.017) * 1, y + 0.0665));
  return Math.max(jaw, lip) * mouth * smooth(-0.015, 0.02, z);
}
