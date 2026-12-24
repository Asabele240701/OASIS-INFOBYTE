/** Draws everything the open-island game adds: villages, vehicles, the player and job markers. */
import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  Scene,
  SphereGeometry,
  TorusGeometry,
  InstancedMesh,
  type BufferGeometry,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { paint, tintedMaterial } from "./geometry";
import { currentTarget, type Body, type OpenWorld } from "./openWorld";
import { applyPose } from "./pose";
import type { House } from "./places";

const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string) =>
  paint(new BoxGeometry(w, h, d).translate(x, y, z), hex);

function houseGeometry() {
  // The stone base runs deep so a house on a slope never shows a gap.
  const roof = new ConeGeometry(3.9, 2.1, 4).rotateY(Math.PI / 4).scale(1, 1, 0.86);
  return mergeGeometries([
    box(4.9, 3.4, 4.1, 0, -1.4, 0, "#5a544c"),
    box(4.6, 2.6, 3.8, 0, 1.5, 0, "#ffffff"),
    paint(roof.translate(0, 3.8, 0), "#7c3f30"),
    box(0.9, 1.7, 0.12, 0, 1.1, 1.93, "#3b2c22"),
    box(0.8, 0.8, 0.1, -1.4, 1.7, 1.92, "#23343c"),
    box(0.8, 0.8, 0.1, 1.4, 1.7, 1.92, "#23343c"),
    box(0.5, 1.5, 0.5, 1.2, 4, -0.7, "#5a544c"),
  ]);
}

/** Vehicles face +Z, matching applyPose. */
function jeepGeometry(body: string, trim: string) {
  const parts: BufferGeometry[] = [
    box(1.7, 0.55, 3.3, 0, 0.75, 0, body),
    box(1.6, 0.25, 1.05, 0, 1.12, 1.05, body),
    box(1.5, 0.5, 0.08, 0, 1.4, 0.5, "#23343c"),
    box(1.5, 0.08, 1.7, 0, 1.75, -0.45, trim),
    box(1.3, 0.35, 0.5, 0, 1.15, -0.1, "#2c2a28"),
    box(1.3, 0.35, 0.5, 0, 1.15, -1.0, "#2c2a28"),
    box(1.75, 0.18, 0.2, 0, 0.6, 1.72, trim),
  ];
  for (const x of [-0.72, 0.72]) {
    parts.push(box(0.07, 0.65, 0.07, x, 1.42, -1.25, trim));
    parts.push(box(0.26, 0.2, 0.06, x * 0.8, 0.85, 1.67, "#fff1c4"));
    for (const z of [-1.05, 1.1]) {
      const wheel = new CylinderGeometry(0.42, 0.42, 0.32, 9).rotateZ(Math.PI / 2);
      parts.push(paint(wheel.translate(x * 1.18, 0.42, z), "#1d1c1b"));
    }
  }
  return mergeGeometries(parts);
}

function boatGeometry() {
  const bow = new ConeGeometry(0.95, 1.7, 4).rotateY(Math.PI / 4).rotateX(Math.PI / 2);
  return mergeGeometries([
    box(1.9, 0.8, 3.8, 0, 0.15, -0.4, "#e8e2d4"),
    paint(bow.scale(1.42, 0.6, 1).translate(0, 0.15, 2.35), "#e8e2d4"),
    box(1.96, 0.16, 3.86, 0, 0.45, -0.4, "#c46a4a"),
    box(1.4, 0.06, 2.8, 0, 0.57, -0.5, "#7a5a3e"),
    box(1.2, 0.8, 0.8, 0, 0.95, 0.5, "#e8e2d4"),
    box(1.2, 0.45, 0.06, 0, 1.55, 0.85, "#23343c"),
    box(0.45, 0.9, 0.5, 0, 0.5, -2.45, "#2c3531"),
  ]);
}

function buildWalker(mat: MeshLambertMaterial) {
  const group = new Group();
  const torso = new Mesh(
    mergeGeometries([
      box(0.52, 0.62, 0.3, 0, 1.12, 0, "#3f6f73"),
      box(0.54, 0.14, 0.32, 0, 0.84, 0, "#3a2d25"),
      box(0.36, 0.42, 0.18, 0, 1.16, -0.23, "#c46a4a"),
      paint(new SphereGeometry(0.17, 8, 6).translate(0, 1.62, 0), "#a9744f"),
      box(0.36, 0.1, 0.36, 0, 1.75, 0, "#d8b45a"),
      box(0.28, 0.04, 0.2, 0, 1.71, 0.24, "#d8b45a"),
    ]),
    mat,
  );
  group.add(torso);
  const limb = (x: number, y: number, size: [number, number, number], hex: string) => {
    const mesh = new Mesh(box(...size, 0, -size[1] / 2, 0, hex), mat);
    mesh.position.set(x, y, 0);
    group.add(mesh);
    return mesh;
  };
  const legs = [-0.14, 0.14].map((x) => limb(x, 0.82, [0.2, 0.82, 0.22], "#33405a"));
  const arms = [-0.34, 0.34].map((x) => limb(x, 1.4, [0.14, 0.6, 0.16], "#3f6f73"));
  return { group, legs, arms };
}

