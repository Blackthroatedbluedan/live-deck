import * as THREE from "three";
import type { GolfAssets } from "./asset-store.js";
import { fbm } from "./course-layout.js";
import { coastalHazeColor, coastalZenithColor } from "./sky-colors.js";

export interface Sky {
  group: THREE.Group;
  update(seconds: number, cameraPosition: THREE.Vector3): void;
}

/** Photographed blue sky and cumulus above the horizon, clear gradient toward the zenith. */
export function createSky(assets: GolfAssets): Sky {
  const uniforms = {
    uBand: { value: assets.textures.skyBand },
    uTurn: { value: 0 },
    uHaze: { value: coastalHazeColor() },
    uZenith: { value: coastalZenithColor() },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w * 0.999999;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uBand;
      uniform float uTurn;
      uniform vec3 uHaze;
      uniform vec3 uZenith;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float el = asin(clamp(d.y, -1.0, 1.0)) / 0.7853982;
        float az = atan(d.x, d.z) / 6.2831853 + uTurn;
        vec3 photo = texture2D(uBand, vec2(az, clamp(el, 0.004, 0.996))).rgb;
        float luma = dot(photo, vec3(0.2126, 0.7152, 0.0722));
        float cloud = smoothstep(-0.02, 0.22, min(photo.r, photo.g) - photo.b * 0.62);
        vec3 blue = mix(uHaze, uZenith, pow(clamp(el * 1.1, 0.0, 1.0), 0.5));
        vec3 clear = blue * mix(1.0, luma / 0.2, 0.25);
        vec3 white = mix(photo, vec3(luma), 0.75) * 1.3 + vec3(0.06, 0.07, 0.08);
        vec3 col = mix(clear, white, cloud);
        col = mix(uHaze, col, smoothstep(0.0, 0.13, el));
        col = mix(col, uZenith, smoothstep(0.82, 1.0, el));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), material);
  dome.renderOrder = 2;
  dome.frustumCulled = false;
  const group = new THREE.Group();
  group.add(dome, createHeadland(0.95, 0.5, 1500, 92, 3), createHeadland(-1.02, 0.42, 1750, 78, 11));
  return {
    group,
    update(seconds, cameraPosition) {
      uniforms.uTurn.value = 0.12 + seconds * 0.00006;
      group.position.set(cameraPosition.x, 0, cameraPosition.z);
      dome.position.y = cameraPosition.y;
    },
  };
}

/** Hazy far shore across the bay. */
function createHeadland(azimuth: number, width: number, radius: number, height: number, seed: number): THREE.Mesh {
  const cols = 120;
  const position: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const top = new THREE.Color(0x86a9bb);
  const base = new THREE.Color(0x9fc0cf);
  for (let i = 0; i <= cols; i++) {
    const t = i / cols;
    const a = azimuth + (t - 0.5) * width;
    const envelope = Math.sin(Math.PI * t) ** 0.8;
    const h = envelope * height * (0.35 + 0.65 * fbm(t * 5 + seed, seed, 5));
    const x = Math.sin(a) * radius;
    const z = Math.cos(a) * radius;
    position.push(x, -8, z, x, h - 7, z);
    color.push(base.r, base.g, base.b, top.r, top.g, top.b);
    if (i < cols) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  geo.setIndex(index);
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false, fog: false }),
  );
  mesh.frustumCulled = false;
  return mesh;
}
