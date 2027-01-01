import * as THREE from "three";
import type { GolfAssets } from "./asset-store.js";
import { SEA_LEVEL } from "./constants.js";
import type { CourseLayout } from "./course-layout.js";
import { NOISE_GLSL } from "./shader-chunks.js";
import { coastalHazeColor, coastalZenithColor } from "./sky-colors.js";

const SHORE_RANGE = 24;
const ROCK_RANGE = 6;
const SHORE_CELL = 0.5;
const SHORE_MIN_Z = -46;
const SHORE_MAX_Z = 132;

export interface RockFootprint {
  x: number;
  z: number;
  r: number;
}

/** R: distance from the coast, G: distance from the nearest rock. Drives depth colour and surf. */
function createShoreMap(layout: CourseLayout, rocks: readonly RockFootprint[]) {
  const width = layout.maxX - layout.minX;
  const depth = SHORE_MAX_Z - SHORE_MIN_Z;
  const w = Math.min(4096, Math.ceil(width / SHORE_CELL));
  const h = Math.ceil(depth / SHORE_CELL);
  const data = new Uint8Array(w * h * 4).fill(255);
  for (let j = 0; j < h; j++) {
    const z = SHORE_MIN_Z + ((j + 0.5) / h) * depth;
    for (let i = 0; i < w; i++) {
      const out = -layout.coastDistance(layout.minX + ((i + 0.5) / w) * width, z);
      data[(j * w + i) * 4] = Math.round(Math.max(0, Math.min(1, out / SHORE_RANGE)) * 255);
    }
  }
  for (const rock of rocks) {
    const reach = rock.r + ROCK_RANGE;
    const i0 = Math.max(0, Math.floor(((rock.x - reach - layout.minX) / width) * w));
    const i1 = Math.min(w - 1, Math.ceil(((rock.x + reach - layout.minX) / width) * w));
    const j0 = Math.max(0, Math.floor(((rock.z - reach - SHORE_MIN_Z) / depth) * h));
    const j1 = Math.min(h - 1, Math.ceil(((rock.z + reach - SHORE_MIN_Z) / depth) * h));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const x = layout.minX + ((i + 0.5) / w) * width;
        const z = SHORE_MIN_Z + ((j + 0.5) / h) * depth;
        const d = Math.max(0, Math.hypot(x - rock.x, z - rock.z) - rock.r) / ROCK_RANGE;
        const k = (j * w + i) * 4 + 1;
        data[k] = Math.min(data[k]!, Math.round(Math.min(1, d) * 255));
      }
    }
  }
  const texture = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return { texture, origin: new THREE.Vector2(layout.minX, SHORE_MIN_Z), size: new THREE.Vector2(width, depth) };
}

export interface Ocean {
  mesh: THREE.Mesh;
  setTime(seconds: number): void;
}

/**
 * Open sea: scrolling wave normals, fresnel sky reflection, sun sparkle, depth colour and surf.
 * No mirror pass, so it costs one draw call.
 */
