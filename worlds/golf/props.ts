import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { mulberry32 } from "../shared/stop-kit.js";
import type { GolfAssets } from "./asset-store.js";
import { SEA_LEVEL, STOP_SPACING } from "./constants.js";
import { fbm, type CourseLayout } from "./course-layout.js";
import type { RockFootprint } from "./ocean.js";
import { NOISE_GLSL, addWorldVaryings } from "./shader-chunks.js";

type Rng = () => number;

/** Offset along the coast, distance out, rock count and size. Kept clear of the water behind chart labels. */
const OFFSHORE_REEFS = [
  [-25, 54, 6, 2.5],
  [33, 66, 7, 3],
  [15, 118, 4, 3.6],
] as const;

const UP = new THREE.Vector3(0, 1, 0);

function createRockMaterial(assets: GolfAssets): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, envMapIntensity: 0.7 });
  mat.onBeforeCompile = (shader) => {
    addWorldVaryings(shader);
    shader.uniforms.uRock = { value: assets.textures.rockDark };
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${NOISE_GLSL}\nuniform sampler2D uRock;`)
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        vec3 w = pow(abs(normalize(vGolfNormal)), vec3(4.0));
        w /= w.x + w.y + w.z;
        vec3 q = vGolfPos * 0.36;
        vec3 rock = texture2D(uRock, q.zy).rgb * w.x + texture2D(uRock, q.xz).rgb * w.y + texture2D(uRock, q.xy).rgb * w.z;
        float above = vGolfPos.y - (${SEA_LEVEL.toFixed(1)});
        float wet = 1.0 - smoothstep(0.25, 1.1, above + golfNoise(vGolfPos.xz * 1.3) * 0.5 - 0.2);
        rock *= 1.75 * (0.72 + 0.5 * golfFbm(vGolfPos.xz * 0.9 + vGolfPos.y));
        rock = mix(rock, rock * vec3(1.25, 1.16, 1.0), smoothstep(0.5, 0.9, vGolfNormal.y) * (1.0 - wet));
        diffuseColor.rgb = rock * mix(1.0, 0.45, wet);`,
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.35, wet);");
  };
  return mat;
}

/** Boulders and low reefs along the waterline. Footprints feed the surf in the ocean shader. */
export function createShoreRocks(layout: CourseLayout, assets: GolfAssets): { group: THREE.Group; footprints: RockFootprint[] } {
  const rng = mulberry32(4021);
  const material = createRockMaterial(assets);
  const group = new THREE.Group();
  const footprints: RockFootprint[] = [];
  const buckets = new Map<number, THREE.Matrix4[]>();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const place = (x: number, z: number, size: number, flat: number) => {
    euler.set((rng() - 0.5) * 0.7, rng() * Math.PI * 2, (rng() - 0.5) * 0.7);
    const sx = size * (0.9 + rng() * 0.7);
    const sz = size * (0.8 + rng() * 0.6);
    const sy = size * flat;
    const y = SEA_LEVEL + sy * (rng() * 0.3 - 0.1);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), quat.setFromEuler(euler), new THREE.Vector3(sx, sy, sz));
    const key = Math.round(x / STOP_SPACING);
    const list = buckets.get(key) ?? [];
    list.push(m);
    buckets.set(key, list);
    footprints.push({ x, z, r: Math.max(sx, sz) * 0.72 });
  };

  for (let i = 4; i < layout.coast.length - 4; i++) {
    const p = layout.coast[i]!;
    if (p.x < -60 || p.x > layout.maxX - 68) continue;
    if (layout.isCove(p.x, p.z) > 0.2) continue;
    // Headlands collect more rock than bays.
    const ahead = layout.coast[Math.min(layout.coast.length - 1, i + 6)]!;
    const behind = layout.coast[Math.max(0, i - 6)]!;
    const convex = (ahead.nx - behind.nx) * (ahead.x - behind.x) + (ahead.nz - behind.nz) * (ahead.z - behind.z) > 0;
    if (rng() < (convex ? 0.3 : 0.14)) {
      const out = 2.6 + rng() * 3.2;
      place(p.x + p.nx * out, p.z + p.nz * out, 0.7 + rng() * 1.3, 0.5 + rng() * 0.45);
    }
    if (convex && rng() < 0.1) {
      const out = 7 + rng() * 8;
      const cx = p.x + p.nx * out;
      const cz = p.z + p.nz * out;
      const n = 2 + Math.floor(rng() * 3);
      for (let k = 0; k < n; k++) {
        place(cx + (rng() - 0.5) * 5, cz + (rng() - 0.5) * 3, 0.9 + rng() * 1.7, 0.35 + rng() * 0.35);
      }
    }
  }

  // Reefs far enough out to show over the turf from the chart cameras.
  for (let i = 0; i < layout.stopCount; i++) {
    for (const [dx, z, count, size] of OFFSHORE_REEFS) {
      const cx = layout.stopX(i) + dx + (rng() - 0.5) * 8;
      const cz = z + (rng() - 0.5) * 16;
      const trend = (rng() - 0.5) * 1.6;
      for (let k = 0; k < count; k++) {
        const t = (rng() + rng() - 1) * size * 2.6;
        const scale = k === 0 ? 1.5 : 0.35 + rng() ** 2 * 0.9;
        place(cx + t, cz + t * trend + (rng() - 0.5) * size * 2.4, size * scale, 0.35 + rng() * 0.45);
      }
    }
  }

  for (const matrices of buckets.values()) {
    const mesh = new THREE.InstancedMesh(assets.boulder, material, matrices.length);
    matrices.forEach((m, k) => mesh.setMatrixAt(k, m));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return { group, footprints };
}

