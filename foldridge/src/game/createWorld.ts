import {
  ACESFilmicToneMapping,
  AmbientLight,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DodecahedronGeometry,
  FogExp2,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PRESETS, type Quality } from "./quality";
import { paint, tintedMaterial } from "./geometry";
import type { Obstacle } from "./openWorld";
import type { Place } from "./places";
import {
  HEIGHT_STOPS,
  ISLANDS,
  TERRAIN_CELL,
  WATER,
  bandHeight,
  heightAt,
  segmentsFor,
  type Island,
} from "./terrain";

export type World = {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  terrain: Mesh[];
  /** Trees and rocks to bump into. */
  obstacles: Obstacle[];
  solidMat: MeshLambertMaterial;
  wireMat: MeshBasicMaterial;
  waterMat: MeshStandardMaterial;
  water: Mesh;
  craft: Group;
  /** Body and trim paint of the plane. */
  livery: { body: MeshStandardMaterial; trim: MeshStandardMaterial };
  prop: Mesh;
  sun: DirectionalLight;
  hemi: HemisphereLight;
  ambient: AmbientLight;
  skyBody: Mesh;
  skyMat: MeshBasicMaterial;
  skyDome: Mesh;
  skyDomeMat: ShaderMaterial;
  stars: Points;
  starsMat: PointsMaterial;
  clouds: Group;
  cloudMesh: InstancedMesh;
  cloudMat: MeshLambertMaterial;
  fog: FogExp2;
  night: boolean;
  quality: Quality;
  dispose: () => void;
};

const WATER_SIZE = 1600;
/** Thin enough that the next island shows as a hazy outline from the beach. */
const FOG_DAY = 0.0031;

/** Sun / moon offsets from the craft. The visible disc sits along the same direction. */
const SUN_DAY = new Vector3(96, 86, 28);
const SUN_NIGHT = new Vector3(-78, 54, -36);

const SKY = {
  day: { top: "#5f97c4", horizon: "#c9e0e8", bottom: "#b9d5e2", glow: "#ffe3b3" },
  night: { top: "#03050b", horizon: "#1a2230", bottom: "#141a24", glow: "#9fb0d6" },
};

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Drops triangles too deep to show through the waves. */
function aboveSeabed(geo: BufferGeometry) {
  const pos = geo.attributes.position;
  const kept: number[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    if (Math.max(pos.getY(i), pos.getY(i + 1), pos.getY(i + 2)) < WATER - 0.6) continue;
    for (let k = i; k < i + 3; k++) kept.push(pos.getX(k), pos.getY(k), pos.getZ(k));
  }
  geo.dispose();
  const out = new BufferGeometry();
  out.setAttribute("position", new BufferAttribute(new Float32Array(kept), 3));
  return out;
}

