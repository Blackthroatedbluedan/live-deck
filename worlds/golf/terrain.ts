import * as THREE from "three";
import type { GolfAssets } from "./asset-store.js";
import { SEA_LEVEL, STOP_SPACING } from "./constants.js";
import { LAND_MIN_Z, fbm, smoothstep, valueNoise, type CourseLayout } from "./course-layout.js";
import { NOISE_GLSL, TURF_GLSL, addWorldVaryings } from "./shader-chunks.js";

/** Average linear colour of the two turf photos, used to keep detail but set our own hue. */
const SHORT_MEAN = new THREE.Color().setRGB(101 / 255, 132 / 255, 44 / 255, THREE.SRGBColorSpace);
const ROUGH_MEAN = new THREE.Color().setRGB(68 / 255, 92 / 255, 40 / 255, THREE.SRGBColorSpace);

const MASK_RANGE = 4;
const LAND_MAX_Z = 36;
/** Turf behind the course reaches this far inland, under the distant woods. */
const HILLS_MIN_Z = -300;

function turfUniforms(assets: GolfAssets) {
  return {
    uTurfShort: { value: assets.textures.turfShort },
    uTurfRough: { value: assets.textures.turfRough },
    uShortMean: { value: SHORT_MEAN },
    uRoughMean: { value: ROUGH_MEAN },
    uRoughDark: { value: new THREE.Color(0x2d5a26) },
    uRoughLight: { value: new THREE.Color(0x4b7a34) },
  };
}

/**
 * Signed distances to green, fairway and bunker edges. Distances interpolate cleanly,
 * so edges stay sharp up close without a huge texture. Alpha is the shade under trees.
 */
function createMask(layout: CourseLayout): { texture: THREE.DataTexture; origin: THREE.Vector2; size: THREE.Vector2 } {
  const width = layout.maxX - layout.minX;
  const depth = LAND_MAX_Z - LAND_MIN_Z;
  const w = Math.min(4096, Math.ceil(width / 0.25));
  const h = Math.ceil(depth / 0.25);
  const data = new Uint8Array(w * h * 4);
  const encode = (d: number) => Math.round(Math.max(0, Math.min(1, d / (2 * MASK_RANGE) + 0.5)) * 255);
  for (let j = 0; j < h; j++) {
    const z = LAND_MIN_Z + ((j + 0.5) / h) * depth;
    for (let i = 0; i < w; i++) {
      const d = layout.turfDistances(layout.minX + ((i + 0.5) / w) * width, z);
      const k = (j * w + i) * 4;
      data[k] = encode(d.green);
      data[k + 1] = encode(d.fairway);
      data[k + 2] = encode(d.bunker);
      data[k + 3] = 255;
    }
  }
  for (const tree of layout.groves) {
    // Shade falls away from the sun, which is behind the trees as seen from the fairway.
    const reach = tree.height * 0.42;
    const cx = ((tree.x - tree.height * 0.1 - layout.minX) / width) * w;
    const cz = ((tree.z + tree.height * 0.16 - LAND_MIN_Z) / depth) * h;
    const rx = (reach / width) * w;
    const rz = (reach / depth) * h;
    for (let j = Math.max(0, Math.floor(cz - rz)); j <= Math.min(h - 1, cz + rz); j++) {
      for (let i = Math.max(0, Math.floor(cx - rx)); i <= Math.min(w - 1, cx + rx); i++) {
        const d = Math.hypot((i - cx) / rx, (j - cz) / rz);
        const k = (j * w + i) * 4 + 3;
        data[k] = Math.round(data[k]! * (1 - 0.5 * (1 - smoothstep(0.25, 1, d))));
      }
    }
  }
  const texture = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return { texture, origin: new THREE.Vector2(layout.minX, LAND_MIN_Z), size: new THREE.Vector2(width, depth) };
}

