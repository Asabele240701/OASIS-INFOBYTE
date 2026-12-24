/** Sky, sun, haze, reflections and water. */
import {
  BackSide,
  Color,
  DataTexture,
  DataUtils,
  FogExp2,
  HalfFloatType,
  LinearFilter,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  PMREMGenerator,
  RGBAFormat,
  Scene,
  ShaderChunk,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Texture,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import { ISLANDS, WATER, bandHeight, heightAt, roadDistance } from "./terrain";

/** Direction to the sun and moon. The sun is low, for long shadows and warm light. */
export const SUN_DIR = new Vector3(0.74, 0.5, 0.36).normalize();
export const MOON_DIR = new Vector3(-0.72, 0.52, -0.34).normalize();

const glsl = (v: Vector3) => `vec3(${v.x.toFixed(4)}, ${v.y.toFixed(4)}, ${v.z.toFixed(4)})`;

/** Haze warms towards the sun. The sky uses the same formula, so distant land melts into it. */
const HAZE = /* glsl */ `
vec3 hazeColor(vec3 base, vec3 dir) {
  float s = max(dot(dir, ${glsl(SUN_DIR)}), 0.0);
  return base * mix(vec3(1.0), vec3(1.42, 1.08, 0.72), pow(s, 5.0) * 0.8);
}
`;

let patched = false;
function patchFog() {
  if (patched) return;
  patched = true;
  ShaderChunk.fog_pars_vertex =
    "#ifdef USE_FOG\nvarying float vFogDepth;\nvarying vec3 vFogDir;\n#endif";
  ShaderChunk.fog_vertex =
    "#ifdef USE_FOG\nvFogDepth = -mvPosition.z;\nvFogDir = mvPosition.xyz * mat3(viewMatrix);\n#endif";
  ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
uniform vec3 fogColor;
varying float vFogDepth;
varying vec3 vFogDir;
uniform float fogDensity;
${HAZE}
#endif`;
  ShaderChunk.fog_fragment = `#ifdef USE_FOG
float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(fogColor, normalize(vFogDir)), fogFactor);
#endif`;
}

type Mood = {
  top: string;
  horizon: string;
  ground: string;
  cloudLit: string;
  cloudShade: string;
  density: number;
};
const DAY: Mood = {
  top: "#2468b4",
  horizon: "#c4d3d6",
  ground: "#4c4a36",
  cloudLit: "#fff4e2",
  cloudShade: "#93a3b6",
  density: 0.0026,
};
const DUSK: Mood = {
  top: "#2a3a74",
  horizon: "#e58a58",
  ground: "#2c2622",
  cloudLit: "#ff9d6b",
  cloudShade: "#5a4a6e",
  density: 0.003,
};
const NIGHT: Mood = {
  top: "#050a18",
  horizon: "#1b2740",
  ground: "#0b0f14",
  cloudLit: "#3a4766",
  cloudShade: "#101828",
  density: 0.0034,
};

export function createSky(renderer: WebGLRenderer, scene: Scene, ripple: Texture) {
  patchFog();
  const uniforms = {
    top: { value: new Color() },
    horizon: { value: new Color() },
    ground: { value: new Color() },
    cloudLit: { value: new Color() },
    cloudShade: { value: new Color() },
    sunDir: { value: SUN_DIR.clone() },
    sunColor: { value: new Color() },
    noiseMap: { value: ripple },
    time: { value: 0 },
    gain: { value: 1 },
    disc: { value: 1 },
    night: { value: 0 },
    probe: { value: 0 },
  };
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 top, horizon, ground, cloudLit, cloudShade, sunDir, sunColor;
      uniform sampler2D noiseMap;
      uniform float time, gain, disc, night, probe;
      varying vec3 vDir;
      ${HAZE}
      float cloudAt(vec2 p) {
        float big = texture2D(noiseMap, p * 0.055 + time * 0.0006).b;
        float mid = texture2D(noiseMap, p * 0.17 - time * 0.0009).a;
        float small = texture2D(noiseMap, p * 0.56 + time * 0.0013).b;
        return big * 0.58 + mid * 0.27 + small * 0.15;
      }
      void main() {
        vec3 d = normalize(vDir);
        float up = max(d.y, 0.0);
        vec3 col = mix(hazeColor(horizon, d), top, pow(smoothstep(0.0, 0.75, up), 0.62));
        float s = max(dot(d, sunDir), 0.0);
        col += sunColor * (pow(s, 7.0) * 0.16 + pow(s, 60.0) * 0.4);
        // Stars.
        vec3 sp = d * 150.0;
        vec3 cell = floor(sp);
        float star = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        float dotShape = smoothstep(0.32, 0.05, length(fract(sp) - 0.5));
        col += night * step(0.993, star) * dotShape * smoothstep(0.02, 0.3, up) * fract(star * 911.0) * 2.6;
        if (d.y > 0.015) {
          vec2 p = d.xz / (d.y + 0.16) * 1.9;
          float c = cloudAt(p);
          float body = smoothstep(0.5, 0.68, c);
          // Compare with density a little towards the sun to light the near side of each cloud.
          float shade = smoothstep(-0.05, 0.09, c - cloudAt(p + sunDir.xz * 0.35));
          vec3 cloud = mix(cloudShade, cloudLit, shade * 0.75 + 0.2 + pow(s, 5.0) * 0.35);
          col = mix(col, cloud, body * smoothstep(0.015, 0.2, d.y) * 0.92);
          col += sunColor * smoothstep(0.42, 0.55, c) * (1.0 - body) * pow(s, 16.0) * 0.5;
        }
        col += sunColor * smoothstep(0.99955, 0.9998, s) * disc;
        col = mix(col, ground, probe * smoothstep(-0.12, -0.5, d.y));
        gl_FragColor = vec4(col * gain, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const dome = new Mesh(new SphereGeometry(650, 48, 24), material);
  dome.frustumCulled = false;
  dome.renderOrder = -1;
  scene.add(dome);
  const fog = new FogExp2(DAY.horizon, DAY.density);
  scene.fog = fog;

  const pmrem = new PMREMGenerator(renderer);
  let env: WebGLRenderTarget | null = null;
  let envAt = -1;
  let envHdr = false;
  const tint = new Color();
  /** Three moods, blended: day, the orange of sunset, night. */
  const blend = (out: Color, key: Exclude<keyof Mood, "density">, dark: number) => {
    if (dark < 0.5) out.set(DAY[key]).lerp(tint.set(DUSK[key]), dark * 2);
    else out.set(DUSK[key]).lerp(tint.set(NIGHT[key]), dark * 2 - 1);
  };

  return {
    dome,
    fog,
    uniforms,
    /**
     * `dark` runs from 0 (day) to 1 (night). `hdr` is true when the picture goes through the film
     * effects, which need brighter skies.
     */
    setMood(dark: number, hdr: boolean) {
      const u = uniforms;
      blend(u.top.value, "top", dark);
      blend(u.horizon.value, "horizon", dark);
      blend(u.ground.value, "ground", dark);
      blend(u.cloudLit.value, "cloudLit", dark);
      blend(u.cloudShade.value, "cloudShade", dark);
      // The sun sinks to the horizon by the halfway point, then the moon comes up.
      const night = dark > 0.5;
      const up = Math.abs(dark * 2 - 1);
      u.sunDir.value.copy(night ? MOON_DIR : SUN_DIR);
      u.sunDir.value.y *= 0.12 + up * 0.88;
      u.sunDir.value.normalize();
      if (night) u.sunColor.value.set("#8fa3d0").multiplyScalar(0.35 * up);
      else u.sunColor.value.set("#ff8a3c").lerp(tint.set("#ffd49a"), up);
      u.night.value = Math.max(0, dark * 2 - 1);
      const strength = night ? up : 1;

      // Photograph the sky for everything shiny to reflect, again whenever it has changed enough.
      if (
        Math.abs(dark - envAt) > 0.07 ||
        ((dark === 0 || dark === 1) && dark !== envAt) ||
        hdr !== envHdr
      ) {
        envAt = dark;
        envHdr = hdr;
        u.gain.value = 1.35 - dark * 0.25;
        u.disc.value = 0;
        u.probe.value = 1;
        const studio = new Scene();
        const parent = dome.parent;
        const was = dome.position.clone();
        dome.position.set(0, 0, 0);
        studio.add(dome);
        const next = pmrem.fromScene(studio, 0, 0.1, 1000);
        parent?.add(dome);
        dome.position.copy(was);
        env?.dispose();
        env = next;
        scene.environment = next.texture;
        u.probe.value = 0;
      }
      u.gain.value = hdr ? 1.5 - dark * 0.35 : 1;
      u.disc.value = strength * (hdr ? (night ? 6 : 28) : 1);
      fog.color.copy(u.horizon.value).multiplyScalar(u.gain.value);
      fog.density = DAY.density + (NIGHT.density - DAY.density) * dark;
    },
    dispose() {
      env?.dispose();
      pmrem.dispose();
    },
  };
}

const MAP_SIZE = 1024;
export const MAP_SPAN = 1200;

/** Height in red, grass cover in green, for the grass and water shaders. */
export function createLandMap(buildings: { x: number; z: number }[]) {
  const data = new Uint16Array(MAP_SIZE * MAP_SIZE * 4);
  const half = DataUtils.toHalfFloat;
  const one = half(1);
  for (let j = 0; j < MAP_SIZE; j++) {
    for (let i = 0; i < MAP_SIZE; i++) {
      const x = ((i + 0.5) / MAP_SIZE - 0.5) * MAP_SPAN;
      const z = ((j + 0.5) / MAP_SIZE - 0.5) * MAP_SPAN;
      const h = heightAt(x, z);
      const k = (j * MAP_SIZE + i) * 4;
      data[k + 3] = one;
      if (h === 0) continue;
      data[k] = half(h);
      const island = ISLANDS.find((s) => Math.hypot(x - s.x, z - s.z) < s.radius)!;
      const band = bandHeight(island, h);
      const slope = Math.hypot(heightAt(x + 1, z) - h, heightAt(x, z + 1) - h);
      const cover =
        Math.min(1, Math.max(0, (band - 2.6) / 1.4)) *
        Math.min(1, Math.max(0, (17 - band) / 5)) *
        Math.min(1, Math.max(0, (0.75 - slope) / 0.3)) *
        Math.min(1, Math.max(0, (roadDistance(x, z) - 4.8) / 2)) *
        (buildings.some((b) => Math.hypot(b.x - x, b.z - z) < 4.6) ? 0 : 1);
      data[k + 1] = half(cover);
    }
  }
  const t = new DataTexture(data, MAP_SIZE, MAP_SIZE, RGBAFormat, HalfFloatType);
  t.minFilter = t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

export const WATER_SIZE = 1700;

export function createWater(ripple: Texture, land: Texture, segments: number) {
  const time = { value: 0 };
  const material = new MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.09,
    metalness: 0,
    transparent: true,
    envMapIntensity: 1.15,
  });
  const deep = { value: new Color("#06303f") };
  const shallow = { value: new Color("#1f9a98") };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uTime: time,
      ripple: { value: ripple },
      land: { value: land },
      deep,
      shallow,
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying vec3 vW;")
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
        vec4 wp = modelMatrix * vec4(position, 1.0);
        transformed.z += sin(wp.x * 0.11 + uTime * 0.9) * 0.12 + sin(wp.z * 0.13 - uTime * 0.7) * 0.1;
        vW = wp.xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        uniform float uTime;
        uniform sampler2D ripple, land;
        uniform vec3 deep, shallow;
        varying vec3 vW;`,
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        vec2 lp = vW.xz / ${MAP_SPAN.toFixed(1)} + 0.5;
        vec2 inMap = step(vec2(0.0), lp) * step(lp, vec2(1.0));
        float depth = ${WATER.toFixed(2)} - texture2D(land, lp).r * inMap.x * inMap.y;
        float body = smoothstep(0.0, 1.05, depth);
        diffuseColor.rgb = mix(shallow, deep, body);
        float n1 = texture2D(ripple, vW.xz * 0.045 + uTime * 0.012).b;
        float n2 = texture2D(ripple, vW.xz * 0.13 - uTime * 0.02).a;
        // Foam: a soft edge on the sand, and bands that roll in.
        float roll = sin(depth * 13.0 + uTime * 1.1 + n1 * 7.0);
        float foam = smoothstep(0.3, 0.02, depth) * smoothstep(0.32, 0.6, n2 + 0.12);
        foam += smoothstep(0.8, 0.98, roll) * smoothstep(0.8, 0.2, depth) * smoothstep(0.4, 0.62, n2);
        // Whitecaps far out.
        foam += smoothstep(0.7, 0.78, n1 * 0.6 + n2 * 0.4) * body * 0.35;
        foam = clamp(foam, 0.0, 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.96, 0.97), foam);
        diffuseColor.a = max(smoothstep(-0.02, 0.75, depth) * 0.97 + 0.02, foam * 0.9);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.8, foam);",
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `
        vec2 r1 = texture2D(ripple, vW.xz * 0.021 + vec2(uTime * 0.009, uTime * 0.006)).rg;
        vec2 r2 = texture2D(ripple, vW.xz * 0.083 - vec2(uTime * 0.017, -uTime * 0.012)).rg;
        vec2 r3 = texture2D(ripple, vW.zx * 0.31 + uTime * 0.03).rg;
        vec2 slope = (r1 - 0.502) * 0.34 + (r2 - 0.502) * 0.3 + (r3 - 0.502) * 0.18;
        float calm = 1.0 / (1.0 + vFogDepth * 0.012);
        normal = normalize((viewMatrix * vec4(-slope.x * calm, 1.0, -slope.y * calm, 0.0)).xyz);`,
      );
  };
  const mesh = new Mesh(new PlaneGeometry(WATER_SIZE, WATER_SIZE, segments, segments), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = WATER;
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return { mesh, material, time, deep, shallow };
}