function buildTerrain(island: Island) {
  const segments = segmentsFor(island);
  const size = segments * TERRAIN_CELL;
  const geo = new PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);
  geo.translate(island.x, 0, island.z);
  const src = geo.attributes.position;
  for (let i = 0; i < src.count; i++) {
    src.setY(i, heightAt(src.getX(i), src.getZ(i)));
  }
  const non = aboveSeabed(geo.toNonIndexed());
  geo.dispose();
  const pos = non.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const color = new Color();
  const shade = new Color("#4a463f");
  const stops = HEIGHT_STOPS.map((stop) => ({ h: stop.h, color: new Color(stop.hex) }));
  const jitter = mulberry32(0x7e11);

  for (let i = 0; i < pos.count; i += 3) {
    let h = 0;
    for (let k = 0; k < 3; k++) h += pos.getY(i + k);
    h = bandHeight(island, h / 3);
    if (h <= stops[0].h) color.copy(stops[0].color);
    else if (h >= stops[stops.length - 1].h) color.copy(stops[stops.length - 1].color);
    else {
      let s = 0;
      while (s < stops.length - 2 && h > stops[s + 1].h) s++;
      const a = stops[s];
      const b = stops[s + 1];
      const t = (h - a.h) / (b.h - a.h);
      color.copy(a.color).lerp(b.color, t);
    }
    const ax = pos.getX(i);
    const ay = pos.getY(i);
    const az = pos.getZ(i);
    const bx = pos.getX(i + 1) - ax;
    const by = pos.getY(i + 1) - ay;
    const bz = pos.getZ(i + 1) - az;
    const cx = pos.getX(i + 2) - ax;
    const cy = pos.getY(i + 2) - ay;
    const cz = pos.getZ(i + 2) - az;
    const nx = by * cz - bz * cy;
    const ny = bz * cx - bx * cz;
    const nz = bx * cy - by * cx;
    const upness = Math.abs(ny) / (Math.hypot(nx, ny, nz) || 1);
    color.lerp(shade, Math.min(0.42, (1 - upness) * 0.45));
    // Small per-facet brightness variation keeps large flat areas from reading as plastic.
    color.multiplyScalar(0.94 + jitter() * 0.1);
    for (let k = 0; k < 3; k++) {
      colors[(i + k) * 3] = color.r;
      colors[(i + k) * 3 + 1] = color.g;
      colors[(i + k) * 3 + 2] = color.b;
    }
  }
  non.setAttribute("color", new BufferAttribute(colors, 3));
  non.computeVertexNormals();
  non.computeBoundingSphere();
  return non;
}

type Prop = { x: number; y: number; z: number; s: number; yaw: number };

function scatterProps(island: Island, places: Place[]) {
  const rand = mulberry32(0x51ed + island.seed);
  const pines: Prop[] = [];
  const broadleaf: Prop[] = [];
  const bushes: Prop[] = [];
  const rocks: Prop[] = [];
  const share = (island.radius / 198) ** 2;
  const LIMITS = {
    pines: 260 * share,
    broadleaf: 200 * share,
    bushes: 260 * share,
    rocks: 130 * share,
  };
  for (let n = 0; n < 6000 * share; n++) {
    const x = island.x + (rand() * 2 - 1) * island.radius;
    const z = island.z + (rand() * 2 - 1) * island.radius;
    const y = heightAt(x, z);
    if (y < WATER + 0.4) continue;
    if (places.some((p) => Math.hypot(p.x - x, p.z - z) < 22)) continue;
    const h = bandHeight(island, y);
    const slope =
      Math.abs(heightAt(x + 2, z) - heightAt(x - 2, z)) +
      Math.abs(heightAt(x, z + 2) - heightAt(x, z - 2));
    const pick = rand();
    const item = { x, y, z, s: 0.75 + rand() * 1.15, yaw: rand() * Math.PI * 2 };
    if (h >= 11 && slope < 4 && rocks.length < LIMITS.rocks && pick < 0.45) {
      rocks.push({ ...item, s: 0.45 + rand() * 1.2 });
    } else if (slope > 2.4) {
      continue;
    } else if (h > 2 && h < 7 && broadleaf.length < LIMITS.broadleaf && pick < 0.5) {
      broadleaf.push(item);
    } else if (h > 4 && h < 16 && pines.length < LIMITS.pines && pick < 0.75) {
      pines.push(item);
    } else if (h > 1.8 && h < 13 && bushes.length < LIMITS.bushes) {
      bushes.push({ ...item, s: 0.5 + rand() * 0.7 });
    }
  }
  return { pines, broadleaf, bushes, rocks };
}

