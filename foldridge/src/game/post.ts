/** Film effects: glow, contact shading, sun shafts, speed blur and colour grading. */
import {
  AdditiveBlending,
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  NoBlending,
  ShaderMaterial,
  UnsignedIntType,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type PerspectiveCamera,
  type Scene,
  type Texture,
  type WebGLRenderer,
} from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

export type Effects = { samples: number; occlusion: boolean; shafts: boolean };

const VERTEX =
  "varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const LEVELS = 5;

function pass(fragmentShader: string, uniforms: Record<string, { value: unknown }>, add = false) {
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: `varying vec2 vUv;\n${fragmentShader}`,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    transparent: add,
    blending: add ? AdditiveBlending : NoBlending,
  });
}

const target = () =>
  new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  });

export function createPost(renderer: WebGLRenderer) {
  let scene: WebGLRenderTarget | null = null;
  let effects: Effects = { samples: 0, occlusion: false, shafts: false };
  const size = new Vector2(1, 1);
  const glow = Array.from({ length: LEVELS }, target);
  const ao = target();
  const shafts = target();
  const quad = new FullScreenQuad();

  // Bright parts only, averaged so single pixels can't flicker.
  const bright = pass(
    /* glsl */ `
    uniform sampler2D map;
    uniform vec2 texel;
    vec3 tap(vec2 o) {
      vec3 c = min(texture2D(map, vUv + o * texel).rgb, vec3(24.0));
      return c / (1.0 + max(c.r, max(c.g, c.b)));
    }
    void main() {
      vec3 c = (tap(vec2(-1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0))) * 0.25;
      c /= max(0.04, 1.0 - max(c.r, max(c.g, c.b)));
      float l = max(c.r, max(c.g, c.b));
      gl_FragColor = vec4(c * smoothstep(1.1, 2.6, l), 1.0);
    }`,
    { map: { value: null }, texel: { value: new Vector2() } },
  );
  const shrink = pass(
    /* glsl */ `
    uniform sampler2D map;
    uniform vec2 texel;
    void main() {
      vec3 c = texture2D(map, vUv).rgb * 4.0;
      c += texture2D(map, vUv + texel).rgb + texture2D(map, vUv - texel).rgb;
      c += texture2D(map, vUv + vec2(texel.x, -texel.y)).rgb + texture2D(map, vUv + vec2(-texel.x, texel.y)).rgb;
      gl_FragColor = vec4(c / 8.0, 1.0);
    }`,
    { map: { value: null }, texel: { value: new Vector2() } },
  );
  const grow = pass(
    /* glsl */ `
    uniform sampler2D map;
    uniform vec2 texel;
    void main() {
      vec3 c = vec3(0.0);
      for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
        float w = float((2 - abs(x)) * (2 - abs(y)));
        c += texture2D(map, vUv + vec2(float(x), float(y)) * texel).rgb * w;
      }
      gl_FragColor = vec4(c / 16.0 * 0.85, 1.0);
    }`,
    { map: { value: null }, texel: { value: new Vector2() } },
    true,
  );
  const occlude = pass(
    /* glsl */ `
    uniform sampler2D depthMap;
    uniform mat4 unproject;
    uniform vec2 texel;
    uniform float scale;
    vec3 at(vec2 uv) {
      vec4 p = unproject * vec4(vec3(uv, texture2D(depthMap, uv).r) * 2.0 - 1.0, 1.0);
      return p.xyz / p.w;
    }
    void main() {
      vec3 p = at(vUv);
      if (-p.z > 90.0) { gl_FragColor = vec4(1.0); return; }
      vec3 r = at(vUv + vec2(texel.x, 0.0)) - p, l = p - at(vUv - vec2(texel.x, 0.0));
      vec3 u = at(vUv + vec2(0.0, texel.y)) - p, d = p - at(vUv - vec2(0.0, texel.y));
      vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
      float reach = 0.9;
      float around = min(reach * scale / -p.z, 0.12);
      float spin = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832;
      float sum = 0.0;
      for (int i = 0; i < 12; i++) {
        float f = (float(i) + 0.5) / 12.0;
        float a = spin + float(i) * 2.39996;
        vec3 v = at(vUv + vec2(cos(a), sin(a) * 1.6) * around * f) - p;
        float len = length(v);
        sum += max(0.0, dot(v, n) / (len + 0.001) - 0.12) * smoothstep(reach * 1.6, 0.0, len);
      }
      float shade = 1.0 - clamp(sum / 12.0 * 2.4, 0.0, 0.85);
      gl_FragColor = vec4(vec3(mix(shade, 1.0, smoothstep(50.0, 90.0, -p.z))), 1.0);
    }`,
    {
      depthMap: { value: null },
      unproject: { value: new Matrix4() },
      texel: { value: new Vector2() },
      scale: { value: 1 },
    },
  );
  const rays = pass(
    /* glsl */ `
    uniform sampler2D map;
    uniform vec2 sun;
    void main() {
      vec2 stepBy = (sun - vUv) / 28.0 * 0.9;
      float start = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      vec3 c = vec3(0.0);
      vec2 p = vUv + stepBy * start;
      float w = 1.0;
      for (int i = 0; i < 28; i++) {
        c += min(texture2D(map, p).rgb, vec3(6.0)) * w;
        w *= 0.955;
        p += stepBy;
      }
      gl_FragColor = vec4(c / 28.0, 1.0);
    }`,
    { map: { value: null }, sun: { value: new Vector2() } },
  );
  const final = new ShaderMaterial({
    vertexShader: VERTEX,
    depthTest: false,
    depthWrite: false,
    blending: NoBlending,
    defines: { OCCLUSION: 0 },
    uniforms: {
      map: { value: null },
      glowMap: { value: glow[0].texture },
      aoMap: { value: ao.texture },
      raysMap: { value: shafts.texture },
      raysOn: { value: 0 },
      speed: { value: 0 },
      night: { value: 0 },
      aspect: { value: 1 },
      texel: { value: new Vector2() },
    },
    fragmentShader: /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D map, glowMap, aoMap, raysMap;
    uniform float raysOn, speed, night, aspect;
    uniform vec2 texel;
    void main() {
      vec2 out2 = vUv - 0.5;
      float rim = smoothstep(0.16, 0.62, length(out2 * vec2(aspect * 0.62, 1.0)));
      vec3 c = texture2D(map, vUv).rgb;
      float blur = speed * rim;
      if (blur > 0.01) {
        // Streaks from the middle outwards; the car and the road ahead stay sharp.
        float shift = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        for (int i = 0; i < 6; i++) c += texture2D(map, vUv - out2 * blur * 0.018 * (float(i) + shift)).rgb;
        c /= 7.0;
      }
      #if OCCLUSION == 1
        float shade = 0.0;
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++)
          shade += texture2D(aoMap, vUv + (vec2(float(x), float(y))) * texel * 1.6).r;
        c *= mix(vec3(0.1, 0.09, 0.14), vec3(1.0), shade / 9.0);
      #endif
      c += texture2D(glowMap, vUv).rgb * mix(0.16, 0.34, night);
      c += texture2D(raysMap, vUv).rgb * raysOn;
      gl_FragColor = vec4(max(c, 0.0), 1.0);
      #include <tonemapping_fragment>
      vec3 g = gl_FragColor.rgb;
      float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
      g = mix(vec3(l), g, 1.16);
      // Cool shadows, warm highlights.
      g *= mix(vec3(0.93, 0.99, 1.1), vec3(1.06, 1.0, 0.93), smoothstep(0.02, 0.55, l));
      g *= 1.0 - 0.3 * smoothstep(0.35, 0.95, length(out2 * vec2(1.15, 1.0)) * 1.25);
      gl_FragColor.rgb = max(g, 0.0);
      #include <colorspace_fragment>
      gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5) - 0.5) / 255.0;
    }`,
  });

  const draw = (material: ShaderMaterial, to: WebGLRenderTarget | null) => {
    quad.material = material;
    renderer.setRenderTarget(to);
    quad.render(renderer);
  };

  function rebuild() {
    scene?.depthTexture?.dispose();
    scene?.dispose();
    scene = new WebGLRenderTarget(size.x, size.y, {
      type: HalfFloatType,
      samples: effects.samples,
    });
    if (effects.occlusion) scene.depthTexture = new DepthTexture(size.x, size.y, UnsignedIntType);
    glow.forEach((t, i) =>
      t.setSize(Math.max(1, size.x >> (i + 1)), Math.max(1, size.y >> (i + 1))),
    );
    ao.setSize(Math.max(1, size.x >> 1), Math.max(1, size.y >> 1));
    shafts.setSize(Math.max(1, size.x >> 2), Math.max(1, size.y >> 2));
  }

  const sunAt = new Vector3();
  return {
    configure(next: Effects) {
      effects = next;
      final.defines.OCCLUSION = next.occlusion ? 1 : 0;
      final.needsUpdate = true;
      if (scene) rebuild();
    },
    render(world: Scene, camera: PerspectiveCamera, sunDir: Vector3, night: number, speed: number) {
      const now = renderer.getDrawingBufferSize(new Vector2());
      if (!scene || now.x !== size.x || now.y !== size.y) {
        size.copy(now);
        rebuild();
      }
      const target = scene!;
      renderer.setRenderTarget(target);
      renderer.render(world, camera);

      bright.uniforms.map.value = target.texture as Texture;
      bright.uniforms.texel.value.set(1 / size.x, 1 / size.y);
      draw(bright, glow[0]);
      for (let i = 1; i < LEVELS; i++) {
        shrink.uniforms.map.value = glow[i - 1].texture;
        shrink.uniforms.texel.value.set(1 / glow[i - 1].width, 1 / glow[i - 1].height);
        draw(shrink, glow[i]);
      }

      sunAt.copy(sunDir).multiplyScalar(500).add(camera.position).project(camera);
      const facing = sunAt.z < 1 ? Math.max(0, 1 - Math.hypot(sunAt.x, sunAt.y) / 2.2) : 0;
      final.uniforms.raysOn.value = effects.shafts ? facing * (0.55 - night * 0.4) : 0;
      if (final.uniforms.raysOn.value > 0) {
        rays.uniforms.map.value = glow[1].texture;
        rays.uniforms.sun.value.set(sunAt.x * 0.5 + 0.5, sunAt.y * 0.5 + 0.5);
        draw(rays, shafts);
      }
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      for (let i = LEVELS - 1; i > 0; i--) {
        grow.uniforms.map.value = glow[i].texture;
        grow.uniforms.texel.value.set(1 / glow[i].width, 1 / glow[i].height);
        draw(grow, glow[i - 1]);
      }
      renderer.autoClear = auto;
      if (effects.occlusion) {
        occlude.uniforms.depthMap.value = target.depthTexture;
        (occlude.uniforms.unproject.value as Matrix4).copy(camera.projectionMatrixInverse);
        occlude.uniforms.texel.value.set(1 / size.x, 1 / size.y);
        occlude.uniforms.scale.value = 0.5 / Math.tan((camera.fov * Math.PI) / 360);
        draw(occlude, ao);
      }
      final.uniforms.map.value = target.texture as Texture;
      final.uniforms.speed.value = speed;
      final.uniforms.night.value = night;
      final.uniforms.aspect.value = size.x / size.y;
      final.uniforms.texel.value.set(1 / ao.width, 1 / ao.height);
      draw(final, null);
    },
    /** Frees the large buffers while the effects are off. */
    release() {
      scene?.depthTexture?.dispose();
      scene?.dispose();
      scene = null;
      [...glow, ao, shafts].forEach((t) => t.setSize(1, 1));
    },
    dispose() {
      this.release();
      [...glow, ao, shafts].forEach((t) => t.dispose());
      [bright, shrink, grow, occlude, rays, final].forEach((m) => m.dispose());
      quad.dispose();
    },
  };
}