export function createOcean(layout: CourseLayout, assets: GolfAssets, rocks: readonly RockFootprint[]): Ocean {
  const shore = createShoreMap(layout, rocks);
  const uniforms = {
    uTime: { value: 0 },
    uNormals: { value: assets.textures.waterNormals },
    uShore: { value: shore.texture },
    uShoreOrigin: { value: shore.origin },
    uShoreSize: { value: shore.size },
    uSparkleDir: { value: new THREE.Vector3(0.42, 0.42, 0.8).normalize() },
    uDeep: { value: new THREE.Color(0x0a3f6e) },
    uMid: { value: new THREE.Color(0x0f6c96) },
    uShallow: { value: new THREE.Color(0x35a3a6) },
    uHaze: { value: coastalHazeColor() },
    uZenith: { value: coastalZenithColor() },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uNormals;
      uniform sampler2D uShore;
      uniform vec2 uShoreOrigin;
      uniform vec2 uShoreSize;
      uniform vec3 uSparkleDir;
      uniform vec3 uDeep;
      uniform vec3 uMid;
      uniform vec3 uShallow;
      uniform vec3 uHaze;
      uniform vec3 uZenith;
      varying vec3 vWorld;
      ${NOISE_GLSL}
      // Each layer is turned by a different angle so the tiles never line up into a grid.
      vec2 turn(vec2 v, float a) {
        return vec2(v.x * cos(a) - v.y * sin(a), v.x * sin(a) + v.y * cos(a));
      }
      void main() {
        vec2 p = vWorld.xz;
        vec3 toEye = cameraPosition - vWorld;
        float dist = length(toEye);
        vec3 V = toEye / dist;

        vec2 uv = (p - uShoreOrigin) / uShoreSize;
        vec2 inside = smoothstep(vec2(0.0), vec2(0.02), uv) * smoothstep(vec2(0.0), vec2(0.02), 1.0 - uv);
        vec2 near = mix(vec2(1.0), texture2D(uShore, uv).rg, inside.x * inside.y);
        float shore = near.r * ${SHORE_RANGE.toFixed(1)};
        float rock = near.g * ${ROCK_RANGE.toFixed(1)};

        vec2 drift = vec2(uTime * 0.02, -uTime * 0.035);
        vec3 wave =
          texture2D(uNormals, turn(p, 0.31) * 0.071 + drift).xyz +
          texture2D(uNormals, turn(p, 1.93) * 0.113 - drift * 1.3).xyz +
          texture2D(uNormals, turn(p, 2.71) * 0.0193 - drift * 0.4).xyz * 1.3 +
          texture2D(uNormals, turn(p, 0.87) * 0.0047 + drift * 0.12).xyz * 1.2;
        wave = wave / 2.25 - 1.0;
        float calm = mix(0.58, 0.46, smoothstep(20.0, 320.0, dist));
        vec3 N = normalize(vec3(wave.x * calm, 1.0, wave.y * calm));

        float current = golfFbm(p * vec2(0.008, 0.021) + uTime * 0.004);
        vec3 water = mix(uShallow, uMid, smoothstep(0.5, 7.0, shore + (current - 0.5) * 5.0));
        water = mix(water, uDeep, smoothstep(5.0, 22.0, shore + (current - 0.5) * 9.0));
        water *= 0.8 + 0.42 * current;
        water *= 0.86 + 0.5 * clamp(wave.x * 0.6 + wave.y * 0.7 + 0.25, 0.0, 1.0);

        float fresnel = 0.02 + 0.98 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
        vec3 R = reflect(-V, N);
        vec3 sky = mix(uHaze, uZenith, smoothstep(-0.12, 0.42, abs(R.y)));
        vec3 col = mix(water, sky, min(fresnel, 0.42) * 0.8);

        vec3 H = normalize(V + uSparkleDir);
        vec2 ripple = texture2D(uNormals, p * 0.33 + drift * 3.0).xy + texture2D(uNormals, p.yx * 0.47 - drift * 2.6).xy - 1.0;
        vec3 sparkleN = normalize(vec3(N.x + ripple.x * 0.55, N.y, N.z + ripple.y * 0.55));
        float glint = pow(clamp(dot(sparkleN, H), 0.0, 1.0), 420.0);
        col += vec3(1.0, 0.98, 0.93) * glint * 1.1;

        float lace = golfFbm(p * 1.15 + vec2(uTime * 0.11, -uTime * 0.07));
        float fine = golfNoise(p * 5.2 - uTime * 0.2);
        float swash = 1.15 + sin(uTime * 0.7 + golfNoise(p * 0.16) * 9.0) * 0.55;
        float foam = smoothstep(0.25, -0.35, (shore - 2.6 - swash) * 0.34 + (lace - 0.5) * 2.1);
        foam = max(foam, smoothstep(0.2, -0.4, (rock - swash * 0.75) * 0.62 + (lace - 0.45) * 1.9));
        float roller = sin(shore * 0.95 + uTime * 0.55 + golfFbm(p * 0.09) * 7.0);
        float breaker = smoothstep(0.8, 1.0, roller) * smoothstep(13.0, 4.0, shore) * smoothstep(0.42, 0.62, lace);
        foam = max(foam, breaker * 0.85);
        float whitecap = smoothstep(0.77, 0.86, golfFbm(p * vec2(0.16, 0.42) + vec2(uTime * 0.05, uTime * 0.12)));
        foam = max(foam, whitecap * 0.45 * (1.0 - smoothstep(60.0, 260.0, dist)));
        col = mix(col, vec3(0.93, 0.97, 0.98) * (0.86 + 0.16 * fine), clamp(foam, 0.0, 1.0) * (0.72 + 0.28 * fine));

        col = mix(col, uHaze, smoothstep(300.0, 2600.0, dist) * 0.42);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const geo = new THREE.CircleGeometry(2600, 64);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set((layout.minX + layout.maxX) / 2, SEA_LEVEL, 0);
  mesh.renderOrder = 1;
  return { mesh, setTime: (seconds) => void (uniforms.uTime.value = seconds) };
}
