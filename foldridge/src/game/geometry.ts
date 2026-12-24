import { BufferAttribute, Color, MeshLambertMaterial, type BufferGeometry } from "three";

/** Vertex colors let one instanced mesh carry both trunk and foliage. */
export function paint(geo: BufferGeometry, hex: string) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new Color(hex);
  const arr = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < arr.length; i += 3) {
    arr[i] = c.r;
    arr[i + 1] = c.g;
    arr[i + 2] = c.b;
  }
  g.setAttribute("color", new BufferAttribute(arr, 3));
  g.deleteAttribute("uv");
  return g;
}

/** Foliage parts are white in the vertex colors, so the instance color tints only them. */
export function tintedMaterial() {
  const mat = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
  mat.onBeforeCompile = (shader) => {
    // Trunk vertices are brown (low green), foliage near-white: only foliage takes the tint.
    shader.vertexShader = shader.vertexShader.replace(
      "vColor.rgb *= instanceColor.rgb;",
      "vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, step(0.5, color.g));",
    );
  };
  mat.customProgramCacheKey = () => "tinted-foliage";
  return mat;
}
