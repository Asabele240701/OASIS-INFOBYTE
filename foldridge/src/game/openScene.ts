/** Draws the moving parts of the open-island game: vehicles, the player, dust and job markers. */
import {
  CylinderGeometry,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  ShaderMaterial,
  SpotLight,
  TorusGeometry,
  BoxGeometry,
  type Scene,
} from "three";
import { createDust } from "./dust";
import type { ModelId } from "./catalog";
import { buildCharacter, type Character } from "./character";
import { CHARACTERS, type CharacterId } from "./characters";
import { currentTarget, type Body, type OpenWorld } from "./openWorld";
import { applyPose } from "./pose";
import type { House } from "./places";
import { ROAD_HALF_WIDTH, WATER, roadDistance } from "./terrain";
import { buildVehicle, finish, type VehicleModel } from "./vehicles";
import { buildVillages, windowMat } from "./village";

const MAX_PATROLS = 3;
/** Vehicles further away than this are too small to be worth drawing. */
const VEHICLE_RANGE = 320;

type Drawn = { id: ModelId | "patrol"; model: VehicleModel; roll: number; steer: number };

export function createOpenScene(
  scene: Scene,
  houses: House[],
  o: OpenWorld,
  character: CharacterId,
) {
  buildVillages(scene, houses, o.garages);

  const drawn = new Map<string, Drawn>();
  const vehicle = (key: string, id: ModelId | "patrol") => {
    const had = drawn.get(key);
    if (had?.id === id) return had;
    if (had) scene.remove(had.model.root);
    const made: Drawn = { id, model: buildVehicle(id), roll: 0, steer: 0 };
    scene.add(made.model.root);
    drawn.set(key, made);
    return made;
  };

  const place = (obj: Object3D, b: Body, a: number) => {
    const x = b.px + (b.x - b.px) * a;
    const z = b.pz + (b.z - b.pz) * a;
    obj.position.set(x, b.py + (b.y - b.py) * a, z);
    applyPose(obj, b.pyaw + (b.yaw - b.pyaw) * a, b.pitch, b.roll);
  };
  const moveWheels = (d: Drawn, b: Body, dt: number) => {
    d.roll += (b.speed * dt) / d.model.wheelRadius;
    const turn = dt > 0 ? (b.yaw - b.pyaw) * 60 : 0;
    const want = Math.max(-0.5, Math.min(0.5, turn * 0.32));
    d.steer += (want - d.steer) * Math.min(1, dt * 10);
    d.model.wheels.forEach((w, i) => w.rotation.set(d.roll, i < 2 ? d.steer : 0, 0));
  };

  const beaconGeo = new BoxGeometry(0.5, 0.13, 0.2);
  const red = new MeshBasicMaterial({ color: "#ff2010" });
  const blue = new MeshBasicMaterial({ color: "#1040ff" });
  const patrols = Array.from({ length: MAX_PATROLS }, (_, i) => {
    const d = vehicle(`patrol${i}`, "patrol");
    [red, blue].forEach((m, k) => {
      const lamp = new Mesh(beaconGeo, m);
      lamp.position.set(k ? 0.29 : -0.29, 1.95, -0.2);
      d.model.root.add(lamp);
    });
    d.model.root.visible = false;
    return d;
  });

  let who = "";
  let walker: Character | null = null;
  let retired: Character | null = null;
  /** `fine` gives a denser model, for the close-up while choosing. */
  const setCharacter = (id: CharacterId, fine = false) => {
    if (`${id}${fine}` === who) return;
    who = `${id}${fine}`;
    // Keep the last one until the next change: its shaders are shared with the new one, and
    // freeing it straight away would mean compiling them again.
    retired?.dispose();
    retired = walker;
    if (walker) scene.remove(walker.root);
    walker = buildCharacter(CHARACTERS[id], fine);
    scene.add(walker.root);
  };
  setCharacter(character);
  const dust = createDust();
  scene.add(dust.points);

  // Headlights for whatever is being driven. Only switched on at night.
  const beamLight = new SpotLight("#ffe9c4", 0, 85, 0.52, 0.7, 1.2);
  beamLight.visible = false;
  scene.add(beamLight, beamLight.target);

  const glow = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: { time: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vNear;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNear = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vNear;
      uniform float time;
      void main() {
        float fade = pow(1.0 - vUv.y, 3.0) * smoothstep(1.5, 9.0, vNear);
        float band = 0.75 + 0.25 * sin(vUv.y * 90.0 - time * 5.0);
        gl_FragColor = vec4(vec3(1.0, 0.52, 0.08) * (1.3 + fade * 1.6), fade * band * 0.13);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const beam = new Mesh(new CylinderGeometry(1, 1, 60, 40, 1, true).translate(0, 29.5, 0), glow);
  beam.renderOrder = 2;
  const ring = new Mesh(
    new TorusGeometry(1, 0.035, 12, 64),
    new MeshBasicMaterial({ color: "#ffa62b", fog: false }),
  );
  (ring.material as MeshBasicMaterial).color.multiplyScalar(2.2);
  scene.add(beam, ring);

  /** Dust behind wheels off the road, smoke when sliding on it, spray behind boats. */
  let puffTimer = 0;
  const kickUp = (b: Body, dt: number, kind: "car" | "boat", sliding: boolean) => {
    const speed = Math.abs(b.speed);
    if (speed < 5) return;
    puffTimer += dt * Math.min(70, speed * 3);
    const sin = Math.sin(b.yaw);
    const cos = Math.cos(b.yaw);
    for (; puffTimer > 1; puffTimer--) {
      const side = Math.random() < 0.5 ? -1 : 1;
      if (kind === "boat") {
        const x = b.x + sin * 2.6 + cos * side * (0.3 + Math.random());
        const z = b.z + cos * 2.6 - sin * side * (0.3 + Math.random());
        dust.puff(x, WATER + 0.15, z, "#eaf4f6", 0.9, 0.5, 1.8);
        continue;
      }
      const onRoad = roadDistance(b.x, b.z) < ROAD_HALF_WIDTH;
      if (onRoad && !sliding) continue;
      const x = b.x + sin * 1.5 + cos * side * 0.8;
      const z = b.z + cos * 1.5 - sin * side * 0.8;
      if (onRoad) dust.puff(x, b.y + 0.2, z, "#c9cbd0", 1.2, 0.34, 0.8);
      else dust.puff(x, b.y + 0.2, z, "#a58c66", 1.3, 0.3, 1.1);
    }
  };

  let stride = 0;
  let warmed = false;
  return {
    setCharacter,
    /** `a` blends between the last two sim steps; `dt` is the drawing step, 0 while paused. */
    update(
      a: number,
      dt: number,
      time: number,
      playing: boolean,
      view: {
        x: number;
        z: number;
        height: number;
        dark: number;
        sliding: boolean; /** Overrides which way the player faces, in the character close-up. */
        facing: number | null;
      },
    ) {
      const near = (b: Body) => Math.hypot(b.x - view.x, b.z - view.z) < VEHICLE_RANGE;
      const used = new Set<string>();
      o.jeeps.forEach((b, i) => {
        const key = `car${i}`;
        used.add(key);
        const d = vehicle(key, b.model);
        d.model.root.visible = near(b);
        if (!d.model.root.visible) return;
        place(d.model.root, b, a);
        moveWheels(d, b, dt);
        if (o.ride === "jeep" && o.driving === i) kickUp(b, dt, "car", view.sliding);
      });
      o.boats.forEach((b, i) => {
        const key = `boat${i}`;
        used.add(key);
        const d = vehicle(key, b.model);
        d.model.root.visible = near(b);
        place(d.model.root, b, a);
        d.model.root.position.y += Math.sin(time * 1.3 + i * 2) * 0.06;
        d.model.root.rotation.z += Math.sin(time * 1.1 + i) * 0.02;
        if (o.ride === "boat" && o.driving === i) kickUp(b, dt, "boat", false);
      });
      patrols.forEach((d, i) => {
        const b = o.patrols[i];
        d.model.root.visible = Boolean(b);
        if (!b) return;
        place(d.model.root, b, a);
        moveWheels(d, b, dt);
        kickUp(b, dt * 0.5, "car", false);
      });
      for (const [key, d] of drawn) {
        if (!used.has(key) && !key.startsWith("patrol")) d.model.root.visible = false;
      }
      const flash = Math.floor(time * 7) % 2;
      red.color.set("#ff2010").multiplyScalar(flash ? 5 : 0.25);
      blue.color.set("#1040ff").multiplyScalar(flash ? 0.25 : 6);

      if (walker) walker.root.visible = o.ride === "foot";
      if (walker && o.ride === "foot") {
        place(walker.root, o.walker, a);
        stride += o.walker.speed * dt * (o.walker.speed > 5 ? 1.35 : 1.75);
        walker.pose(stride, Math.min(1, o.walker.speed / 8), time);
        if (view.facing !== null) walker.root.rotation.set(0, view.facing, 0);
      }

      const lit = view.dark > 0.3 && (o.ride === "jeep" || o.ride === "boat");
      // On for the first frame as well, so its shaders are ready before the first sunset.
      beamLight.visible = view.dark > 0.3 || !warmed;
      warmed = true;
      beamLight.intensity = lit ? 480 * Math.min(1, view.dark * 1.6 - 0.4) : 0;
      if (lit) {
        const b = o.ride === "jeep" ? o.jeeps[o.driving] : o.boats[o.driving];
        const fx = -Math.sin(b.yaw);
        const fz = -Math.cos(b.yaw);
        beamLight.position.set(b.x + fx * 1.9, b.y + 1, b.z + fz * 1.9);
        beamLight.target.position.set(b.x + fx * 20, b.y - 0.6 + b.pitch * 18, b.z + fz * 20);
      }
      windowMat.emissiveIntensity = view.dark * 1.7;
      finish.headlamp.emissiveIntensity = 1.4 + view.dark * 5.6;
      finish.taillamp.emissiveIntensity = 1.2 + view.dark * 2.8;

      dust.update(dt, view.height, view.dark);

      const t = currentTarget(o);
      beam.visible = playing && !t.air;
      ring.visible = playing && t.air;
      if (t.air) {
        ring.position.set(t.x, t.y, t.z);
        ring.scale.setScalar(t.r * 0.8);
        ring.rotation.y = time * 0.5;
      } else {
        beam.position.set(t.x, t.y, t.z);
        beam.scale.set(1.1, 0.5, 1.1);
        glow.uniforms.time.value = time;
      }
    },
  };
}
