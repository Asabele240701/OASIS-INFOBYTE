import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type BufferGeometry,
  type Group,
  type Material,
} from "three";
import { WATER_SIZE, createLandMap, createSky, createWater } from "./atmosphere";
import { buildGround, buildRoads, createGrass, groundMaterial, plant, windTime } from "./landscape";
import type { Obstacle } from "./openWorld";
import type { Place } from "./places";
import { createPost } from "./post";
import { PRESETS, type Quality } from "./quality";
import { ISLANDS } from "./terrain";
import { groundTextures, rippleTexture } from "./textures";
import { floatplane } from "./vehicles";

export type World = {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  terrain: Mesh[];
  /** Trees and rocks to bump into. */
  obstacles: Obstacle[];
  solidMat: Material;
  wireMat: Material;
  craft: Group;
  prop: Group;
  /** Body and trim paint of the plane. */
  livery: ReturnType<typeof floatplane>["livery"];
  sun: DirectionalLight;
  fill: HemisphereLight;
  sky: ReturnType<typeof createSky>;
  water: ReturnType<typeof createWater>;
  grass: ReturnType<typeof createGrass>;
  post: ReturnType<typeof createPost>;
  groundDetail: { value: number };
  /** 0 by day, 1 by night. */
  dark: number;
  quality: Quality;
  dispose: () => void;
};

export function createWorld(
  host: HTMLElement,
  places: Place[],
  /** Buildings; grass keeps off them. */
  buildings: { x: number; z: number }[],
  quality: Quality = "medium",
): World {
  const renderer = new WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
    failIfMajorPerformanceCaveat: false,
  });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.domElement.className = "h-full w-full touch-none";
  renderer.domElement.setAttribute("role", "img");
  renderer.domElement.setAttribute("aria-label", "Foldridge islands");
  host.appendChild(renderer.domElement);

  const scene = new Scene();
  const camera = new PerspectiveCamera(62, 1, 0.2, 1400);

  const ripple = rippleTexture();
  const sky = createSky(renderer, scene, ripple);

  const sun = new DirectionalLight("#ffd9a6", 4);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 420;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.05;
  const fill = new HemisphereLight("#bcd6f2", "#6a5c40", 0.35);
  scene.add(sun, sun.target, fill);

  const layers = groundTextures();
  const { material: solidMat, detail: groundDetail } = groundMaterial(layers);
  const wireMat = new MeshBasicMaterial({ color: "#5f7f8a", wireframe: true });
  const terrain = ISLANDS.map((island) => {
    const mesh = new Mesh(buildGround(island), solidMat);
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  });
  scene.add(buildRoads());
  const obstacles = plant(scene, places, layers);

  const land = createLandMap(buildings);
  const water = createWater(ripple, land, 40);
  scene.add(water.mesh);
  const grass = createGrass(land);
  scene.add(grass.mesh);

  const { craft, prop, livery } = floatplane();
  scene.add(craft);

  const post = createPost(renderer);
  const world: World = {
    renderer,
    scene,
    camera,
    terrain,
    obstacles,
    solidMat,
    wireMat,
    craft,
    prop,
    livery,
    sun,
    fill,
    sky,
    water,
    grass,
    post,
    groundDetail,
    dark: 0,
    quality,
    dispose: () => {
      const geos = new Set<BufferGeometry>();
      const mats = new Set<Material>([solidMat, wireMat]);
      scene.traverse((obj) => {
        const mesh = obj as Mesh;
        if (mesh.geometry) geos.add(mesh.geometry);
        const m = mesh.material as Material | Material[] | undefined;
        if (m) (Array.isArray(m) ? m : [m]).forEach((x) => mats.add(x));
      });
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => {
        (m as { map?: { dispose(): void } | null }).map?.dispose();
        m.dispose();
      });
      [ripple, layers, land].forEach((t) => t.dispose());
      sun.shadow.map?.dispose();
      sky.dispose();
      post.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
  setQuality(world, quality);
  applyMood(world, 0);
  return world;
}