export type OpenScene = ReturnType<typeof createOpenScene>;

const MAX_PATROLS = 3;

export function createOpenScene(scene: Scene, houses: House[], o: OpenWorld) {
  const mat = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const add = <T extends Object3D>(obj: T) => {
    obj.traverse((m) => {
      if ((m as Mesh).isMesh) m.castShadow = m.receiveShadow = true;
    });
    scene.add(obj);
    return obj;
  };

  const homes = new InstancedMesh(houseGeometry(), tintedMaterial(), houses.length);
  const dummy = new Object3D();
  const walls = ["#e9dfc8", "#d9c3a0", "#c9d3cf", "#e3cdbf"].map((hex) => new Color(hex));
  houses.forEach((h, i) => {
    dummy.position.set(h.x, h.y, h.z);
    dummy.rotation.set(0, h.yaw, 0);
    dummy.scale.setScalar(h.s);
    dummy.updateMatrix();
    homes.setMatrixAt(i, dummy.matrix);
    homes.setColorAt(i, walls[i % walls.length]);
  });
  homes.computeBoundingSphere();
  add(homes);

  const jeepGeo = jeepGeometry("#b5522f", "#e2ded3");
  const patrolGeo = jeepGeometry("#e8e8e4", "#26406e");
  const boatGeo = boatGeometry();
  const jeeps = o.jeeps.map(() => add(new Mesh(jeepGeo, mat)));
  const boats = o.boats.map(() => add(new Mesh(boatGeo, mat)));
  const beaconMat = new MeshBasicMaterial({ color: "#3f7dff" });
  const beaconGeo = new BoxGeometry(0.9, 0.16, 0.24).translate(0, 1.88, -0.2);
  const patrols = Array.from({ length: MAX_PATROLS }, () => {
    const group = new Group();
    group.add(new Mesh(patrolGeo, mat), new Mesh(beaconGeo, beaconMat));
    group.visible = false;
    return add(group);
  });
  const walker = buildWalker(mat);
  add(walker.group);

  const glow = new MeshBasicMaterial({
    color: "#ff9d1c",
    transparent: true,
    opacity: 0.38,
    side: DoubleSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const beam = new Mesh(new CylinderGeometry(1, 1, 70, 20, 1, true).translate(0, 33, 0), glow);
  const ring = new Mesh(
    new TorusGeometry(1, 0.05, 6, 32),
    new MeshBasicMaterial({ color: "#ffb43a", fog: false }),
  );
  scene.add(beam, ring);

  const place = (obj: Object3D, b: Body, a: number) => {
    const x = b.px + (b.x - b.px) * a;
    const z = b.pz + (b.z - b.pz) * a;
    obj.position.set(x, b.py + (b.y - b.py) * a, z);
    applyPose(obj, b.pyaw + (b.yaw - b.pyaw) * a, b.pitch, b.roll);
  };

  let stride = 0;
  return {
    walker: walker.group,
    jeeps,
    boats,
    /** `a` blends between the last two sim steps; `dt` is the drawing step. */
    update(a: number, dt: number, time: number, playing: boolean) {
      o.jeeps.forEach((b, i) => place(jeeps[i], b, a));
      o.boats.forEach((b, i) => {
        place(boats[i], b, a);
        boats[i].position.y += Math.sin(time * 1.3 + i * 2) * 0.1;
      });
      patrols.forEach((group, i) => {
        const b = o.patrols[i];
        group.visible = Boolean(b);
        if (b) place(group, b, a);
      });
      beaconMat.color.set(Math.floor(time * 5) % 2 ? "#3f7dff" : "#ff4a3d");

      walker.group.visible = o.ride === "foot";
      if (o.ride === "foot") {
        place(walker.group, o.walker, a);
        stride += o.walker.speed * dt * 1.9;
        const swing = Math.sin(stride) * Math.min(0.85, o.walker.speed * 0.14);
        walker.legs[0].rotation.x = swing;
        walker.legs[1].rotation.x = -swing;
        walker.arms[0].rotation.x = -swing * 0.8;
        walker.arms[1].rotation.x = swing * 0.8;
      }

      const t = currentTarget(o);
      beam.visible = playing && !t.air;
      ring.visible = playing && t.air;
      if (t.air) {
        ring.position.set(t.x, t.y, t.z);
        ring.scale.setScalar(t.r * 0.8);
        ring.rotation.y = time * 0.5;
      } else {
        beam.position.set(t.x, t.y, t.z);
        beam.scale.set(1.6, 1, 1.6);
        glow.opacity = 0.3 + Math.sin(time * 3) * 0.08;
      }
    },
  };
}
