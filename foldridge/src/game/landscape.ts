/** Ground, roads, trees, rocks and grass. */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Vector3,
  type Material,
  type Scene,
  type Texture,
} from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MAP_SPAN } from "./atmosphere";
import type { Obstacle } from "./openWorld";
import type { Place } from "./places";
import {
  ISLANDS,
  ROAD_HALF_WIDTH,
  TERRAIN_CELL,
  WATER,
  bandHeight,
  gridOf,
  heightAt,
  roadDistance,
  roads,
  type Island,
} from "./terrain";
import { barkTexture, leafTexture, mulberry32, needleTexture, roadTexture } from "./textures";

/** Shared by everything that moves in the wind. */
export const windTime = { value: 0 };

export function groundMaterial(layers: Texture) {
  const material = new MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.55 });
  /** 1 adds small bumps lit by the sun; costs a little per pixel. */
  const detail = { value: 1 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.layers = { value: layers };
    shader.uniforms.detail = detail;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float road;\nattribute float band;\nvarying vec3 vW;\nvarying vec3 vN;\nvarying vec2 vInfo;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvW = position;\nvN = normal;\nvInfo = vec2(road, band);",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        uniform mediump sampler2DArray layers;
        uniform float detail;
        varying vec3 vW;
        varying vec3 vN;
        varying vec2 vInfo;
        // Two scales, turned against each other, hide the repeat. Slopes are worked out once by
        // the caller, so a surface that isn't showing can be skipped altogether.
        vec4 ground(vec2 p, vec2 dx, vec2 dy, float layer) {
          const mat2 turn = mat2(0.8, 0.6, -0.6, 0.8) * 0.047;
          vec4 near = textureGrad(layers, vec3(p * 0.21, layer), dx * 0.21, dy * 0.21);
          vec4 wide = textureGrad(layers, vec3(turn * p, layer), turn * dx, turn * dy);
          return vec4(near.rgb * (0.45 + wide.rgb * 0.5 / max(0.12, dot(wide.rgb, vec3(0.333)))) * mix(0.8, 1.2, wide.a), near.a * 0.7 + wide.a * 0.3);
        }`,
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        vec3 gn = normalize(vN);
        float macro = texture(layers, vec3(vW.xz * 0.006, 0.0)).a;
        float band = vInfo.y + (macro - 0.5) * 7.0;
        float steep = 1.0 - gn.y;
        vec2 dx = dFdx(vW.xz), dy = dFdy(vW.xz);
        vec3 side = abs(gn);
        float rockHint = max(smoothstep(0.07, 0.17, steep), smoothstep(12.0, 18.0, band));
        float sandHint = smoothstep(3.6, 1.8, vInfo.y);
        float gravelHint = smoothstep(7.7, 2.9, vInfo.x);
        vec4 mixed = vec4(0.3, 0.3, 0.2, 0.5);
        float wRock = rockHint;
        float dry = smoothstep(7.0, 15.0, band);
        if (rockHint < 0.99) {
          vec4 grass = ground(vW.xz, dx, dy, 0.0);
          grass.rgb *= mix(vec3(0.95, 1.0, 0.78), vec3(1.35, 1.08, 0.74), dry * 0.8) * (0.62 + macro * 0.55);
          mixed = grass;
        }
        if (rockHint > 0.01) {
          bool flat3 = steep < 0.2;
          bool alongX = side.x > side.z;
          vec2 rp = flat3 ? vW.xz : alongX ? vW.zy : vW.xy;
          vec2 rx = flat3 ? dx : alongX ? dFdx(vW.zy) : dFdx(vW.xy);
          vec2 ry = flat3 ? dy : alongX ? dFdy(vW.zy) : dFdy(vW.xy);
          vec4 rock = ground(rp, rx, ry, 1.0);
          // Taller parts of each texture win at the seams, so grass creeps into cracks.
          wRock = rockHint > 0.99 ? 1.0 : smoothstep(0.3, 0.7, rockHint + (rock.a - mixed.a) * 0.45);
          mixed = mix(mixed, rock, wRock);
        }
        float wSand = 0.0;
        if (sandHint > 0.0) {
          wSand = smoothstep(3.1, 2.2, vInfo.y + (mixed.a - 0.5) * 0.8);
          mixed = mix(mixed, ground(vW.xz, dx, dy, 2.0), wSand);
        }
        float wet = smoothstep(1.75, 1.2, vW.y);
        mixed.rgb *= mix(1.0, 0.5, wet);
        float shoulder = 0.0;
        if (gravelHint > 0.0) {
          vec4 gravel = ground(vW.xz * 1.7, dx * 1.7, dy * 1.7, 3.0);
          shoulder = smoothstep(6.4, 4.2, vInfo.x + (gravel.a - 0.5) * 2.6);
          mixed = mix(mixed, gravel, shoulder);
        }
        diffuseColor.rgb = mixed.rgb;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "float roughnessFactor = mix(roughness, 0.35, wet);",
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `
        if (detail > 0.5 && vFogDepth < 45.0) {
          // Slope of the winning texture's height, read from its neighbours.
          float kind = shoulder > 0.5 ? 3.0 : wSand > 0.5 ? 2.0 : wRock > 0.5 ? 1.0 : 0.0;
          vec2 bp = (kind == 1.0 && steep > 0.2 ? (side.x > side.z ? vW.zy : vW.xy) : vW.xz) * 0.21;
          float bumpLod = max(0.0, log2(max(length(dx), length(dy)) * 0.21 * 512.0));
          float h0 = textureLod(layers, vec3(bp, kind), bumpLod).a;
          vec2 dh = vec2(textureLod(layers, vec3(bp + vec2(0.004, 0.0), kind), bumpLod).a, textureLod(layers, vec3(bp + vec2(0.0, 0.004), kind), bumpLod).a) - h0;
          dh *= (kind == 1.0 ? 1.7 : 1.1) * (1.0 - vFogDepth / 45.0);
          vec3 bent = kind == 1.0 && steep > 0.2
            ? (side.x > side.z ? vec3(0.0, -dh.y, -dh.x) : vec3(-dh.x, -dh.y, 0.0))
            : vec3(-dh.x, 0.0, -dh.y);
          normal = normalize((viewMatrix * vec4(gn + bent, 0.0)).xyz);
        }`,
      );
  };
  return { material, detail };
}

export function buildGround(island: Island) {
  const grid = gridOf(island);
  const { size, half, height, road } = grid;
  const position = new Float32Array(size * size * 3);
  const normal = new Float32Array(size * size * 3);
  const band = new Float32Array(size * size);
  const n = new Vector3();
  for (let iz = 0; iz < size; iz++) {
    for (let ix = 0; ix < size; ix++) {
      const k = iz * size + ix;
      position[k * 3] = island.x - half + ix * TERRAIN_CELL;
      position[k * 3 + 1] = height[k];
      position[k * 3 + 2] = island.z - half + iz * TERRAIN_CELL;
      band[k] = bandHeight(island, height[k]);
      const w = height[ix > 0 ? k - 1 : k];
      const e = height[ix < size - 1 ? k + 1 : k];
      const no = height[iz > 0 ? k - size : k];
      const so = height[iz < size - 1 ? k + size : k];
      n.set(w - e, 2 * TERRAIN_CELL, no - so).normalize();
      n.toArray(normal, k * 3);
    }
  }
  const index: number[] = [];
  for (let iz = 0; iz < size - 1; iz++) {
    for (let ix = 0; ix < size - 1; ix++) {
      const a = iz * size + ix;
      const b = a + size;
      // Skip open sea bed.
      if (Math.max(height[a], height[b], height[a + 1], height[b + 1]) < 0.04) continue;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(position, 3));
  geo.setAttribute("normal", new BufferAttribute(normal, 3));
  geo.setAttribute("band", new BufferAttribute(band, 1));
  geo.setAttribute("road", new BufferAttribute(road, 1));
  geo.setIndex(index);
  return geo;
}

/** Smooth ribbons of asphalt laid on the levelled ground. */
export function buildRoads() {
  const ACROSS = 6;
  const parts = roads().map(({ points, closed }) => {
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    const count = points.length + (closed ? 1 : 0);
    let along = 0;
    for (let i = 0; i < count; i++) {
      const at = (k: number) =>
        points[
          closed ? (k + points.length) % points.length : Math.max(0, Math.min(points.length - 1, k))
        ];
      const p = at(i);
      const back = at(i - 1);
      const next = at(i + 1);
      const len = Math.hypot(next.x - back.x, next.z - back.z) || 1;
      const nx = -(next.z - back.z) / len;
      const nz = (next.x - back.x) / len;
      if (i > 0) along += Math.hypot(p.x - back.x, p.z - back.z);
      for (let j = 0; j <= ACROSS; j++) {
        const t = j / ACROSS - 0.5;
        const x = p.x + nx * t * ROAD_HALF_WIDTH * 2;
        const z = p.z + nz * t * ROAD_HALF_WIDTH * 2;
        // Side roads tuck just under the coast road where they meet.
        position.push(x, heightAt(x, z) + (closed ? 0.075 : 0.05), z);
        uv.push(j / ACROSS, along / 12);
      }
      if (i === 0) continue;
      for (let j = 0; j < ACROSS; j++) {
        const a = (i - 1) * (ACROSS + 1) + j;
        const b = a + ACROSS + 1;
        index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(position, 3));
    geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    geo.setIndex(index);
    geo.computeVertexNormals();
    return geo;
  });
  const material = new MeshStandardMaterial({
    map: roadTexture(),
    roughness: 0.8,
    envMapIntensity: 0.7,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new Mesh(mergeGeometries(parts), material);
  mesh.receiveShadow = true;
  return mesh;
}

/** White marker posts with a reflector, along both sides of the coast roads. */
function buildPosts() {
  const spots: { x: number; z: number; yaw: number }[] = [];
  for (const { points, closed } of roads()) {
    if (!closed) continue;
    for (let i = 0; i < points.length; i += 7) {
      const p = points[i];
      const q = points[(i + 1) % points.length];
      const yaw = Math.atan2(q.x - p.x, q.z - p.z);
      for (const side of [-1, 1]) {
        const x = p.x + Math.cos(yaw) * side * 4.7;
        const z = p.z - Math.sin(yaw) * side * 4.7;
        if (roadDistance(x, z) > 4.2) spots.push({ x, z, yaw });
      }
    }
  }
  const post = new CylinderGeometry(0.06, 0.07, 1, 8).translate(0, 0.5, 0);
  const band = new CylinderGeometry(0.072, 0.072, 0.16, 8).translate(0, 0.82, 0);
  const mesh = new InstancedMesh(
    mergeGeometries([post, band], true),
    [
      new MeshStandardMaterial({ color: "#e9e7e0", roughness: 0.5 }),
      new MeshStandardMaterial({ color: "#d8401f", emissive: "#a02408", emissiveIntensity: 0.6 }),
    ],
    spots.length,
  );
  const d = new Object3D();
  spots.forEach((s, i) => {
    d.position.set(s.x, heightAt(s.x, s.z), s.z);
    d.rotation.y = s.yaw;
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
  });
  mesh.computeBoundingSphere();
  mesh.castShadow = true;
  return mesh;
}

/** Leaf cards sway, keep their cover at a distance, and take a per-tree tint. */
function foliage(map: Texture, sway: number) {
  const material = new MeshStandardMaterial({
    map,
    alphaTest: 0.38,
    side: DoubleSide,
    roughness: 0.78,
    envMapIntensity: 0.7,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 at = instanceMatrix[3].xyz;
          float gust = sin(uTime * 1.1 + at.x * 0.07 + at.z * 0.05) * 0.6 + sin(uTime * 2.7 + at.x + position.y * 1.7) * 0.4;
          transformed.xz += vec2(gust, gust * 0.6) * position.y * ${sway.toFixed(3)};
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <map_fragment>",
        /* glsl */ `#include <map_fragment>
        vec2 texel = vMapUv * 256.0;
        float mip = 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel))) + 1e-6);
        diffuseColor.a *= 1.0 + max(0.0, mip) * 0.22;`,
      )
      // Both faces of a leaf use the crown's outward normal, for soft round shading.
      .replace(
        "#include <normal_fragment_begin>",
        "vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;\nfloat faceDirection = 1.0;",
      );
  };
  material.customProgramCacheKey = () => `foliage-${sway}`;
  return material;
}

const UP = new Vector3(0, 1, 0);

/** Points every normal of a card away from the middle of the crown. */
function roundNormals(geo: BufferGeometry, centre: Vector3, lift: number) {
  const pos = geo.attributes.position;
  const normal = geo.attributes.normal;
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).sub(centre).normalize().addScaledVector(UP, lift).normalize();
    normal.setXYZ(i, v.x, v.y, v.z);
  }
  return geo;
}

function crown(cards: number, centre: Vector3, reach: Vector3, size: number, seed: number) {
  const rand = mulberry32(seed);
  const d = new Object3D();
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < cards; i++) {
    // Even spread over a ball, pushed towards its surface.
    const y = 1 - ((i + 0.5) / cards) * 1.75;
    const a = i * 2.39996;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const depth = 0.55 + rand() * 0.4;
    d.position
      .set(Math.cos(a) * r, y, Math.sin(a) * r)
      .multiplyScalar(depth)
      .multiply(reach)
      .add(centre);
    d.rotation.set(rand() * 3, rand() * 6.3, rand() * 6.3);
    const s = size * (0.75 + rand() * 0.5);
    d.scale.set(s, s, 1);
    d.updateMatrix();
    parts.push(new PlaneGeometry(1, 1).applyMatrix4(d.matrix));
  }
  return roundNormals(mergeGeometries(parts), centre, 0.35);
}

function trunk(height: number, r: number, seed: number) {
  const geo = new CylinderGeometry(r * 0.45, r, height, 7, 5).translate(0, height / 2, 0);
  const rand = mulberry32(seed);
  const lean = rand() * 6.3;
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / height;
    const bend = Math.sin(t * 2.2) * r * 0.9;
    const flare = 1 + Math.max(0, 0.12 - t) * 5;
    pos.setX(i, pos.getX(i) * flare + Math.cos(lean) * bend);
    pos.setZ(i, pos.getZ(i) * flare + Math.sin(lean) * bend);
  }
  geo.computeVertexNormals();
  return geo;
}

function broadleafTree() {
  const wood = mergeGeometries([
    trunk(3.4, 0.2, 3),
    new CylinderGeometry(0.04, 0.1, 1.8, 5).rotateZ(-0.8).translate(0.7, 2.9, 0.1),
    new CylinderGeometry(0.04, 0.1, 1.6, 5).rotateX(0.8).translate(-0.1, 2.9, 0.6),
    new CylinderGeometry(0.04, 0.09, 1.5, 5).rotateZ(0.9).translate(-0.6, 3.0, -0.2),
  ]);
  const leaves = mergeGeometries([
    crown(26, new Vector3(0, 4.1, 0), new Vector3(1.75, 1.35, 1.75), 1.75, 5),
    crown(9, new Vector3(1.0, 3.3, 0.3), new Vector3(0.9, 0.7, 0.9), 1.35, 6),
    crown(9, new Vector3(-0.7, 3.4, 0.6), new Vector3(0.9, 0.7, 0.9), 1.35, 7),
  ]);
  return mergeGeometries([wood, leaves], true);
}

function firTree() {
  const rand = mulberry32(17);
  const d = new Object3D();
  const parts: BufferGeometry[] = [];
  const TIERS = 17;
  for (let tier = 0; tier < TIERS; tier++) {
    const t = tier / (TIERS - 1);
    const y = 0.75 + t ** 0.9 * 5.6;
    const reach = ((1 - t) ** 0.8 * 1.75 + 0.35) * (0.85 + rand() * 0.3);
    const cards = Math.round(8 - t * 3.5);
    for (let i = 0; i < cards; i++) {
      const a = (i / cards) * Math.PI * 2 + tier * 0.7 + rand() * 0.3;
      const card = new PlaneGeometry(reach * 0.95, reach * 1.15, 2, 2).translate(
        0,
        reach * 0.55,
        0,
      );
      // Lie the branch down, droop the tip, then turn it round the trunk.
      const pos = card.attributes.position;
      for (let k = 0; k < pos.count; k++) {
        const out = pos.getY(k);
        pos.setXYZ(
          k,
          pos.getX(k),
          -out * (0.2 + (1 - t) * 0.22) + Math.abs(pos.getX(k)) * -0.2,
          out,
        );
      }
      d.position.set(0, y + rand() * 0.15, 0);
      d.rotation.set(0, a, 0);
      d.updateMatrix();
      parts.push(card.applyMatrix4(d.matrix));
    }
  }
  for (let i = 0; i < 3; i++) {
    parts.push(new PlaneGeometry(0.8, 1.3).rotateY((i / 3) * Math.PI).translate(0, 6.6, 0));
  }
  const leaves = roundNormals(mergeGeometries(parts), new Vector3(0, 2.2, 0), 0.3);
  return mergeGeometries([trunk(6.3, 0.17, 8), leaves], true);
}

function rockShape(seed: number) {
  let geo: BufferGeometry = new IcosahedronGeometry(0.8, 3);
  geo.deleteAttribute("uv");
  geo.deleteAttribute("normal");
  geo = mergeVertices(geo);
  const rand = mulberry32(seed);
  const cuts = Array.from({ length: 9 }, () => ({
    n: new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(),
    d: 0.5 + rand() * 0.22,
  }));
  const pos = geo.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // Slicing a ball with planes gives broken, angular stone.
    for (const c of cuts) {
      const over = v.dot(c.n) - c.d;
      if (over > 0) v.addScaledVector(c.n, -over * 0.92);
    }
    v.addScaledVector(v.clone().normalize(), Math.sin(v.x * 9 + v.y * 7) * 0.02);
    pos.setXYZ(i, v.x, v.y * 0.8, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

type Prop = { x: number; y: number; z: number; s: number; yaw: number };

function scatter(island: Island, places: Place[]) {
  const rand = mulberry32(0x51ed + island.seed);
  const share = (island.radius / 198) ** 2;
  const firs: Prop[] = [];
  const broad: Prop[] = [];
  const bushes: Prop[] = [];
  const rocks: Prop[] = [];
  for (let n = 0; n < 9000 * share; n++) {
    const x = island.x + (rand() * 2 - 1) * island.radius;
    const z = island.z + (rand() * 2 - 1) * island.radius;
    const y = heightAt(x, z);
    const pick = rand();
    const s = rand();
    const yaw = rand() * Math.PI * 2;
    if (y < WATER + 0.5 || roadDistance(x, z) < 7) continue;
    if (places.some((p) => Math.hypot(p.x - x, p.z - z) < 24)) continue;
    const band = bandHeight(island, y);
    const slope =
      Math.abs(heightAt(x + 2, z) - heightAt(x - 2, z)) +
      Math.abs(heightAt(x, z + 2) - heightAt(x, z - 2));
    // Woods grow in groves, with open ground between.
    const grove =
      Math.sin(x * 0.045 + island.seed) +
      Math.sin(z * 0.052 - island.seed) +
      Math.sin((x + z) * 0.03);
    if (band > 9 && pick < 0.16 && slope < 5 && rocks.length < 170 * share) {
      rocks.push({ x, y, z, s: 0.5 + s * s * 2.4, yaw });
    } else if (slope > 3.4 || band < 2.8) {
      continue;
    } else if (band < 8.5 && grove > -0.2 && pick < 0.5 && broad.length < 300 * share) {
      broad.push({ x, y, z, s: 1.0 + s * 0.8, yaw });
    } else if (band > 6 && band < 16 && grove > 0 && pick < 0.75 && firs.length < 380 * share) {
      firs.push({ x, y, z, s: 0.95 + s * 0.95, yaw });
    } else if (band < 13 && pick > 0.7 && bushes.length < 330 * share) {
      bushes.push({ x, y, z, s: 0.55 + s * 0.75, yaw });
    }
  }
  return { firs, broad, bushes, rocks };
}

/**
 * Trees are drawn in squares this wide, so those behind the camera or out of the shadows' reach
 * cost nothing.
 */
const PATCH = 80;

function patches(geo: BufferGeometry, mat: Material | Material[], items: Prop[], tints: string[]) {
  const squares = new Map<string, Prop[]>();
  for (const p of items) {
    const key = `${Math.floor(p.x / PATCH)},${Math.floor(p.z / PATCH)}`;
    const list = squares.get(key);
    if (list) list.push(p);
    else squares.set(key, [p]);
  }
  return [...squares.values()].map((list) => instances(geo, mat, list, tints));
}

function instances(
  geo: BufferGeometry,
  mat: Material | Material[],
  items: Prop[],
  tints: string[],
) {
  const mesh = new InstancedMesh(geo, mat, Math.max(1, items.length));
  mesh.count = items.length;
  const d = new Object3D();
  const color = new Color();
  const rand = mulberry32(items.length + 7);
  items.forEach((p, i) => {
    d.position.set(p.x, p.y - 0.08, p.z);
    d.rotation.set((rand() - 0.5) * 0.1, p.yaw, (rand() - 0.5) * 0.1);
    d.scale.set(p.s, p.s * (0.88 + rand() * 0.28), p.s);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
    mesh.setColorAt(i, color.set(tints[Math.floor(rand() * tints.length)]));
  });
  mesh.computeBoundingSphere();
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Fills the islands with trees, bushes, rocks and road posts. Returns what is solid. */
export function plant(scene: Scene, places: Place[], rockMap: Texture) {
  const obstacles: Obstacle[] = [];
  const bark = new MeshStandardMaterial({ map: barkTexture(), roughness: 0.95 });
  const leafMap = leafTexture();
  const leaf = foliage(leafMap, 0.012);
  const bushLeaf = foliage(leafMap, 0.03);
  const needle = foliage(needleTexture(), 0.008);
  const stone = new MeshStandardMaterial({ roughness: 0.92, envMapIntensity: 0.6 });
  stone.onBeforeCompile = (shader) => {
    shader.uniforms.layers = { value: rockMap };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vO;\nvarying vec3 vON;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvO = position;\nvON = normal;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform mediump sampler2DArray layers;\nvarying vec3 vO;\nvarying vec3 vON;",
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        vec3 w = pow(abs(normalize(vON)), vec3(4.0));
        w /= w.x + w.y + w.z;
        vec3 r = texture(layers, vec3(vO.zy * 0.6, 1.0)).rgb * w.x
          + texture(layers, vec3(vO.xz * 0.6, 1.0)).rgb * w.y
          + texture(layers, vec3(vO.xy * 0.6, 1.0)).rgb * w.z;
        diffuseColor.rgb *= r * 1.25;`,
      );
  };
  const broadGeo = broadleafTree();
  const firGeo = firTree();
  const bushGeo = crown(16, new Vector3(0, 0.55, 0), new Vector3(0.95, 0.6, 0.95), 1.15, 19);
  const stones = [rockShape(3), rockShape(8)];
  for (const island of ISLANDS) {
    const { firs, broad, bushes, rocks } = scatter(island, places);
    const half = Math.floor(rocks.length / 2);
    const LEAF = ["#ffffff", "#d9e6b4", "#f3e3a8", "#c4d8a4", "#ffd890"];
    scene.add(
      ...patches(broadGeo, [bark, leaf], broad, LEAF),
      ...patches(firGeo, [bark, needle], firs, ["#ffffff", "#d5e4d2", "#eef0cf", "#c2d6c4"]),
      ...patches(bushGeo, bushLeaf, bushes, LEAF),
      ...patches(stones[0], stone, rocks.slice(0, half), ["#ffffff", "#e6dccb", "#cfcac2"]),
      ...patches(stones[1], stone, rocks.slice(half), ["#ffffff", "#e6dccb", "#cfcac2"]),
    );
    for (const t of [...firs, ...broad]) obstacles.push({ x: t.x, z: t.z, r: 0.24 * t.s });
    for (const r of rocks) if (r.s > 0.7) obstacles.push({ x: r.x, z: r.z, r: 0.62 * r.s });
  }
  scene.add(buildPosts());
  return obstacles;
}

