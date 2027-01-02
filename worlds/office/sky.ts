import * as THREE from "three";
import type { OfficeAssets } from "./asset-store.js";

/** Direction towards the sun. Keep in step with scripts/office/rooms.py and sky.py. */
export const SUN_DIRECTION = new THREE.Vector3(-0.52, 0.64, 0.56).normalize();
export const HAZE = new THREE.Color(0xc4d8ea);
const BAND_TOP_DEGREES = 52;

/** Photographed cumulus above a pale horizon, with a clear blue top. */
export function createSky(assets: OfficeAssets): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uBand: { value: assets.skyBand },
      uHaze: { value: HAZE },
      uZenith: { value: new THREE.Color(0x2f6cb8) },
      uMiddle: { value: new THREE.Color(0x6ea6de) },
      uBandTop: { value: THREE.MathUtils.degToRad(BAND_TOP_DEGREES) },
    },
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
        gl_Position.z = gl_Position.w * 0.999999;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uBand;
      uniform vec3 uHaze;
      uniform vec3 uZenith;
      uniform vec3 uMiddle;
      uniform float uBandTop;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float el = asin(clamp(d.y, -1.0, 1.0)) / uBandTop;
        float az = atan(d.z, d.x) / 6.2831853 + 0.5;
        vec3 photo = texture2D(uBand, vec2(az, clamp(el, 0.004, 0.996))).rgb;
        float luma = dot(photo, vec3(0.2126, 0.7152, 0.0722));
        float cloud = smoothstep(0.0, 0.2, min(photo.r, photo.g) - photo.b * 0.6);
        vec3 clear = mix(uMiddle, uZenith, smoothstep(0.05, 1.2, el));
        vec3 white = mix(photo, vec3(luma), 0.7) * 1.35 + vec3(0.07, 0.08, 0.1);
        vec3 col = mix(clear, white, cloud * (1.0 - smoothstep(0.86, 1.0, el)));
        col = mix(uHaze, col, smoothstep(0.0, 0.22, el));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), material);
  dome.name = "sky";
  dome.frustumCulled = false;
  dome.renderOrder = 2;
  return dome;
}