function createTurfMaterial(layout: CourseLayout, assets: GolfAssets): THREE.MeshStandardMaterial {
  const mask = createMask(layout);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0, envMapIntensity: 0.75 });
  mat.onBeforeCompile = (shader) => {
    addWorldVaryings(shader);
    Object.assign(shader.uniforms, turfUniforms(assets), {
      uMask: { value: mask.texture },
      uMaskOrigin: { value: mask.origin },
      uMaskSize: { value: mask.size },
      uSand: { value: assets.textures.sand },
      uFairwayA: { value: new THREE.Color(0x76b04a) },
      uFairwayB: { value: new THREE.Color(0x5f9c3f) },
      uGreenA: { value: new THREE.Color(0x8fbf5c) },
      uGreenB: { value: new THREE.Color(0x7db04f) },
      uCollar: { value: new THREE.Color(0x6ba544) },
      uSandTint: { value: new THREE.Color(0xf0e6cd) },
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aEdge;\nvarying float vEdge;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvEdge = aEdge;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        ${NOISE_GLSL}
        ${TURF_GLSL}
        uniform sampler2D uMask;
        uniform sampler2D uSand;
        uniform vec2 uMaskOrigin;
        uniform vec2 uMaskSize;
        uniform vec3 uFairwayA;
        uniform vec3 uFairwayB;
        uniform vec3 uGreenA;
        uniform vec3 uGreenB;
        uniform vec3 uCollar;
        uniform vec3 uSandTint;
        varying float vEdge;
        // p.x runs across the stripes. Widths drift from pass to pass, lines wander a little, and each
        // pass is cut slightly lighter or darker than the last.
        float mowStripe(vec2 p, float width) {
          float u = p.x / width;
          u += (golfNoise(vec2(u * 0.55, 3.7)) - 0.5) * 0.9 + (golfNoise(p * vec2(0.05, 0.11) + 19.0) - 0.5) * 0.45;
          float w = clamp(fwidth(u) * 2.2, 0.06, 1.0);
          float band = clamp(sin(u * 3.14159) / w, -1.0, 1.0);
          float pass = golfHash(vec2(floor(u), 7.0)) - 0.5;
          return 0.5 + (0.42 * band + 0.3 * pass * abs(band)) * (1.0 - smoothstep(0.5, 1.0, w));
        }`,
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        vec2 gp = vGolfPos.xz;
        vec4 mask = texture2D(uMask, (gp - uMaskOrigin) / uMaskSize);
        vec3 sd = (mask.rgb - 0.5) * ${(2 * MASK_RANGE).toFixed(1)};
        float px = max(length(fwidth(gp)), 0.02);
        float tufty = (golfNoise(gp * 5.3) - 0.5) * 0.22;
        vec3 shortDetail = turfDetail(uTurfShort, uShortMean, gp, 0.36);
        float tone = 0.9 + 0.2 * golfFbm(gp * 0.16);

        vec3 turf = roughTurf(gp);
        vec3 firstCut = mix(uFairwayB, uRoughLight, 0.7) * shortDetail;
        turf = mix(turf, firstCut, smoothstep(-px - 0.15, px + 0.15, sd.g + 1.1 + tufty * 1.6) * 0.8);
        float stripeF = mowStripe(vec2(dot(gp, vec2(0.94, 0.34)), dot(gp, vec2(-0.34, 0.94))), 2.3);
        vec3 fairway = mix(uFairwayB, uFairwayA, stripeF) * mix(vec3(1.0), shortDetail, 0.85);
        turf = mix(turf, fairway, smoothstep(-px, px, sd.g + tufty * 0.5));
        turf = mix(turf, uCollar * mix(vec3(1.0), shortDetail, 0.8), smoothstep(-px, px, sd.r + 0.95 + tufty * 0.35));
        float stripeG = mowStripe(vec2(dot(gp, vec2(0.5, 0.866)), dot(gp, vec2(-0.866, 0.5))), 1.15);
        vec3 green = mix(uGreenB, uGreenA, stripeG) * mix(vec3(1.0), shortDetail, 0.5);
        turf = mix(turf, green, smoothstep(-px * 0.7, px * 0.7, sd.r));
        turf *= tone;
        // Broad drifts of drier, yellower grass and lusher, cooler grass.
        float dry = smoothstep(0.34, 0.68, golfFbm(gp * 0.085 + 40.0));
        float lush = smoothstep(0.4, 0.72, golfFbm(gp * 0.21 + 71.0));
        turf *= mix(vec3(1.0), vec3(1.12, 1.03, 0.9), dry) * mix(vec3(1.0), vec3(0.86, 0.94, 0.9), lush);

        float lip = smoothstep(-0.45, -0.05, sd.b + tufty * 0.4);
        turf = mix(turf, uRoughDark * 0.85 * shortDetail, lip * 0.75);
        vec3 sandTex = texture2D(uSand, gp * 0.34).rgb;
        float sandLuma = dot(sandTex, vec3(0.299, 0.587, 0.114)) / 0.17;
        vec3 sand = uSandTint * mix(1.0, sandLuma, 0.28);
        sand *= 0.96 + 0.05 * sin((gp.x * 0.8 + gp.y * 0.6) * 15.0 + golfNoise(gp * 1.4) * 4.0) * (1.0 - smoothstep(0.02, 0.09, px));
        sand *= mix(0.6, 1.0, smoothstep(0.0, 0.5, sd.b));
        float inSand = smoothstep(-px * 0.6, px * 0.6, sd.b + tufty * 0.15);
        turf = mix(turf, sand, inSand);

        float fescue = (1.0 - smoothstep(0.3, 2.4, vEdge + tufty * 3.0)) * (1.0 - inSand);
        turf = mix(turf, turf * vec3(1.2, 1.06, 0.9), fescue * 0.6);
        turf *= mix(0.3, 1.0, mask.a);
        diffuseColor.rgb = turf;`,
      );
  };
  return mat;
}