/** Cards are lit by the canopy's shape, not by which way each card happens to face. */
function useCanopyNormals(material: THREE.MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      THREE.ShaderChunk.normal_fragment_begin.replace(
        "float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;",
        "float faceDirection = 1.0;",
      ).replace("normal *= faceDirection;", ""),
    );
  };
}

interface CypressGeometry {
  wood: THREE.BufferGeometry;
  foliage: THREE.BufferGeometry;
}

/** Wind-shaped coastal cypress, one unit tall: bare leaning trunk, long limbs, flat foliage pads. */
function buildCypress(style: "umbrella" | "tall", rng: Rng): CypressGeometry {
  const wood = { position: [] as number[], normal: [] as number[], uv: [] as number[], index: [] as number[] };
  const leaf = { position: [] as number[], normal: [] as number[], uv: [] as number[], color: [] as number[], index: [] as number[] };

  const tube = (curve: THREE.Curve<THREE.Vector3>, r0: number, r1: number, segments: number) => {
    const radial = 7;
    const frames = curve.computeFrenetFrames(segments);
    const base = wood.position.length / 3;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const c = curve.getPointAt(t);
      const r = r0 + (r1 - r0) * t ** 0.8;
      for (let k = 0; k <= radial; k++) {
        const a = (k / radial) * Math.PI * 2;
        const n = frames.normals[i]!.clone().multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i]!, Math.sin(a));
        const gnarl = 1 + (rng() - 0.5) * 0.18;
        wood.position.push(c.x + n.x * r * gnarl, c.y + n.y * r * gnarl, c.z + n.z * r * gnarl);
        wood.normal.push(n.x, n.y, n.z);
        wood.uv.push((k / radial) * 2, t * 7);
        if (i < segments && k < radial) {
          const a0 = base + i * (radial + 1) + k;
          const b0 = a0 + radial + 1;
          wood.index.push(a0, a0 + 1, b0, b0, a0 + 1, b0 + 1);
        }
      }
    }
  };

  const ax = new THREE.Vector3();
  const ay = new THREE.Vector3();
  const facing = new THREE.Vector3();
  const pad = (center: THREE.Vector3, rx: number, ry: number, cards: number) => {
    for (let i = 0; i < cards; i++) {
      const a = rng() * Math.PI * 2;
      const rad = Math.sqrt(rng());
      const local = new THREE.Vector3(Math.cos(a) * rad * rx, (rng() * 1.5 - 0.6) * ry * (1 - rad * 0.55), Math.sin(a) * rad * rx);
      const size = rx * (0.42 + rng() * 0.3);
      facing.set(rng() - 0.5, 0.25 + rng() * 0.9, rng() - 0.5).normalize();
      if (rng() < 0.45) facing.y *= 0.15;
      facing.normalize();
      ax.crossVectors(facing, Math.abs(facing.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize();
      ay.crossVectors(ax, facing).normalize();
      const spin = rng() * 0.9 - 0.45;
      const cx = ax.clone().multiplyScalar(Math.cos(spin)).addScaledVector(ay, Math.sin(spin));
      const cy = ay.clone().multiplyScalar(Math.cos(spin)).addScaledVector(ax, -Math.sin(spin));
      const base = leaf.position.length / 3;
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
        const corner = local.clone().addScaledVector(cx, (u - 0.5) * size * 1.5).addScaledVector(cy, (v - 0.5) * size * 1.15);
        leaf.position.push(center.x + corner.x, center.y + corner.y, center.z + corner.z);
        const n = new THREE.Vector3(corner.x / rx, corner.y / ry * 0.8 + 0.55, corner.z / rx).normalize();
        leaf.normal.push(n.x, n.y, n.z);
        leaf.uv.push(u, v);
        const depth = Math.max(0, Math.min(1, corner.y / ry * 0.5 + 0.55));
        const shade = 0.42 + 0.62 * depth;
        leaf.color.push(shade * 0.96, shade, shade * 0.9);
      }
      leaf.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  };

  const lean = style === "umbrella" ? 0.2 : 0.06;
  const trunkTop = style === "umbrella" ? 0.66 : 0.9;
  const trunk = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.04, 0),
    new THREE.Vector3(lean * 0.25, trunkTop * 0.3, 0.015),
    new THREE.Vector3(lean * 0.62, trunkTop * 0.65, -0.02),
    new THREE.Vector3(lean, trunkTop, 0),
  ]);
  tube(trunk, 0.042, 0.012, 12);

  const limbs = style === "umbrella" ? 11 : 17;
  for (let i = 0; i < limbs; i++) {
    const t = (i + 0.5) / limbs;
    const startT = style === "umbrella" ? 0.52 + t * 0.44 : 0.3 + t * 0.68;
    const start = trunk.getPointAt(startT);
    const a = i * 2.39996 + rng() * 0.5;
    const reach = style === "umbrella" ? (0.2 + rng() * 0.2) * (1.12 - t * 0.5) : (0.3 - t * 0.2) * (0.75 + rng() * 0.5);
    const rise = style === "umbrella" ? 0.1 + rng() * 0.1 : 0.02 + rng() * 0.05;
    const wind = style === "umbrella" ? 0.09 : 0.02;
    const end = new THREE.Vector3(start.x + Math.cos(a) * reach + wind, start.y + rise, start.z + Math.sin(a) * reach);
    const mid = start.clone().lerp(end, 0.5);
    mid.y -= rise * 0.15;
    tube(new THREE.CatmullRomCurve3([start, mid, end]), 0.013 * (1.2 - t * 0.5), 0.004, 5);
    const size = (style === "umbrella" ? 0.15 : 0.135 - t * 0.045) * (0.85 + rng() * 0.35);
    pad(end.clone().add(new THREE.Vector3(0, size * 0.12, 0)), size, size * 0.42, 40);
    pad(mid.clone().lerp(end, 0.45).add(new THREE.Vector3(0, size * 0.2, 0)), size * 0.75, size * 0.34, 22);
  }
  const crown = trunk.getPointAt(1);
  pad(crown.clone().add(new THREE.Vector3(0, 0.05, 0)), style === "umbrella" ? 0.19 : 0.085, 0.075, 46);

  const build = (src: { position: number[]; normal: number[]; uv: number[]; index: number[]; color?: number[] }) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(src.position, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(src.normal, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(src.uv, 2));
    if (src.color) geo.setAttribute("color", new THREE.Float32BufferAttribute(src.color, 3));
    geo.setIndex(src.index);
    return geo;
  };
  return { wood: build(wood), foliage: build(leaf) };
}

