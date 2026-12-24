/** Houses and garages. */
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  TorusGeometry,
  type Material,
  type Scene,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Garage, House } from "./places";
import { plasterTexture, tileTexture } from "./textures";

const box = (w: number, h: number, d: number, x: number, y: number, z: number) =>
  new BoxGeometry(w, h, d).translate(x, y, z);

/** Box whose texture keeps one scale on every side. */
function wallBox(w: number, h: number, d: number, x: number, y: number, z: number) {
  const g = new BoxGeometry(w, h, d);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const across = Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) : p.getX(i);
    const up = Math.abs(n.getY(i)) > 0.5 ? p.getZ(i) : p.getY(i);
    uv.setXY(i, across / 3, up / 3);
  }
  return g.translate(x, y, z);
}

/** Two sloping, thick roof sides; the ridge runs left to right. */
function gable(width: number, depth: number, rise: number, y: number) {
  const len = Math.hypot(depth / 2, rise);
  const a = Math.atan2(rise, depth / 2);
  return [1, -1].map((s) => {
    const g = new BoxGeometry(width, 0.12, len);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, uv.getX(i) * (width / 1.8), uv.getY(i) * (len / 1.8));
    return g.rotateX(s * a).translate(0, y + rise / 2, (s * depth) / 4);
  });
}

/** Triangles that close the ends under the roof. */
function gableEnds(width: number, depth: number, rise: number, y: number) {
  const g = new BufferGeometry();
  const x = width / 2;
  const d = depth / 2;
  g.setAttribute(
    "position",
    new Float32BufferAttribute(
      [x, y, d, x, y, -d, x, y + rise, 0, -x, y, -d, -x, y, d, -x, y + rise, 0],
      3,
    ),
  );
  g.setAttribute(
    "uv",
    new Float32BufferAttribute(
      [0, 0, depth / 3, 0, depth / 6, rise / 3, 0, 0, depth / 3, 0, depth / 6, rise / 3],
      2,
    ),
  );
  g.computeVertexNormals();
  return g;
}

const plainParts = (list: BufferGeometry[]) =>
  mergeGeometries(
    list.map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      return n;
    }),
  );

/** Windows and lamps are dark glass by day and lit by night. */
export const windowMat = new MeshStandardMaterial({
  color: "#1b2a33",
  roughness: 0.06,
  envMapIntensity: 1.5,
  emissive: "#ffb765",
  emissiveIntensity: 0,
});

function houseParts() {
  const windows: [number, number][] = [
    [-1.95, 1.75],
    [1.95, 1.75],
  ];
  const frames: BufferGeometry[] = [];
  const panes: BufferGeometry[] = [];
  const shutters: BufferGeometry[] = [];
  const front = 2.31;
  for (const [x, y] of windows) {
    panes.push(box(0.9, 1.1, 0.06, x, y, front - 0.03));
    frames.push(
      box(1.06, 0.09, 0.14, x, y + 0.58, front),
      box(1.2, 0.1, 0.24, x, y - 0.6, front + 0.04),
      box(0.08, 1.1, 0.12, x - 0.48, y, front),
      box(0.08, 1.1, 0.12, x + 0.48, y, front),
      box(0.045, 1.1, 0.09, x, y, front),
      box(0.9, 0.045, 0.09, x, y + 0.12, front),
    );
    for (const s of [-1, 1]) {
      shutters.push(box(0.42, 1.14, 0.06, x + s * 0.76, y, front + 0.01));
      for (let k = 0; k < 6; k++)
        shutters.push(box(0.34, 0.05, 0.03, x + s * 0.76, y - 0.43 + k * 0.17, front + 0.05));
    }
  }
  for (const s of [-1, 1]) {
    panes.push(box(0.06, 1.0, 0.85, s * 3.23, 1.75, 0));
    frames.push(
      box(0.14, 0.09, 1.0, s * 3.25, 2.28, 0),
      box(0.22, 0.1, 1.1, s * 3.28, 1.2, 0),
      box(0.1, 1.0, 0.05, s * 3.25, 1.75, 0),
    );
  }
  shutters.push(box(0.95, 2.05, 0.08, 0, 1.13, front - 0.01));
  frames.push(
    box(0.1, 2.15, 0.16, -0.53, 1.15, front),
    box(0.1, 2.15, 0.16, 0.53, 1.15, front),
    box(1.16, 0.1, 0.16, 0, 2.24, front),
    box(1.5, 0.07, 0.8, 0, 2.5, front + 0.35),
  );
  return {
    walls: plainParts([wallBox(6.4, 3, 4.6, 0, 1.6, 0), gableEnds(6.4, 4.6, 1.7, 3.1)]),
    roof: plainParts(gable(7.3, 5.9, 2.12, 2.72)),
    stone: plainParts([
      wallBox(6.6, 2.8, 4.8, 0, -1.25, 0),
      wallBox(1.7, 0.16, 1.1, 0, 0.06, 2.8),
      wallBox(0.75, 1.9, 0.75, 1.9, 4.4, -0.9),
      wallBox(0.9, 0.12, 0.9, 1.9, 5.36, -0.9),
    ]),
    frames: plainParts(frames),
    shutters: plainParts(shutters),
    panes: plainParts(panes),
  };
}