function instanced(
  geo: BufferGeometry,
  mat: Material,
  items: Prop[],
  palette: string[],
  yLift = 0,
  seed = 1,
) {
  const mesh = new InstancedMesh(geo, mat, Math.max(1, items.length));
  const dummy = new Object3D();
  const color = new Color();
  const colors = palette.map((hex) => new Color(hex));
  const rand = mulberry32(seed);
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    dummy.position.set(item.x, item.y + yLift * item.s, item.z);
    dummy.rotation.set(0, item.yaw, 0);
    dummy.scale.set(item.s, item.s * (0.85 + rand() * 0.35), item.s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    color.copy(colors[Math.floor(rand() * colors.length)]).multiplyScalar(0.92 + rand() * 0.16);
    mesh.setColorAt(i, color);
  }
  mesh.count = items.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  // One mesh per island, so islands behind the camera are skipped.
  mesh.computeBoundingSphere();
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function pineGeometry() {
  const trunk = new CylinderGeometry(0.12, 0.18, 0.9, 5).translate(0, 0.45, 0);
  const low = new ConeGeometry(1.1, 1.8, 6).translate(0, 1.5, 0);
  const high = new ConeGeometry(0.78, 1.5, 6).translate(0, 2.45, 0);
  return mergeGeometries([paint(trunk, "#5c4636"), paint(low, "#ffffff"), paint(high, "#e6ece6")]);
}

function broadleafGeometry() {
  const trunk = new CylinderGeometry(0.13, 0.2, 1.3, 5).translate(0, 0.65, 0);
  const crown = new IcosahedronGeometry(1.15, 0).scale(1, 0.85, 1).translate(0, 2.0, 0);
  const side = new IcosahedronGeometry(0.7, 0).translate(0.55, 1.7, 0.2);
  return mergeGeometries([
    paint(trunk, "#5c4636"),
    paint(crown, "#ffffff"),
    paint(side, "#dfe6d8"),
  ]);
}

function buildCraft() {
  const bone = new MeshStandardMaterial({ color: "#e2ded3", flatShading: true, roughness: 0.55 });
  const ink = new MeshStandardMaterial({ color: "#2c3531", flatShading: true, roughness: 0.4 });
  const clay = new MeshStandardMaterial({ color: "#c46a4a", flatShading: true, roughness: 0.5 });
  const glass = new MeshStandardMaterial({
    color: "#26333a",
    flatShading: true,
    roughness: 0.08,
    metalness: 0.6,
  });
  const craft = new Group();

  const bodyGeo = new CylinderGeometry(0.15, 0.28, 1.85, 8);
  bodyGeo.rotateX(-Math.PI / 2);
  craft.add(new Mesh(bodyGeo, bone));

  const noseGeo = new ConeGeometry(0.16, 0.52, 8);
  noseGeo.rotateX(-Math.PI / 2);
  const nose = new Mesh(noseGeo, clay);
  nose.position.z = 1.16;
  craft.add(nose);

  const wing = new Mesh(new BoxGeometry(3.15, 0.07, 0.7), bone);
  wing.position.set(0, 0.02, 0.08);
  craft.add(wing);

  for (const side of [-1, 1]) {
    const tip = new Mesh(new BoxGeometry(0.32, 0.075, 0.5), clay);
    tip.position.set(side * 1.42, 0.025, 0.06);
    craft.add(tip);
  }

  const stripe = new Mesh(new BoxGeometry(0.04, 0.3, 0.12), clay);
  stripe.position.set(0, 0.33, -0.95);
  craft.add(stripe);

  const tail = new Mesh(new BoxGeometry(1.05, 0.05, 0.38), bone);
  tail.position.set(0, 0.04, -0.86);
  craft.add(tail);

  const fin = new Mesh(new BoxGeometry(0.06, 0.42, 0.36), ink);
  fin.position.set(0, 0.24, -0.84);
  craft.add(fin);

  const canopy = new Mesh(new SphereGeometry(0.17, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), glass);
  canopy.scale.set(0.9, 1, 1.9);
  canopy.position.set(0, 0.12, 0.22);
  craft.add(canopy);

  // Floats with small wheels: it can use beaches, fields and open water.
  for (const side of [-1, 1]) {
    const float = new Mesh(new BoxGeometry(0.26, 0.2, 2.1), bone);
    float.position.set(side * 0.62, -0.95, 0.15);
    const toe = new Mesh(new BoxGeometry(0.27, 0.21, 0.4), clay);
    toe.position.set(side * 0.62, -0.945, 1.05);
    craft.add(float, toe);
    for (const z of [-0.35, 0.55]) {
      const strut = new Mesh(new BoxGeometry(0.05, 0.95, 0.07), ink);
      strut.position.set(side * 0.42, -0.45, z);
      strut.rotation.z = side * 0.42;
      const wheel = new Mesh(new CylinderGeometry(0.09, 0.09, 0.1, 7), ink);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(side * 0.62, -1.06, z);
      craft.add(strut, wheel);
    }
  }

  const prop = new Mesh(new BoxGeometry(1.15, 0.07, 0.035), ink);
  prop.position.set(0, 0, 1.46);
  craft.add(prop);

  craft.traverse((obj) => {
    if ((obj as Mesh).isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  craft.scale.setScalar(1.35);
  return { craft, prop, livery: { body: bone, trim: clay }, materials: [bone, ink, clay, glass] };
}

function buildSky() {
  const mat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    uniforms: {
      top: { value: new Color(SKY.day.top) },
      horizon: { value: new Color(SKY.day.horizon) },
      bottom: { value: new Color(SKY.day.bottom) },
      glow: { value: new Color(SKY.day.glow) },
      sunDir: { value: SUN_DAY.clone().normalize() },
      glowStrength: { value: 0.55 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 top;
      uniform vec3 horizon;
      uniform vec3 bottom;
      uniform vec3 glow;
      uniform vec3 sunDir;
      uniform float glowStrength;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float up = d.y;
        vec3 col = up > 0.0
          ? mix(horizon, top, pow(smoothstep(0.0, 0.85, up), 0.7))
          : mix(horizon, bottom, smoothstep(0.0, -0.12, up));
        float s = max(dot(d, normalize(sunDir)), 0.0);
        col += glow * (pow(s, 6.0) * 0.18 + pow(s, 48.0) * 0.45) * glowStrength;
        // Not tone-mapped: three applies fog after tone mapping, so this matches the fog exactly.
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const dome = new Mesh(new SphereGeometry(650, 32, 16), mat);
  dome.renderOrder = -1;
  dome.frustumCulled = false;
  return { dome, mat };
}

function buildWater() {
  const mat = new MeshStandardMaterial({
    color: "#1a5560",
    roughness: 0.18,
    metalness: 0.08,
    flatShading: true,
  });
  const time = { value: 0 };
  mat.userData.time = time;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
        vec4 wpW = modelMatrix * vec4(position, 1.0);
        float wave = sin(wpW.x * 0.11 + uTime * 0.9) * 0.16
          + sin(wpW.z * 0.13 - uTime * 0.7) * 0.14
          + sin((wpW.x + wpW.z) * 0.07 + uTime * 1.3) * 0.09;
        transformed.z += wave;`,
      );
  };
  // setQuality gives it its real geometry.
  const water = new Mesh(new PlaneGeometry(WATER_SIZE, WATER_SIZE), mat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER;
  water.receiveShadow = true;
  return { water, mat };
}

export function createWorld(
  host: HTMLElement,
  spawn: { x: number; z: number },
  places: Place[],
  quality: Quality = "high",
): World {
  const renderer = new WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
    failIfMajorPerformanceCaveat: false,
  });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.domElement.className = "h-full w-full touch-none";
  renderer.domElement.setAttribute("role", "img");
  renderer.domElement.setAttribute("aria-label", "Low-poly islands");
  host.appendChild(renderer.domElement);

  const scene = new Scene();
  const fog = new FogExp2(SKY.day.horizon, FOG_DAY);
  scene.fog = fog;
  scene.background = new Color(SKY.day.horizon);

  const camera = new PerspectiveCamera(66, 1, 0.12, 900);
  camera.position.set(spawn.x, 30, spawn.z + 18);

  const { dome: skyDome, mat: skyDomeMat } = buildSky();
  scene.add(skyDome);

  const sun = new DirectionalLight("#ffe6c4", 1.75);
  sun.position.set(80, 140, 40);
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 400;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.35;
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new HemisphereLight("#d5e7f2", "#7d8a62", 0.78);
  scene.add(hemi);
  const ambient = new AmbientLight("#f3f1ea", 0.22);
  scene.add(ambient);

  const solidMat = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const wireMat = new MeshBasicMaterial({ vertexColors: true, wireframe: true });
  const terrain = ISLANDS.map((island) => {
    const mesh = new Mesh(buildTerrain(island), solidMat);
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  });

  const { water, mat: waterMat } = buildWater();
  scene.add(water);

  const obstacles: Obstacle[] = [];
  const pineGeo = pineGeometry();
  const broadleafGeo = broadleafGeometry();
  const bushGeo = new IcosahedronGeometry(0.7, 0).scale(1, 0.7, 1);
  const rockGeo = new DodecahedronGeometry(0.7, 0);
  const treeMat = tintedMaterial();
  const plainMat = new MeshLambertMaterial({ flatShading: true });
  const PINE = ["#2f5a38", "#3d6a40", "#254a32", "#355e3a"];
  const BROADLEAF = ["#5d8a3c", "#6f9440", "#4f7a36", "#88a24a"];
  const BUSH = ["#4a6e34", "#5b7d3a", "#3f6330", "#6d8a44"];
  const ROCK = ["#8d8274", "#6e655c", "#b3a898", "#7d766c"];
  for (const island of ISLANDS) {
    const { pines, broadleaf, bushes, rocks } = scatterProps(island, places);
    scene.add(
      instanced(pineGeo, treeMat, pines, PINE, 0, 11),
      instanced(broadleafGeo, treeMat, broadleaf, BROADLEAF, 0, 12),
      instanced(bushGeo, plainMat, bushes, BUSH, 0.3, 13),
      instanced(rockGeo, plainMat, rocks, ROCK, 0.3, 14),
    );
    for (const t of [...pines, ...broadleaf]) obstacles.push({ x: t.x, z: t.z, r: 0.3 * t.s });
    for (const r of rocks) if (r.s > 0.7) obstacles.push({ x: r.x, z: r.z, r: 0.6 * r.s });
  }

  const { craft, prop, livery, materials: craftMats } = buildCraft();
  scene.add(craft);

  const cloudMat = new MeshLambertMaterial({ color: "#eef3f4", flatShading: true });
  const clouds = new Group();
  const puff = new IcosahedronGeometry(1, 1);
  const PUFFS = 180;
  const cloudMesh = new InstancedMesh(puff, cloudMat, PUFFS);
  const cloudDummy = new Object3D();
  const cloudRand = mulberry32(0xc104);
  for (let i = 0; i < PUFFS; i++) {
    const cluster = Math.floor(i / 6);
    const clusterRand = mulberry32(0x900 + cluster);
    const ang = (cluster / 30) * Math.PI * 2 * 3 + clusterRand();
    const rad = 40 + Math.sqrt(clusterRand()) * 520;
    const baseY = 66 + clusterRand() * 22;
    const k = i % 6;
    cloudDummy.position.set(
      Math.cos(ang) * rad + (k - 2.5) * 2.6 + (cloudRand() - 0.5) * 3,
      baseY + (cloudRand() - 0.3) * 2.4,
      Math.sin(ang) * rad + (cloudRand() - 0.5) * 6,
    );
    const big = k === 2 || k === 3 ? 1.5 : 1;
    cloudDummy.scale.set(
      (2.2 + cloudRand() * 2) * big,
      (1.3 + cloudRand() * 0.8) * big,
      (2 + cloudRand() * 1.8) * big,
    );
    cloudDummy.rotation.set(cloudRand(), cloudRand(), cloudRand());
    cloudDummy.updateMatrix();
    cloudMesh.setMatrixAt(i, cloudDummy.matrix);
  }
  cloudMesh.instanceMatrix.needsUpdate = true;
  cloudMesh.frustumCulled = false;
  clouds.add(cloudMesh);
  scene.add(clouds);

  const starPositions = new Float32Array(700 * 3);
  for (let i = 0; i < 700; i++) {
    const y = 0.12 + Math.random() * 0.88;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const a = Math.random() * Math.PI * 2;
    const rad = 520;
    starPositions[i * 3] = Math.cos(a) * r * rad;
    starPositions[i * 3 + 1] = y * rad * 0.6;
    starPositions[i * 3 + 2] = Math.sin(a) * r * rad;
  }
  const starGeo = new BufferGeometry();
  starGeo.setAttribute("position", new BufferAttribute(starPositions, 3));
  const starsMat = new PointsMaterial({
    color: "#dfe6f4",
    size: 1.6,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
  });
  const stars = new Points(starGeo, starsMat);
  stars.visible = false;
  stars.frustumCulled = false;
  scene.add(stars);

  const skyMat = new MeshBasicMaterial({ color: "#fff0d6", fog: false });
  const skyBody = new Mesh(new SphereGeometry(11, 16, 12), skyMat);
  scene.add(skyBody);

  const world: World = {
    renderer,
    scene,
    camera,
    terrain,
    obstacles,
    solidMat,
    wireMat,
    waterMat,
    water,
    craft,
    livery,
    prop,
    sun,
    hemi,
    ambient,
    skyBody,
    skyMat,
    skyDome,
    skyDomeMat,
    stars,
    starsMat,
    clouds,
    cloudMesh,
    cloudMat,
    fog,
    night: false,
    quality,
    dispose: () => {},
  };

  world.dispose = () => {
    const geos = new Set<BufferGeometry>();
    const mats = new Set<Material>([solidMat, wireMat, ...craftMats]);
    scene.traverse((obj) => {
      const mesh = obj as Mesh;
      if (mesh.geometry) geos.add(mesh.geometry);
      const material = mesh.material as Material | Material[] | undefined;
      if (!material) return;
      if (Array.isArray(material)) material.forEach((m) => mats.add(m));
      else mats.add(material);
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    sun.shadow.map?.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };

  setQuality(world, quality);
  return world;
}

/** Applies a preset. See PRESETS for what each one draws. */
export function setQuality(world: World, quality: Quality) {
  const preset = PRESETS[quality];
  world.quality = quality;

  for (const mesh of world.terrain) mesh.castShadow = preset.sceneryShadows;
  world.cloudMesh.castShadow = preset.sceneryShadows;
  const view = world.sun.shadow.camera;
  view.left = view.bottom = -preset.shadowRange;
  view.right = view.top = preset.shadowRange;
  view.updateProjectionMatrix();

  const water = world.water.geometry as PlaneGeometry;
  if (water.parameters.widthSegments !== preset.waterSegments) {
    water.dispose();
    world.water.geometry = new PlaneGeometry(
      WATER_SIZE,
      WATER_SIZE,
      preset.waterSegments,
      preset.waterSegments,
    );
  }

  setShadowMapSize(world, preset.shadowMapSize);
}

/** Name of the graphics chip as the browser reports it; empty when it won't say. */
export function graphicsName(world: World) {
  const gl = world.renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
}

/** Turns shadow drawing on or off; materials recompile once when it changes. */
function setShadows(world: World, shadows: boolean) {
  if (world.renderer.shadowMap.enabled !== shadows) {
    world.renderer.shadowMap.enabled = shadows;
    world.scene.traverse((obj) => {
      const material = (obj as Mesh).material as Material | Material[] | undefined;
      if (!material) return;
      (Array.isArray(material) ? material : [material]).forEach((m) => (m.needsUpdate = true));
    });
  }
  world.sun.castShadow = shadows;
}

/** Size 0 turns shadows off. */
export function setShadowMapSize(world: World, size: number) {
  setShadows(world, size > 0);
  const shadow = world.sun.shadow;
  if (size === 0 || shadow.mapSize.x === size) return;
  shadow.mapSize.set(size, size);
  shadow.map?.dispose();
  shadow.map = null;
}

/** `scale` comes from the frame-rate governor and trims resolution on slow devices. */
export function pixelRatioFor(quality: Quality, width: number, scale = 1) {
  const dpr = window.devicePixelRatio || 1;
  const preset = PRESETS[quality];
  const cap = width < 800 ? preset.pixelRatioNarrow : preset.pixelRatioWide;
  return Math.max(0.5, Math.min(dpr, cap) * scale);
}

const _sunOffset = new Vector3();

/** Per-frame: keeps sky, sun, shadows and water centered on the craft. */
export function updateWorld(world: World, focus: Vector3, time: number) {
  const cam = world.camera.position;
  const offset = world.night ? SUN_NIGHT : SUN_DAY;

  // Snap the shadow camera to whole shadow texels so edges don't shimmer while flying.
  const texel = (world.sun.shadow.camera.right * 2) / world.sun.shadow.mapSize.x;
  const fx = Math.round(focus.x / texel) * texel;
  const fz = Math.round(focus.z / texel) * texel;
  world.sun.position.set(fx + offset.x, focus.y + offset.y, fz + offset.z);
  world.sun.target.position.set(fx, focus.y, fz);
  world.sun.target.updateMatrixWorld();

  _sunOffset.copy(offset).normalize();
  world.skyBody.position.copy(cam).addScaledVector(_sunOffset, 220);
  world.skyDome.position.copy(cam);
  (world.skyDomeMat.uniforms.sunDir.value as Vector3).copy(_sunOffset);
  world.stars.position.set(cam.x, 0, cam.z);

  // Water follows the camera in whole grid steps; waves are in world space so they don't slide.
  const cell = WATER_SIZE / PRESETS[world.quality].waterSegments;
  world.water.position.x = Math.round(cam.x / cell) * cell;
  world.water.position.z = Math.round(cam.z / cell) * cell;
  (world.waterMat.userData.time as { value: number }).value = time;
}

export function applyMood(world: World, night: boolean) {
  world.night = night;
  const sky = night ? SKY.night : SKY.day;
  const u = world.skyDomeMat.uniforms;
  (u.top.value as Color).set(sky.top);
  (u.horizon.value as Color).set(sky.horizon);
  (u.bottom.value as Color).set(sky.bottom);
  (u.glow.value as Color).set(sky.glow);
  u.glowStrength.value = night ? 0.35 : 0.55;
  world.fog.color.set(sky.horizon);
  (world.scene.background as Color).set(sky.horizon);
  if (night) {
    world.fog.density = 0.0045;
    world.sun.color.set("#c9d6f2");
    world.sun.intensity = 0.7;
    world.sun.shadow.intensity = 0.6;
    world.hemi.color.set("#44587c");
    world.hemi.groundColor.set("#30362f");
    world.hemi.intensity = 0.95;
    world.ambient.color.set("#c5ced8");
    world.ambient.intensity = 0.3;
    world.skyMat.color.set("#eef2fb");
    world.waterMat.color.set("#0e2c34");
    world.cloudMat.color.set("#3a4356");
    world.stars.visible = true;
    world.starsMat.opacity = 0.9;
    world.renderer.toneMappingExposure = 0.95;
  } else {
    world.fog.density = FOG_DAY;
    world.sun.color.set("#ffe6c4");
    world.sun.intensity = 1.75;
    world.sun.shadow.intensity = 0.85;
    world.hemi.color.set("#d5e7f2");
    world.hemi.groundColor.set("#7d8a62");
    world.hemi.intensity = 0.78;
    world.ambient.color.set("#f3f1ea");
    world.ambient.intensity = 0.22;
    world.skyMat.color.set("#fff0d6");
    world.waterMat.color.set("#1a5560");
    world.cloudMat.color.set("#eef3f4");
    world.stars.visible = false;
    world.renderer.toneMappingExposure = 1.02;
  }
}