export function createCypresses(layout: CourseLayout, assets: GolfAssets): THREE.Group {
  const group = new THREE.Group();
  const bark = new THREE.MeshStandardMaterial({ map: assets.textures.bark, color: new THREE.Color(2, 1.85, 1.7), roughness: 0.95, metalness: 0 });
  const foliage = new THREE.MeshStandardMaterial({
    map: assets.textures.cypressSpray,
    color: new THREE.Color(1.25, 1.5, 1.15),
    vertexColors: true,
    alphaTest: 0.38,
    alphaToCoverage: true,
    side: THREE.DoubleSide,
    roughness: 0.95,
    metalness: 0,
    envMapIntensity: 0.6,
  });
  useCanopyNormals(foliage);
  const shapes = {
    umbrella: buildCypress("umbrella", mulberry32(77)),
    tall: buildCypress("tall", mulberry32(31)),
  };
  const plant = (x: number, z: number, height: number, style: "umbrella" | "tall", turn: number) => {
    const tree = new THREE.Group();
    for (const [geo, mat] of [[shapes[style].wood, bark], [shapes[style].foliage, foliage]] as const) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.golfTree = true;
      tree.add(mesh);
    }
    tree.position.set(x, layout.height(x, z) - 0.1, z);
    tree.rotation.y = turn;
    tree.scale.setScalar(height);
    group.add(tree);
  };
  layout.plans.forEach((plan, i) => {
    plan.cypress.forEach((tree, k) => plant(layout.stopX(i) + tree.at[0], tree.at[1], tree.height, tree.style, i * 1.7 + k));
  });
  // Groves on the capes beyond the first and last holes.
  const rng = mulberry32(9);
  const lastX = layout.stopX(layout.stopCount - 1);
  for (const side of [-1, 1]) {
    for (let k = 0; k < 9; k++) {
      const x = (side < 0 ? 0 : lastX) + side * (44 + rng() * 44);
      const z = -14 + rng() * 20;
      if (layout.coastDistance(x, z) < 4) continue;
      plant(x, z, 7 + rng() * 4, rng() < 0.5 ? "umbrella" : "tall", rng() * 6.28);
    }
  }
  return group;
}