export const GRASS_MAX = 30000;

/** Grass that exists only around the camera; the shader wraps each tuft to stay in range. */
export function createGrass(land: Texture) {
  const rand = mulberry32(77);
  const position: number[] = [];
  const normal: number[] = [];
  const tip: number[] = [];
  const index: number[] = [];
  for (let b = 0; b < 6; b++) {
    const a = rand() * Math.PI * 2;
    const r = rand() * 0.24;
    const w = 0.02 + rand() * 0.016;
    const h = 0.26 + rand() * 0.26;
    const lean = 0.06 + rand() * 0.18;
    const cx = Math.cos(a + 1.3) * r;
    const cz = Math.sin(a + 1.3) * r;
    const base = position.length / 3;
    for (const [side, t] of [
      [-1, 0],
      [1, 0],
      [-0.75, 0.5],
      [0.75, 0.5],
      [0, 1],
    ]) {
      position.push(
        cx + Math.cos(a) * side * w + Math.sin(a) * lean * t * t,
        h * t,
        cz - Math.sin(a) * side * w + Math.cos(a) * lean * t * t,
      );
      normal.push(Math.sin(a) * 0.3, 0.95, Math.cos(a) * 0.3);
      tip.push(t);
    }
    index.push(
      base,
      base + 1,
      base + 2,
      base + 1,
      base + 3,
      base + 2,
      base + 2,
      base + 3,
      base + 4,
    );
  }
  const geo = new InstancedBufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(position, 3));
  geo.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  geo.setAttribute("tip", new Float32BufferAttribute(tip, 1));
  geo.setIndex(index);
  const spot = new Float32Array(GRASS_MAX * 4);
  for (let i = 0; i < spot.length; i += 4) {
    spot[i] = rand();
    spot[i + 1] = rand();
    spot[i + 2] = rand();
    spot[i + 3] = rand();
  }
  geo.setAttribute("spot", new InstancedBufferAttribute(spot, 4));
  geo.instanceCount = 0;
  const centre = { value: new Vector3() };
  /** Side of the square of grass that follows the camera, in metres. */
  const span = { value: 64 };
  const material = new MeshStandardMaterial({
    side: DoubleSide,
    roughness: 0.85,
    envMapIntensity: 0.6,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime: windTime, land: { value: land }, centre, span });
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        attribute vec4 spot;
        attribute float tip;
        uniform float uTime;
        uniform sampler2D land;
        uniform vec3 centre;
        uniform float span;
        varying vec3 vTint;`,
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `
        vec2 at = centre.xz + mod(spot.xy * span - centre.xz, span) - span * 0.5;
        vec4 info = texture2D(land, at / ${MAP_SPAN.toFixed(1)} + 0.5);
        float edge = distance(at, centre.xz) / (span * 0.5);
        float size = step(spot.z, info.g) * (1.0 - smoothstep(0.6, 1.0, edge)) * (0.7 + spot.w * 0.8);
        float turn = spot.w * 40.0;
        mat2 spin = mat2(cos(turn), -sin(turn), sin(turn), cos(turn));
        vec3 blade = vec3(spin * position.xz, position.y).xzy * size;
        float gust = sin(uTime * 1.6 + at.x * 0.18 + at.y * 0.13) * 0.5 + sin(uTime * 3.9 + spot.z * 30.0) * 0.18;
        blade.xz += vec2(gust, gust * 0.5) * tip * tip * 0.16 * size;
        vec3 transformed = vec3(at.x, info.r - 0.04, at.y) + blade;
        vec3 green = mix(vec3(0.036, 0.066, 0.012), vec3(0.24, 0.3, 0.07), tip);
        vTint = mix(green, green * vec3(1.9, 1.35, 0.7), smoothstep(0.35, 1.0, fract(spot.w * 7.3)));
        // The odd flower.
        if (spot.z > 0.965 && tip > 0.9) vTint = fract(spot.w * 91.0) > 0.5 ? vec3(0.9, 0.75, 0.15) : vec3(0.85, 0.82, 0.9);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTint;")
      .replace("#include <map_fragment>", "diffuseColor.rgb = vTint;")
      .replace(
        "#include <normal_fragment_begin>",
        "vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;\nfloat faceDirection = 1.0;",
      );
  };
  const mesh = new Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return {
    mesh,
    setCount(count: number, reach: number) {
      span.value = reach;
      geo.instanceCount = Math.min(GRASS_MAX, count);
      mesh.visible = count > 0;
    },
    /** Centre the patch ahead of the camera, where it can be seen. */
    follow(position: Vector3, forward: Vector3) {
      centre.value.set(
        position.x + forward.x * span.value * 0.4,
        0,
        position.z + forward.z * span.value * 0.4,
      );
    },
  };
}
