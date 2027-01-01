import type * as THREE from "three";

/** Shared value noise for world materials. */
export const NOISE_GLSL = /* glsl */ `
float golfHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float golfNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(golfHash(i), golfHash(i + vec2(1.0, 0.0)), f.x),
    mix(golfHash(i + vec2(0.0, 1.0)), golfHash(i + vec2(1.0, 1.0)), f.x),
    f.y);
}
float golfFbm(vec2 p) {
  return golfNoise(p) * 0.55 + golfNoise(p * 2.07 + 11.3) * 0.28 + golfNoise(p * 4.31 + 5.1) * 0.17;
}
`;

/** Turf colour shared by the course surface and the grass that spills over the cliff edge. */
export const TURF_GLSL = /* glsl */ `
uniform sampler2D uTurfShort;
uniform sampler2D uTurfRough;
uniform vec3 uShortMean;
uniform vec3 uRoughMean;
uniform vec3 uRoughDark;
uniform vec3 uRoughLight;

vec3 turfDetail(sampler2D tex, vec3 mean, vec2 p, float scale) {
  vec3 a = texture2D(tex, p * scale).rgb;
  vec2 q = vec2(p.x * 0.829 - p.y * 0.559, p.x * 0.559 + p.y * 0.829);
  vec3 b = texture2D(tex, q * scale * 0.37 + 0.31).rgb;
  return mix(a, b, 0.42) / mean;
}
vec3 roughTurf(vec2 p) {
  float broad = golfFbm(p * 0.09);
  float clump = golfNoise(p * 1.1) * 0.6 + golfNoise(p * 2.9) * 0.4;
  vec3 base = mix(uRoughDark, uRoughLight, clamp(broad * 0.75 + clump * 0.45 - 0.1, 0.0, 1.0));
  return base * turfDetail(uTurfRough, uRoughMean, p, 0.3);
}
`;

type Shader = THREE.WebGLProgramParametersWithUniforms;

/** Adds world position and normal varyings to a standard material. */
export function addWorldVaryings(shader: Shader): void {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vGolfPos;\nvarying vec3 vGolfNormal;")
    .replace(
      "#include <worldpos_vertex>",
      /* glsl */ `#include <worldpos_vertex>
      vec4 golfPos = vec4(transformed, 1.0);
      vec3 golfNormal = objectNormal;
      #ifdef USE_INSTANCING
        golfPos = instanceMatrix * golfPos;
        golfNormal = mat3(instanceMatrix) * golfNormal;
      #endif
      vGolfPos = (modelMatrix * golfPos).xyz;
      vGolfNormal = normalize(mat3(modelMatrix) * golfNormal);`,
    );
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <common>",
    "#include <common>\nvarying vec3 vGolfPos;\nvarying vec3 vGolfNormal;",
  );
}