/** Applies a preset. See PRESETS for what each one draws. */
export function setQuality(world: World, quality: Quality) {
  const preset = PRESETS[quality];
  world.quality = quality;

  for (const mesh of world.terrain) mesh.castShadow = preset.sceneryShadows;
  const view = world.sun.shadow.camera;
  view.left = view.bottom = -preset.shadowRange;
  view.right = view.top = preset.shadowRange;
  view.updateProjectionMatrix();

  const plane = world.water.mesh.geometry as PlaneGeometry;
  if (plane.parameters.widthSegments !== preset.waterSegments) {
    plane.dispose();
    const n = preset.waterSegments;
    world.water.mesh.geometry = new PlaneGeometry(WATER_SIZE, WATER_SIZE, n, n);
  }
  world.grass.setCount(preset.grass, preset.grassSpan);
  world.groundDetail.value = preset.effects ? 1 : 0;
  if (preset.effects) world.post.configure(preset.effects);
  else world.post.release();
  setShadowMapSize(world, preset.shadowMapSize);
  applyMood(world, world.dark);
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

const _forward = new Vector3();
const _centre = new Vector3();

/** Per-frame: keeps sky, sun, shadows, water and grass centred on the action. */
export function updateWorld(world: World, focus: Vector3, time: number) {
  const cam = world.camera.position;
  const dir = world.sky.uniforms.sunDir.value;
  world.camera.getWorldDirection(_forward);

  // Shadows reach further ahead than behind. Snapping to whole texels stops edges shimmering.
  const reach = world.sun.shadow.camera.right;
  _centre.copy(focus);
  _centre.x += _forward.x * reach * 0.45;
  _centre.z += _forward.z * reach * 0.45;
  const texel = (reach * 2) / world.sun.shadow.mapSize.x;
  const fx = Math.round(_centre.x / texel) * texel;
  const fz = Math.round(_centre.z / texel) * texel;
  world.sun.position.set(fx + dir.x * 180, focus.y + dir.y * 180, fz + dir.z * 180);
  world.sun.target.position.set(fx, focus.y, fz);
  world.sun.target.updateMatrixWorld();

  world.sky.dome.position.copy(cam);
  world.sky.uniforms.time.value = time;
  windTime.value = time;
  world.grass.follow(cam, _forward);

  // Water follows the camera in whole grid steps; waves are in world space so they don't slide.
  const cell = WATER_SIZE / PRESETS[world.quality].waterSegments;
  world.water.mesh.position.x = Math.round(cam.x / cell) * cell;
  world.water.mesh.position.z = Math.round(cam.z / cell) * cell;
  world.water.time.value = time;
}

/** Draws the frame. `speed` from 0 to 1 adds motion blur towards the edges. */
export function renderWorld(world: World, speed: number) {
  if (PRESETS[world.quality].effects) {
    const dir = world.sky.uniforms.sunDir.value;
    world.post.render(world.scene, world.camera, dir, world.dark, speed);
  } else {
    world.renderer.setRenderTarget(null);
    world.renderer.render(world.scene, world.camera);
  }
}

const mixColor = (out: Color, day: string, dusk: string, night: string, dark: number) =>
  dark < 0.5
    ? out.set(day).lerp(_tint.set(dusk), dark * 2)
    : out.set(dusk).lerp(_tint.set(night), dark * 2 - 1);
const _tint = new Color();

/** `dark` runs from 0 (day) through sunset at 0.5 to 1 (night). */
export function applyMood(world: World, dark: number) {
  world.dark = dark;
  const mix = (day: number, night: number) => day + (night - day) * dark;
  world.sky.setMood(dark, Boolean(PRESETS[world.quality].effects));
  // Sunlight fades out completely before moonlight fades in, so shadows never jump.
  const up = Math.abs(dark * 2 - 1);
  world.sun.color.set(dark < 0.5 ? "#ff7a35" : "#9db6ec");
  if (dark < 0.5) world.sun.color.lerp(_tint.set("#ffd6a0"), up);
  world.sun.intensity = (dark < 0.5 ? 4.2 : 0.9) * Math.min(1, up * 1.6);
  mixColor(world.fill.color, "#bcd6f2", "#b58aa0", "#2c3f66", dark);
  mixColor(world.fill.groundColor, "#6a5c40", "#5a4034", "#12161c", dark);
  world.fill.intensity = mix(0.3, 1.1);
  world.scene.environmentIntensity = mix(0.75, 1.5);
  mixColor(world.water.deep.value, "#06303f", "#0f2238", "#020a14", dark);
  mixColor(world.water.shallow.value, "#1f9a98", "#4a6a78", "#0a2c38", dark);
  world.renderer.toneMappingExposure = mix(0.95, 1.15);
}