function rowPositions(): number[] {
  const rows: number[] = [];
  let z = LAND_MIN_Z;
  while (z < LAND_MAX_Z) {
    rows.push(z);
    z += z < -70 ? 2 : z < -36 ? 1.3 : z < -12 ? 0.8 : 0.55;
  }
  rows.push(LAND_MAX_Z);
  return rows;
}

/** Course surface split into one chunk per stop so off-screen holes are culled. */
export function createTurf(layout: CourseLayout, assets: GolfAssets): THREE.Group {
  const group = new THREE.Group();
  const material = createTurfMaterial(layout, assets);
  const rows = rowPositions();
  const half = STOP_SPACING / 2;
  const lastX = layout.stopX(layout.stopCount - 1) + half;
  const hillRows = Array.from({ length: 41 }, (_, k) => HILLS_MIN_Z + ((LAND_MIN_Z - HILLS_MIN_Z) * k) / 40);
  const chunks: { from: number; to: number; step: number; rows: number[] }[] = [
    { from: layout.minX, to: layout.maxX, step: 5, rows: hillRows },
    { from: layout.minX, to: -half, step: 1.5, rows },
  ];
  for (let i = 0; i < layout.stopCount; i++) {
    chunks.push({ from: layout.stopX(i) - half, to: layout.stopX(i) + half, step: 0.55, rows });
  }
  chunks.push({ from: lastX, to: layout.maxX, step: 1.5, rows });

  for (const chunk of chunks) {
    const cols = Math.round((chunk.to - chunk.from) / chunk.step);
    const nx = cols + 1;
    const nz = chunk.rows.length;
    const position = new Float32Array(nx * nz * 3);
    const normal = new Float32Array(nx * nz * 3);
    const edge = new Float32Array(nx * nz);
    const e = 0.35;
    for (let j = 0; j < nz; j++) {
      const z = chunk.rows[j]!;
      for (let i = 0; i < nx; i++) {
        const x = chunk.from + ((chunk.to - chunk.from) * i) / cols;
        const k = j * nx + i;
        const d = layout.coastDistance(x, z);
        edge[k] = d;
        position[k * 3] = x;
        position[k * 3 + 2] = z;
        if (d < -3) {
          position[k * 3 + 1] = SEA_LEVEL - 3;
          normal[k * 3 + 1] = 1;
          continue;
        }
        position[k * 3 + 1] = layout.height(x, z);
        const gx = (layout.height(x + e, z) - layout.height(x - e, z)) / (2 * e);
        const gz = (layout.height(x, z + e) - layout.height(x, z - e)) / (2 * e);
        const len = Math.hypot(gx, 1, gz);
        normal[k * 3] = -gx / len;
        normal[k * 3 + 1] = 1 / len;
        normal[k * 3 + 2] = -gz / len;
      }
    }
    const index: number[] = [];
    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < cols; i++) {
        const a = j * nx + i;
        const b = a + 1;
        const c = a + nx;
        const d = c + 1;
        // The cliff mesh takes over past the edge.
        if (Math.max(edge[a]!, edge[b]!, edge[c]!, edge[d]!) < -0.6) continue;
        index.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
    geo.setAttribute("aEdge", new THREE.BufferAttribute(edge, 1));
    geo.setIndex(index);
    const mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true;
    mesh.userData.golfTerrain = true;
    group.add(mesh);
  }
  return group;
}

