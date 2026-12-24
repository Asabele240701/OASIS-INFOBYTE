/** Dust, tyre smoke and spray: soft puffs drawn in one call. */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Points,
  ShaderMaterial,
} from "three";

const COUNT = 220;

export function createDust() {
  const position = new Float32Array(COUNT * 3);
  const look = new Float32Array(COUNT * 2);
  const tint = new Float32Array(COUNT * 3);
  const puffs = Array.from({ length: COUNT }, () => ({
    vx: 0,
    vy: 0,
    vz: 0,
    age: 1,
    life: 1,
    size: 1,
    alpha: 0,
  }));
  const geo = new BufferGeometry();
  const attrs = [
    new BufferAttribute(position, 3),
    new BufferAttribute(look, 2),
    new BufferAttribute(tint, 3),
  ].map((a) => a.setUsage(DynamicDrawUsage));
  geo.setAttribute("position", attrs[0]);
  geo.setAttribute("look", attrs[1]);
  geo.setAttribute("tint", attrs[2]);
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { height: { value: 720 }, light: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec2 look;
      attribute vec3 tint;
      uniform float height;
      varying vec3 vTint;
      varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = min(look.x * height * projectionMatrix[1][1] * 0.5 / max(0.5, -mv.z), 420.0);
        vTint = tint;
        vAlpha = look.y * smoothstep(1.0, 4.0, -mv.z);
      }`,
    fragmentShader: /* glsl */ `
      uniform float light;
      varying vec3 vTint;
      varying float vAlpha;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float soft = max(0.0, 1.0 - dot(p, p));
        gl_FragColor = vec4(vTint * light * (0.85 - p.y * 0.25), soft * soft * vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new Points(geo, material);
  points.frustumCulled = false;
  points.renderOrder = 3;
  let next = 0;
  const color = new Color();
  return {
    points,
    puff(x: number, y: number, z: number, hex: string, size: number, alpha: number, rise: number) {
      const i = next;
      next = (next + 1) % COUNT;
      position.set([x, y, z], i * 3);
      color.set(hex).toArray(tint, i * 3);
      Object.assign(puffs[i], {
        vx: (Math.random() - 0.5) * 1.6,
        vy: rise * (0.6 + Math.random() * 0.8),
        vz: (Math.random() - 0.5) * 1.6,
        age: 0,
        life: 0.7 + Math.random() * 0.9,
        size,
        alpha,
      });
    },
    update(dt: number, height: number, night: number) {
      puffs.forEach((p, i) => {
        p.age += dt;
        const t = p.age / p.life;
        if (t >= 1) {
          look[i * 2 + 1] = 0;
          return;
        }
        position[i * 3] += p.vx * dt;
        position[i * 3 + 1] += p.vy * dt;
        position[i * 3 + 2] += p.vz * dt;
        p.vy *= Math.exp(-1.6 * dt);
        look[i * 2] = p.size * (0.5 + t * 1.8);
        look[i * 2 + 1] = p.alpha * (1 - t) * Math.min(1, t * 8);
      });
      attrs.forEach((a) => (a.needsUpdate = true));
      material.uniforms.height.value = height;
      material.uniforms.light.value = 1 - night * 0.88;
    },
  };
}