export function buildVillages(scene: Scene, houses: House[], garages: Garage[]) {
  const plaster = plasterTexture();
  const tiles = tileTexture();
  const stone = new MeshStandardMaterial({ map: plaster, color: "#9a9184", roughness: 0.95 });
  const walls = new MeshStandardMaterial({ map: plaster, roughness: 0.92 });
  const roof = new MeshStandardMaterial({ map: tiles, roughness: 0.8 });
  const frame = new MeshStandardMaterial({ color: "#efeade", roughness: 0.6 });
  const shutter = new MeshStandardMaterial({ roughness: 0.6 });

  const parts = houseParts();
  const WALLS = ["#fff3dc", "#f5d9ae", "#f0c4a0", "#e4ecec", "#f7e6b4"];
  const DOORS = ["#24566b", "#6d2f24", "#3f6243", "#83602c"];
  const d = new Object3D();
  const color = new Color();
  const add = (geo: BufferGeometry, mat: Material, tints?: string[]) => {
    const mesh = new InstancedMesh(geo, mat, houses.length);
    houses.forEach((h, i) => {
      d.position.set(h.x, h.y, h.z);
      d.rotation.set(0, h.yaw, 0);
      d.scale.setScalar(h.s);
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
      if (tints) mesh.setColorAt(i, color.set(tints[(i * 3 + (i >> 2)) % tints.length]));
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
  };
  add(parts.walls, walls, WALLS);
  add(parts.roof, roof, ["#ffffff", "#f0dccb", "#dcc4b8"]);
  add(parts.stone, stone);
  add(parts.frames, frame);
  add(parts.shutters, shutter, DOORS);
  add(parts.panes, windowMat);

  // Garage: concrete shell, steel roof, lit sign.
  const steel = new MeshStandardMaterial({ color: "#32424a", roughness: 0.35, metalness: 0.8 });
  const wood = new MeshStandardMaterial({ color: "#8a5a34", roughness: 0.7 });
  const rubber = new MeshStandardMaterial({ color: "#111214", roughness: 0.9 });
  const sign = new MeshStandardMaterial({
    color: "#0e7a52",
    emissive: "#17c98a",
    emissiveIntensity: 0.35,
    roughness: 0.4,
  });
  const strip = new MeshStandardMaterial({
    color: "#ffffff",
    emissive: "#fff2d8",
    emissiveIntensity: 2.2,
  });
  const shapes: [BufferGeometry, Material][] = [
    [
      plainParts([
        wallBox(6.6, 4, 5.4, 0, -1.9, 0),
        wallBox(0.22, 3.1, 5, -3.05, 1.65, 0),
        wallBox(0.22, 3.1, 5, 3.05, 1.65, 0),
        wallBox(6.3, 3.1, 0.22, 0, 1.65, -2.4),
      ]),
      walls,
    ],
    [
      plainParts([
        box(6.9, 0.16, 5.8, 0, 3.3, 0.1),
        ...Array.from({ length: 15 }, (_, i) => box(0.07, 0.1, 5.8, -3.36 + i * 0.48, 3.42, 0.1)),
        box(0.16, 3.1, 0.16, -3.05, 1.65, 2.6),
        box(0.16, 3.1, 0.16, 3.05, 1.65, 2.6),
        box(1.9, 0.08, 0.7, -1.9, 1.0, -1.85),
      ]),
      steel,
    ],
    [plainParts([box(6.5, 0.66, 0.16, 0, 3.0, 2.95)]), sign],
    [plainParts([box(2.2, 0.05, 0.14, -1.3, 3.18, 0), box(2.2, 0.05, 0.14, 1.4, 3.18, 0)]), strip],
    [
      plainParts([
        box(1.8, 0.86, 0.6, -1.9, 0.53, -1.85),
        box(0.8, 0.8, 0.8, 2.3, 0.5, -1.7),
        box(0.6, 0.6, 0.6, 2.2, 1.2, -1.75),
      ]),
      wood,
    ],
    [
      plainParts(
        [0, 1, 2, 3].map((i) =>
          new TorusGeometry(0.34, 0.14, 10, 22)
            .rotateX(Math.PI / 2)
            .translate(0.9, 0.25 + i * 0.27, -1.9),
        ),
      ),
      rubber,
    ],
  ];
  for (const g of garages) {
    const group = new Group();
    for (const [geo, mat] of shapes) {
      const mesh = new Mesh(geo, mat);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    group.position.set(g.x, g.y, g.z);
    group.rotation.y = g.yaw;
    scene.add(group);
  }
}