function createCliffMaterial(assets: GolfAssets): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    roughness: 0.92,
    metalness: 0,
    envMapIntensity: 0.7,
    normalMap: assets.textures.rockDarkNormal,
    normalScale: new THREE.Vector2(1.5, 1.5),
  });
  mat.onBeforeCompile = (shader) => {
    addWorldVaryings(shader);
    Object.assign(shader.uniforms, turfUniforms(assets), {
      uRockDark: { value: assets.textures.rockDark },
      uRockOchre: { value: assets.textures.rockOchre },
      uSand: { value: assets.textures.sand },
      uSandTint: { value: new THREE.Color(0xe6d6b2) },
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 aCliff;\nvarying vec2 vCliff;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCliff = aCliff;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        ${NOISE_GLSL}
        ${TURF_GLSL}
        uniform sampler2D uRockDark;
        uniform sampler2D uRockOchre;
        uniform sampler2D uSand;
        uniform vec3 uSandTint;
        // x: depth below the turf edge, y: cove amount
        varying vec2 vCliff;
        float golfRock = 1.0;`,
      )
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        vec2 gp = vGolfPos.xz;
        vec2 ruv = vNormalMapUv;
        float above = vGolfPos.y - (${SEA_LEVEL.toFixed(1)});
        float patchy = golfFbm(ruv * 1.7);
        vec3 dark = texture2D(uRockDark, ruv).rgb * 2.3;
        vec3 darkB = texture2D(uRockDark, ruv * 0.41 + 0.37).rgb * 2.3;
        dark = mix(dark, darkB, 0.45) * vec3(1.04, 1.0, 0.95);
        vec3 ochre = texture2D(uRockOchre, ruv * 0.8 + 0.2).rgb * vec3(1.05, 1.08, 1.05);
        float ochreAmount = smoothstep(0.38, 0.66, patchy) * smoothstep(1.2, 3.6, above) * 0.75;
        vec3 rock = mix(dark, ochre, ochreAmount);
        rock *= 0.7 + 0.6 * golfFbm(ruv * 4.3 + 7.0);
        float wet = 1.0 - smoothstep(0.35, 1.5, above + (patchy - 0.5) * 0.9);
        rock *= mix(1.0, 0.42, wet);

        float grassLine = 0.5 + (golfFbm(ruv * 2.6) - 0.35) * 2.6;
        float grassy = 1.0 - smoothstep(grassLine - 0.3, grassLine + 0.35, vCliff.x);
        float ledge = smoothstep(0.62, 0.85, vGolfNormal.y) * smoothstep(2.0, 3.2, above) * smoothstep(0.4, 0.55, patchy);
        grassy = max(grassy, ledge * 0.85);
        vec3 turf = roughTurf(gp) * mix(vec3(1.0), vec3(1.2, 1.06, 0.9), 0.6);
        vec3 col = mix(rock, turf, grassy);

        float sandLuma = dot(texture2D(uSand, gp * 0.34).rgb, vec3(0.299, 0.587, 0.114)) / 0.17;
        float beach = vCliff.y * (1.0 - smoothstep(0.9, 1.5, above + (patchy - 0.5) * 0.5)) * smoothstep(0.55, 0.8, vGolfNormal.y);
        vec3 sand = uSandTint * mix(1.0, sandLuma, 0.3) * mix(0.62, 1.0, smoothstep(0.15, 0.6, above));
        col = mix(col, sand, beach);
        golfRock = (1.0 - grassy) * (1.0 - beach);
        diffuseColor.rgb = col;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.38, wet * golfRock);",
      )
      .replace("#include <normal_fragment_maps>", THREE.ShaderChunk.normal_fragment_maps.replace("mapN.xy *= normalScale;", "mapN.xy *= normalScale * golfRock;"));
  };
  return mat;
}

/** Rock faces that hang from the turf edge down into the sea, never above the course. */
export function createCliffs(layout: CourseLayout, assets: GolfAssets): THREE.Group {
  const group = new THREE.Group();
  const material = createCliffMaterial(assets);
  const { coast } = layout;
  const rows = 26;
  const perChunk = 90;
  const ridge = (s: number, y: number) => 1 - Math.abs(valueNoise(s, y) * 2 - 1);

  for (let start = 0; start < coast.length - 1; start += perChunk) {
    const end = Math.min(coast.length - 1, start + perChunk);
    // One extra column each side keeps normals continuous between chunks.
    const lo = Math.max(0, start - 1);
    const hi = Math.min(coast.length - 1, end + 1);
    const cols = hi - lo + 1;
    const position: number[] = [];
    const uv: number[] = [];
    const cliff: number[] = [];
    for (let c = lo; c <= hi; c++) {
      const p = coast[c]!;
      const cove = layout.isCove(p.x, p.z);
      const top = layout.height(p.x, p.z);
      const drop = top - (SEA_LEVEL - 1.6);
      let down = 0;
      let lastX = p.x;
      let lastY = top;
      let lastZ = p.z;
      for (let r = 0; r <= rows; r++) {
        let out: number;
        let y: number;
        if (r <= 3) {
          out = -1.5 + r * 0.5;
          y = layout.height(p.x + p.nx * out, p.z + p.nz * out) + 0.02;
        } else {
          const t = (r - 3) / (rows - 3);
          const depth = t ** 1.15 * drop;
          const grow = smoothstep(0, 0.35, t);
          const buttress = ridge(p.s * 0.16, depth * 0.05 + 3) * 2.3 + ridge(p.s * 0.47, depth * 0.16) * 0.95;
          const crag = (fbm(p.s * 0.9, depth * 0.95, 3) - 0.5) * 1.5;
          const step = smoothstep(0.35, 0.5, fbm(p.s * 0.07 + 9, depth * 0.42, 2)) * 0.7;
          out = 0.12 + depth * 0.2 + (buttress - 1.1 + crag + step) * grow;
          out += smoothstep(0.72, 1, t) * (1.2 + ridge(p.s * 0.21, 8) * 2.2);
          y = top - depth;
          if (cove > 0) {
            const shelf = smoothstep(0.62, 1, t);
            out += shelf * cove * 5.5;
            y += shelf * cove * (1 - shelf) * 1.4 + shelf * cove * 0.5;
          }
        }
        const x = p.x + p.nx * out;
        const z = p.z + p.nz * out;
        down += Math.hypot(x - lastX, y - lastY, z - lastZ);
        lastX = x;
        lastY = y;
        lastZ = z;
        position.push(x, y, z);
        uv.push(p.s * 0.17, down * 0.17);
        cliff.push(r <= 3 ? 0 : top - y, cove);
      }
    }
    const index: number[] = [];
    const stride = rows + 1;
    for (let c = 0; c < cols - 1; c++) {
      for (let r = 0; r < rows; r++) {
        const a = c * stride + r;
        index.push(a, a + 1, a + stride, a + 1, a + stride + 1, a + stride);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute("aCliff", new THREE.Float32BufferAttribute(cliff, 2));
    geo.setIndex(index);
    geo.computeVertexNormals();
    const first = (start - lo) * rows * 6;
    geo.setDrawRange(first, (end - start) * rows * 6);
    const mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.userData.golfTerrain = true;
    group.add(mesh);
  }
  return group;
}