/**
 * Grove tree, one unit tall: short trunk and a crown of overlapping leafy lumps. The crown is solid, so
 * a wood costs little to draw; a few leaf cards break up its outline.
 */
function buildGroveTree(rng: Rng, lumps: number, cards: number, facets = 2): { solid: THREE.BufferGeometry; leaves: THREE.BufferGeometry | null } {
  const solid = { position: [] as number[], normal: [] as number[], color: [] as number[] };
  const leaf = { position: [] as number[], normal: [] as number[], uv: [] as number[], color: [] as number[], index: [] as number[] };
  const trunk = new THREE.CylinderGeometry(0.016, 0.034, 0.5, 6, 1, true).toNonIndexed();
  trunk.translate(0, 0.2, 0);
  for (let i = 0; i < trunk.attributes.position!.count; i++) {
    solid.position.push(trunk.attributes.position!.getX(i), trunk.attributes.position!.getY(i), trunk.attributes.position!.getZ(i));
    solid.normal.push(trunk.attributes.normal!.getX(i), trunk.attributes.normal!.getY(i), trunk.attributes.normal!.getZ(i));
    solid.color.push(0, 0, 0);
  }
  const ball = new THREE.IcosahedronGeometry(1, facets);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const middle = new THREE.Vector3(0, 0.58, 0);
  for (let l = 0; l < lumps; l++) {
    const t = lumps === 1 ? 0.5 : l / (lumps - 1);
    const a = l * 2.39996 + rng() * 0.8;
    const spread = 0.17 * Math.sin(Math.PI * (0.18 + t * 0.78));
    const centre = new THREE.Vector3(Math.cos(a) * spread, 0.36 + t * 0.48, Math.sin(a) * spread);
    const rx = (0.2 - 0.09 * t) * (0.85 + rng() * 0.35);
    const ry = rx * 0.78;
    const seed = rng() * 50;
    for (let i = 0; i < ball.attributes.position!.count; i++) {
      v.fromBufferAttribute(ball.attributes.position!, i);
      const bump = 1 + (fbm(v.x * 2.4 + v.y * 1.7 + seed, v.z * 2.4 - v.y * 1.3, 2) - 0.5) * 0.9;
      n.copy(v);
      v.set(centre.x + v.x * rx * bump, centre.y + v.y * ry * bump, centre.z + v.z * rx * bump);
      solid.position.push(v.x, v.y, v.z);
      n.multiplyScalar(0.7).addScaledVector(v.clone().sub(middle).normalize(), 0.6).normalize();
      solid.normal.push(n.x, n.y, n.z);
      const shade = 0.5 + 0.5 * THREE.MathUtils.clamp((v.y - centre.y) / ry * 0.5 + 0.5, 0, 1);
      solid.color.push(shade, 1, 0);
    }
    for (let c = 0; c < cards / lumps; c++) {
      const u = rng() * 2 - 0.75;
      const b = rng() * Math.PI * 2;
      const ring = Math.sqrt(Math.max(0, 1 - Math.min(1, Math.abs(u)) ** 2));
      const out = new THREE.Vector3(Math.cos(b) * ring, Math.min(1, u), Math.sin(b) * ring).normalize();
      const at = new THREE.Vector3(centre.x + out.x * rx * 1.04, centre.y + out.y * ry * 1.04, centre.z + out.z * rx * 1.04);
      // Sprays lie roughly on the crown, lifting off it at odd angles.
      const facing = new THREE.Vector3(rng() - 0.5, rng() * 0.7, rng() - 0.5).multiplyScalar(1.3).add(out).normalize();
      const ax = new THREE.Vector3().crossVectors(facing, UP).normalize();
      const ay = new THREE.Vector3().crossVectors(ax, facing).normalize();
      const size = rx * (0.5 + rng() * 0.4);
      const base = leaf.position.length / 3;
      for (const [cu, cv] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
        v.copy(at).addScaledVector(ax, (cu - 0.5) * size * 1.5).addScaledVector(ay, (cv - 0.5) * size * 1.15);
        leaf.position.push(v.x, v.y, v.z);
        n.copy(out).multiplyScalar(0.8).add(UP.clone().multiplyScalar(0.45)).normalize();
        leaf.normal.push(n.x, n.y, n.z);
        leaf.uv.push(cu, cv);
        const shade = 0.62 + 0.38 * THREE.MathUtils.clamp(out.y * 0.5 + 0.5, 0, 1);
        leaf.color.push(shade, shade, shade);
      }
      leaf.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  let solidGeo = new THREE.BufferGeometry();
  solidGeo.setAttribute("position", new THREE.Float32BufferAttribute(solid.position, 3));
  solidGeo.setAttribute("normal", new THREE.Float32BufferAttribute(solid.normal, 3));
  solidGeo.setAttribute("aCrown", new THREE.Float32BufferAttribute(solid.color, 3));
  solidGeo = mergeVertices(solidGeo);
  if (!leaf.index.length) return { solid: solidGeo, leaves: null };
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute("position", new THREE.Float32BufferAttribute(leaf.position, 3));
  leaves.setAttribute("normal", new THREE.Float32BufferAttribute(leaf.normal, 3));
  leaves.setAttribute("uv", new THREE.Float32BufferAttribute(leaf.uv, 2));
  leaves.setAttribute("color", new THREE.Float32BufferAttribute(leaf.color, 3));
  leaves.setIndex(leaf.index);
  return { solid: solidGeo, leaves };
}

const CROWN_NOISE_SIZE = 32;

/** Value noise in 3D, so foliage does not streak along any face of a crown. */
const CROWN_NOISE_GLSL = /* glsl */ `
uniform sampler3D uCrownNoise;
float crownNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return texture(uCrownNoise, (i + f + 0.5) / ${CROWN_NOISE_SIZE}.0).r;
}`;

function createCrownNoise(): THREE.Data3DTexture {
  const rng = mulberry32(3301);
  const size = CROWN_NOISE_SIZE;
  const texture = new THREE.Data3DTexture(Uint8Array.from({ length: size ** 3 }, () => rng() * 256), size, size, size);
  texture.format = THREE.RedFormat;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

/** Trunk and crown in one material: bark below, mottled foliage above. */
function createGroveMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, envMapIntensity: 0.6, alphaToCoverage: true });
  const noise = createCrownNoise();
  mat.addEventListener("dispose", () => noise.dispose());
  mat.onBeforeCompile = (shader) => {
    addWorldVaryings(shader);
    shader.uniforms.uCrownNoise = { value: noise };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aCrown;\nvarying vec2 vCrown;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCrown = aCrown.xy;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${NOISE_GLSL}\nvarying vec2 vCrown;\n${CROWN_NOISE_GLSL}`)
      .replace(
        "#include <color_fragment>",
        /* glsl */ `
        // Leaf clusters, fading to an even tone with distance so far woods do not shimmer.
        vec3 q = vGolfPos * 3.4;
        float leafPx = max(length(fwidth(q)), 0.001);
        float near = 1.0 - smoothstep(0.4, 1.7, leafPx);
        float clusters = 0.5;
        float relief = 0.0;
        if (near > 0.0 && vCrown.y > 0.5) {
          float sprigs = crownNoise(q * 3.3 + 4.1);
          clusters = crownNoise(q) * 0.5 + sprigs * 0.5;
          // Gaps between leaf clusters open up where the crown turns away, so its outline is ragged.
          float rim = abs(dot(normalize(vNormal), normalize(vViewPosition))) - (clusters - 0.3) * 1.25 * near;
          diffuseColor.a = smoothstep(-0.04, 0.04, rim);
          if (diffuseColor.a < 0.1) discard;
          // Clusters shade whatever lies behind them, seen from the sun.
          relief = (sprigs - crownNoise(q * 3.3 + 4.1 + vec3(0.33, 0.44, -0.37))) * near;
        }
        vec3 crown = mix(vec3(0.016, 0.036, 0.012), vec3(0.14, 0.205, 0.058), smoothstep(0.28, 0.74, mix(0.5, clusters, near)));
        crown *= 1.0 + clamp(relief * 1.3, -0.6, 0.9);
        #ifdef USE_COLOR
          crown *= vColor;
        #endif
        diffuseColor.rgb = mix(vec3(0.105, 0.078, 0.056), crown * vCrown.x * 1.25, step(0.5, vCrown.y));`,
      );
  };
  return mat;
}

/** Woods beside the fairways and on the hills behind the course. */
export function createGroves(layout: CourseLayout, assets: GolfAssets): THREE.Group {
  const group = new THREE.Group();
  const solidMat = createGroveMaterial();
  const leafMat = new THREE.MeshStandardMaterial({
    map: assets.textures.cypressSpray,
    color: new THREE.Color(0.98, 1.2, 0.86),
    vertexColors: true,
    alphaTest: 0.38,
    alphaToCoverage: true,
    side: THREE.DoubleSide,
    roughness: 0.95,
    metalness: 0,
    envMapIntensity: 0.6,
  });
  useCanopyNormals(leafMat);
  const nearShapes = [buildGroveTree(mulberry32(53), 7, 112), buildGroveTree(mulberry32(88), 6, 96), buildGroveTree(mulberry32(12), 8, 120)];
  const midShapes = [buildGroveTree(mulberry32(35), 6, 42, 1), buildGroveTree(mulberry32(71), 7, 49, 1)];
  const hillShapes = [buildGroveTree(mulberry32(64), 3, 0, 1), buildGroveTree(mulberry32(21), 3, 0, 1)];
  const rng = mulberry32(417);
  const buckets = new Map<string, { shape: ReturnType<typeof buildGroveTree>; near: boolean; matrices: THREE.Matrix4[]; tints: THREE.Color[] }>();
  // Nearest first, and before the turf, so hidden foliage and hidden ground are never shaded.
  for (const tree of [...layout.groves].sort((a, b) => b.z - a.z)) {
    const tier = tree.distant ? "hill" : tree.z < -40 ? "mid" : "near";
    const options = { near: nearShapes, mid: midShapes, hill: hillShapes }[tier];
    const pick = Math.floor(rng() * options.length);
    const key = `${tier}:${Math.round(tree.x / STOP_SPACING)}:${pick}`;
    const bucket = buckets.get(key) ?? { shape: options[pick]!, near: !tree.distant, matrices: [], tints: [] };
    buckets.set(key, bucket);
    const width = tree.height * (1.1 + rng() * 0.45);
    bucket.matrices.push(
      new THREE.Matrix4().compose(
        new THREE.Vector3(tree.x, layout.height(tree.x, tree.z) - 0.15, tree.z),
        new THREE.Quaternion().setFromAxisAngle(UP, rng() * Math.PI * 2),
        new THREE.Vector3(width, tree.height, width),
      ),
    );
    const light = 0.8 + rng() * 0.45;
    bucket.tints.push(new THREE.Color(light * (0.9 + rng() * 0.35), light, light * (0.7 + rng() * 0.3)));
  }
  for (const { shape, near, matrices, tints } of buckets.values()) {
    for (const [geo, mat] of [[shape.solid, solidMat], [shape.leaves, leafMat]] as const) {
      if (!geo) continue;
      const mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
      matrices.forEach((m, k) => {
        mesh.setMatrixAt(k, m);
        mesh.setColorAt(k, tints[k]!);
      });
      // The turf mask carries their shadows, so the woods stay out of the shadow pass.
      mesh.receiveShadow = near;
      // Leaf cards go last, so the solid crowns hide most of them before they are shaded.
      mesh.renderOrder = mat === leafMat ? 1 : near ? -2 : -1;
      mesh.userData.golfTree = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
  }
  return group;
}

/** Long fescue along the cliff edge and in the rough beside inland fairways. */
export function createFescue(layout: CourseLayout, assets: GolfAssets): THREE.Group {
  const group = new THREE.Group();
  const geo = new THREE.BufferGeometry();
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI;
    const dx = Math.cos(a) * 0.5;
    const dz = Math.sin(a) * 0.5;
    const base = k * 4;
    position.push(-dx, 0, -dz, dx, 0, dz, dx, 1, dz, -dx, 1, -dz);
    for (let n = 0; n < 4; n++) normal.push(0, 1, 0);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  geo.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  const material = new THREE.MeshStandardMaterial({
    map: assets.textures.fescue,
    color: 0x8fae70,
    alphaTest: 0.3,
    alphaToCoverage: true,
    side: THREE.DoubleSide,
    roughness: 1,
    metalness: 0,
    envMapIntensity: 0.7,
  });
  useCanopyNormals(material);

  const rng = mulberry32(551);
  const buckets = new Map<number, THREE.Matrix4[]>();
  const place = (x: number, z: number, size: number) => {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, layout.height(x, z) - 0.04, z),
      new THREE.Quaternion().setFromAxisAngle(UP, rng() * Math.PI),
      new THREE.Vector3(size * (0.9 + rng() * 0.5), size, size * (0.9 + rng() * 0.5)),
    );
    const key = Math.round(x / STOP_SPACING);
    const list = buckets.get(key) ?? [];
    list.push(m);
    buckets.set(key, list);
  };
  for (const p of layout.coast) {
    if (p.x < -50 || p.x > layout.maxX - 78) continue;
    const density = Math.round(Math.max(0, fbm(p.s * 0.21, 5, 2) - 0.34) * 24);
    for (let k = 0; k < density; k++) {
      const inland = 0.05 + rng() ** 1.5 * 2.6;
      const along = (rng() - 0.5) * 0.9;
      const x = p.x - p.nx * inland - p.nz * along;
      const z = p.z - p.nz * inland + p.nx * along;
      const turf = layout.turfDistances(x, z);
      if (turf.bunker > -0.2 || turf.green > -1.2 || layout.coastDistance(x, z) < 0) continue;
      place(x, z, (0.18 + rng() * 0.24) * (1 - inland * 0.16));
    }
  }
  layout.plans.forEach((plan, i) => {
    if (!plan.woods) return;
    for (let k = 0; k < 2600; k++) {
      const x = layout.stopX(i) + (rng() - 0.5) * 60;
      const z = -7 - rng() ** 1.3 * 52;
      const turf = layout.turfDistances(x, z);
      if (turf.fairway > -2 || turf.green > -2.2 || turf.bunker > -0.25) continue;
      if (fbm(x * 0.16 + 20, z * 0.16, 2) < 0.52) continue;
      place(x, z, 0.3 + rng() * 0.4);
    }
  });
  for (const matrices of buckets.values()) {
    const mesh = new THREE.InstancedMesh(geo, material, matrices.length);
    matrices.forEach((m, k) => mesh.setMatrixAt(k, m));
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}

export interface Flags {
  group: THREE.Group;
  setTime(seconds: number): void;
}

/** Short enough that the cloth flies against the water, below the chart HUD. */
const FLAG_HEIGHT = 2.6;

/** Flagsticks with plain cloth, cups and a pair of tee markers per hole. */
export function createFlags(layout: CourseLayout): Flags {
  const group = new THREE.Group();
  const uniforms = { uTime: { value: 0 } };
  const poleGeo = new THREE.CylinderGeometry(0.02, 0.026, FLAG_HEIGHT, 10);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xf6f4ea, roughness: 0.4, metalness: 0 });
  const clothGeo = new THREE.PlaneGeometry(0.84, 0.54, 16, 6);
  clothGeo.translate(0.42, 0, 0);
  const cupGeo = new THREE.CircleGeometry(0.11, 24);
  cupGeo.rotateX(-Math.PI / 2);
  const cupMat = new THREE.MeshStandardMaterial({ color: 0x14180f, roughness: 1 });
  const clothMat = new THREE.MeshStandardMaterial({ color: 0xf7c62f, roughness: 0.75, metalness: 0, side: THREE.DoubleSide });
  clothMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace(
        "#include <beginnormal_vertex>",
        /* glsl */ `
        float flagPhase = position.x * 5.2 - uTime * 5.4 + modelMatrix[3].x;
        float flagAmp = 0.11 * smoothstep(0.0, 0.5, position.x);
        vec3 objectNormal = normalize(vec3(-flagAmp * 5.2 * cos(flagPhase), 0.0, 1.0));`,
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `vec3 transformed = position;
        transformed.z += sin(flagPhase) * flagAmp;
        transformed.y -= position.x * position.x * 0.07;`,
      );
  };
  const markerGeo = new THREE.SphereGeometry(0.13, 20, 14);
  const markerMat = new THREE.MeshStandardMaterial({ color: 0xf5f1e6, roughness: 0.35 });
  layout.plans.forEach((plan, i) => {
    const x = layout.stopX(i) + plan.flag[0];
    const z = plan.flag[1];
    const y = layout.height(x, z);
    const flag = new THREE.Group();
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = FLAG_HEIGHT / 2;
    pole.castShadow = true;
    const cloth = new THREE.Mesh(clothGeo, clothMat);
    cloth.position.y = FLAG_HEIGHT - 0.3;
    cloth.castShadow = true;
    const cup = new THREE.Mesh(cupGeo, cupMat);
    cup.position.y = 0.015;
    flag.add(pole, cloth, cup);
    flag.position.set(x, y, z);
    const look = plan.chartLook ?? [0, 1];
    flag.rotation.y = Math.PI - 0.35 + Math.atan2(look[0], look[1]);
    group.add(flag);

    const tee = plan.tee ?? plan.fairway[Math.min(1, plan.fairway.length - 1)]!;
    for (const side of [-1, 1]) {
      const mx = layout.stopX(i) + tee[0] + side * 1.5;
      const marker = new THREE.Mesh(markerGeo, markerMat);
      marker.position.set(mx, layout.height(mx, tee[1]) + 0.1, tee[1]);
      marker.castShadow = true;
      group.add(marker);
    }
  });
  return { group, setTime: (seconds) => void (uniforms.uTime.value = seconds) };
}
