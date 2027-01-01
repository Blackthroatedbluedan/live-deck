import * as THREE from "three";
import skySpec from "./coastal-sky.json";
import { drawCoastalSkyGradient } from "./sky-colors.js";

export const GOLF_FAIRWAY_GRASS = 0x52b86a;

export interface WindUniforms {
  uTime: { value: number };
}

export function createWindUniforms(): WindUniforms {
  return { uTime: { value: 0 } };
}

function addWindSway(
  mat: THREE.MeshStandardMaterial,
  wind: WindUniforms,
  amp = 0.12,
  freq = 2.2,
): THREE.MeshStandardMaterial {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = wind.uTime;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      `#include <common>
      uniform float uWindTime;`,
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      float windH = max(0.0, transformed.y);
      float wobble = sin(uWindTime * ${freq.toFixed(1)} + position.x * 2.5 + position.z * 1.8) * ${amp.toFixed(3)};
      transformed.x += wobble * windH;
      transformed.z += cos(uWindTime * ${(freq * 0.9).toFixed(1)} + position.y) * wobble * 0.65 * windH;`,
    );
  };
  mat.customProgramCacheKey = () => `wind-${amp}`;
  return mat;
}

function canvasTex(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, w = 256, h = 256) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createFairwayTextures() {
  const noise = (ctx: CanvasRenderingContext2D, w: number, h: number, base: string, alt: string) => {
    for (let y = 0; y < h; y += 4) {
      for (let x = 0; x < w; x += 4) {
        const n = Math.sin(x * 0.08) * Math.cos(y * 0.11) + Math.random() * 0.15;
        ctx.fillStyle = n > 0 ? alt : base;
        ctx.fillRect(x, y, 4, 4);
      }
    }
  };
  const fairA = canvasTex((ctx, w, h) => noise(ctx, w, h, "#4faa62", "#5ec078"));
  fairA.repeat.set(6, 6);
  const fairB = canvasTex((ctx, w, h) => noise(ctx, w, h, "#56b86e", "#48a058"));
  fairB.repeat.set(6, 6);
  const fringe = canvasTex((ctx, w, h) => noise(ctx, w, h, "#3d8f52", "#469958"));
  fringe.repeat.set(5, 5);
  const rough = canvasTex((ctx, w, h) => noise(ctx, w, h, "#2f6f3a", "#3a7a42"));
  rough.repeat.set(4, 4);
  const sand = canvasTex((ctx, w, h) => {
    ctx.fillStyle = "#e8d4a8";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4000; i++) {
      const g = 180 + Math.random() * 50;
      ctx.fillStyle = `rgb(${g},${g - 20},${g - 55})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 1, 1);
    }
    ctx.strokeStyle = "rgba(200,180,140,0.35)";
    for (let r = 0; r < 8; r++) {
      const y = 20 + r * 28 + Math.random() * 6;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x < w; x += 12) ctx.lineTo(x, y + Math.sin(x * 0.05 + r) * 3);
      ctx.stroke();
    }
  });
  sand.repeat.set(3, 3);
  return { fairA, fairB, fringe, rough, sand };
}

export function fairwayMat(tex: THREE.CanvasTexture, roughness = 0.82): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness,
    metalness: 0.02,
    emissive: new THREE.Color(0x0a2010),
    emissiveIntensity: 0.06,
  });
}

export function sandMat(tex: THREE.CanvasTexture): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.95,
    metalness: 0,
    color: new THREE.Color(0xf2e6c8),
  });
}

function createCloudTexture(seed: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 128, 64);
  const puff = (cx: number, cy: number, rx: number, ry: number, alpha: number) => {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry));
    g.addColorStop(0, `rgba(255,255,255,${alpha})`);
    g.addColorStop(0.55, `rgba(255,255,255,${alpha * 0.55})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  puff(40 + seed * 3, 34, 36, 18, 0.85);
  puff(72 + seed, 38, 28, 14, 0.75);
  puff(98 - seed, 30, 24, 12, 0.65);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface DriftingCloud {
  root: THREE.Group;
  base: THREE.Vector3;
  drift: { x: number; z: number; phase: number };
}

/** Clear midday blue gradient only — clouds are separate billboards. */
export function createMiddaySky(): THREE.Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  drawCoastalSkyGradient(ctx, 512, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(
    new THREE.SphereGeometry(240, 24, 16),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false }),
  );
}

/** High white-yellow sun (fixed offset on sky rig, not at horizon). */
export function createSunBillboard(): THREE.Group {
  const root = new THREE.Group();
  root.position.set(42, 92, -58);
  const discHex = Number.parseInt(skySpec.sun.discHex.replace("#", ""), 16);
  const haloHex = Number.parseInt(skySpec.sun.haloHex.replace("#", ""), 16);
  const halo = new THREE.Mesh(
    new THREE.CircleGeometry(22, 24),
    new THREE.MeshBasicMaterial({
      color: haloHex,
      transparent: true,
      opacity: skySpec.sun.haloOpacity,
      fog: false,
      depthWrite: false,
    }),
  );
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(7.5, 24),
    new THREE.MeshBasicMaterial({ color: discHex, fog: false, depthWrite: false }),
  );
  root.add(halo, disc);
  return root;
}

export function createDriftingClouds(count = 4): DriftingCloud[] {
  const clouds: DriftingCloud[] = [];
  const placements = [
    { base: new THREE.Vector3(-55, 48, -75), drift: { x: 10, z: 6, phase: 0.2 } },
    { base: new THREE.Vector3(28, 62, -90), drift: { x: 8, z: 7, phase: 1.1 } },
    { base: new THREE.Vector3(-18, 38, -62), drift: { x: 12, z: 5, phase: 2.4 } },
    { base: new THREE.Vector3(65, 52, -68), drift: { x: 9, z: 8, phase: 3.7 } },
  ];
  for (let i = 0; i < count; i++) {
    const p = placements[i]!;
    const root = new THREE.Group();
    root.position.copy(p.base);
    const tex = createCloudTexture(i);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      fog: false,
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(28, 12), mat);
    root.add(plane);
    clouds.push({ root, base: p.base.clone(), drift: p.drift });
  }
  return clouds;
}

export function tickDriftingClouds(
  clouds: DriftingCloud[],
  t: number,
  lookTarget: THREE.Vector3,
): void {
  for (const c of clouds) {
    const d = c.drift;
    c.root.position.set(
      c.base.x + Math.sin(t * 0.055 + d.phase) * d.x,
      c.base.y,
      c.base.z + Math.cos(t * 0.048 + d.phase * 1.3) * d.z,
    );
    c.root.lookAt(lookTarget);
  }
}

export function createOceanMesh(wind: WindUniforms): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(420, 160, 48, 24);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x1a4a6e,
    roughness: 0.28,
    metalness: 0.35,
    emissive: new THREE.Color(0x0a2838),
    emissiveIntensity: 0.15,
    transparent: true,
    opacity: 0.96,
  });
  addWindSway(mat, wind, 0.04, 1.1);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(120, -0.85, -58);
  mesh.userData.golfTerrain = true;
  return mesh;
}

export function createCliffRocks(count: number, length: number, rng: () => number): THREE.InstancedMesh {
  const geo = new THREE.DodecahedronGeometry(1, 0);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x4a4a52,
    roughness: 0.92,
    flatShading: true,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const x = rng() * length;
    const z = -28 - rng() * 14;
    dummy.position.set(x, -0.2 + rng() * 1.8, z);
    dummy.rotation.set(rng() * 0.4, rng() * Math.PI, rng() * 0.3);
    const s = 0.8 + rng() * 2.4;
    dummy.scale.set(s * 1.2, s * 0.7, s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.userData.golfTerrain = true;
  return mesh;
}

export function createSurfFoam(count: number, length: number, rng: () => number): THREE.InstancedMesh {
  const geo = new THREE.PlaneGeometry(2.2, 0.5);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xf5f8ff,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    dummy.position.set(rng() * length, -0.45, -42 - rng() * 8);
    dummy.rotation.x = -Math.PI / 2;
    dummy.rotation.z = rng() * Math.PI;
    dummy.scale.setScalar(0.7 + rng() * 0.8);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

interface TreeAssets {
  cypressTrunks: THREE.InstancedMesh;
  cypressFoliage: THREE.InstancedMesh;
  pines: THREE.InstancedMesh;
  shrubs: THREE.InstancedMesh;
  grassTufts: THREE.InstancedMesh;
}

export function createVegetation(
  scene: THREE.Scene,
  length: number,
  rng: () => number,
  chartClears: THREE.Vector3[],
  wind: WindUniforms,
  clearR: number,
): TreeAssets {
  const nearClear = (x: number, z: number, pad = 0) => {
    for (const c of chartClears) {
      const dx = x - c.x;
      const dz = z - c.z;
      if (dx * dx + dz * dz < (clearR + pad) * (clearR + pad)) return true;
    }
    return false;
  };

  const trunkGeo = new THREE.CylinderGeometry(0.12, 0.22, 2.2, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3528, roughness: 0.95 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, 140);
  trunks.userData.golfTree = true;

  const clumpGeo = new THREE.BoxGeometry(1.4, 0.35, 1.1);
  const folMat = addWindSway(
    new THREE.MeshStandardMaterial({
      color: 0x2f5d3a,
      roughness: 0.88,
      flatShading: true,
      emissive: new THREE.Color(0x122810),
      emissiveIntensity: 0.08,
    }),
    wind,
    0.1,
    2.4,
  );
  const foliage = new THREE.InstancedMesh(clumpGeo, folMat, 140 * 7);
  foliage.userData.golfTree = true;

  const pineGeo = new THREE.ConeGeometry(0.9, 3.2, 6);
  const pineMat = addWindSway(
    new THREE.MeshStandardMaterial({ color: 0x2a5035, roughness: 0.9, flatShading: true }),
    wind,
    0.06,
    1.8,
  );
  const pines = new THREE.InstancedMesh(pineGeo, pineMat, 36);
  pines.userData.golfTree = true;

  const shrubGeo = new THREE.SphereGeometry(0.55, 6, 5);
  const shrubMat = new THREE.MeshStandardMaterial({ color: 0x3d6b42, roughness: 0.92, flatShading: true });
  const shrubs = new THREE.InstancedMesh(shrubGeo, shrubMat, 90);
  shrubs.userData.golfTree = true;

  const tuftGeo = new THREE.ConeGeometry(0.12, 0.55, 4);
  const tuftMat = new THREE.MeshStandardMaterial({
    color: 0x4a7a48,
    roughness: 0.95,
    transparent: true,
    opacity: 0.85,
  });
  addWindSway(tuftMat, wind, 0.18, 3.2);
  const grassTufts = new THREE.InstancedMesh(tuftGeo, tuftMat, 380);
  grassTufts.userData.golfTree = true;

  const dummy = new THREE.Object3D();
  let ti = 0;
  let fi = 0;
  for (let t = 0; t < 140; t++) {
    const x = rng() * length;
    const z = 6 + rng() * 32;
    if (nearClear(x, z, 12)) {
      dummy.scale.setScalar(0.0001);
      dummy.position.set(0, -50, 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(ti++, dummy.matrix);
      continue;
    }
    const h = 2 + rng() * 2.2;
    dummy.position.set(x, h * 0.5, z);
    dummy.rotation.y = rng() * Math.PI;
    dummy.scale.set(0.85 + rng() * 0.4, h / 2.2, 0.85 + rng() * 0.35);
    dummy.updateMatrix();
    trunks.setMatrixAt(ti++, dummy.matrix);

    const layers = 5 + Math.floor(rng() * 3);
    for (let l = 0; l < layers; l++) {
      dummy.position.set(
        x + (rng() - 0.5) * 1.2,
        h + 0.15 + l * 0.22,
        z + (rng() - 0.5) * 1.0,
      );
      dummy.rotation.y = rng() * Math.PI;
      const sc = 0.65 + rng() * 0.55;
      dummy.scale.set(sc * 1.3, sc * 0.35, sc);
      dummy.updateMatrix();
      foliage.setMatrixAt(fi++, dummy.matrix);
    }
  }
  trunks.count = ti;
  foliage.count = fi;
  trunks.instanceMatrix.needsUpdate = true;
  foliage.instanceMatrix.needsUpdate = true;

  let pi = 0;
  for (let p = 0; p < 36; p++) {
    const x = rng() * length;
    const z = 14 + rng() * 20;
    if (nearClear(x, z, 10)) continue;
    dummy.position.set(x, 1.6, z);
    dummy.rotation.y = rng() * Math.PI;
    dummy.scale.setScalar(0.8 + rng() * 0.5);
    dummy.updateMatrix();
    pines.setMatrixAt(pi++, dummy.matrix);
  }
  pines.count = pi;
  pines.instanceMatrix.needsUpdate = true;

  let si = 0;
  for (let s = 0; s < 90; s++) {
    const x = rng() * length;
    const z = (rng() > 0.5 ? 1 : -1) * (8 + rng() * 16);
    if (nearClear(x, z, 8)) continue;
    dummy.position.set(x, 0.35, z);
    dummy.scale.setScalar(0.6 + rng() * 0.7);
    dummy.updateMatrix();
    shrubs.setMatrixAt(si++, dummy.matrix);
  }
  shrubs.count = si;
  shrubs.instanceMatrix.needsUpdate = true;

  let gi = 0;
  for (let g = 0; g < 380; g++) {
    const x = rng() * length;
    const z = (rng() - 0.5) * 28;
    if (nearClear(x, z, 14)) continue;
    dummy.position.set(x, 0.12, z);
    dummy.rotation.y = rng() * Math.PI;
    dummy.scale.set(0.7 + rng() * 0.6, 0.8 + rng() * 0.5, 0.7 + rng() * 0.5);
    dummy.updateMatrix();
    grassTufts.setMatrixAt(gi++, dummy.matrix);
  }
  grassTufts.count = gi;
  grassTufts.instanceMatrix.needsUpdate = true;

  scene.add(trunks, foliage, pines, shrubs, grassTufts);
  return { cypressTrunks: trunks, cypressFoliage: foliage, pines, shrubs, grassTufts };
}

export function buildStripedFairway(
  group: THREE.Group,
  len: number,
  zCenter: number,
  mats: { a: THREE.MeshStandardMaterial; b: THREE.MeshStandardMaterial },
) {
  const stripes = 9;
  const stripeW = len / stripes;
  for (let s = 0; s < stripes; s++) {
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(stripeW * 0.96, 0.1, 14),
      s % 2 === 0 ? mats.a : mats.b,
    );
    strip.position.set(-len / 2 + stripeW * (s + 0.5), 0.06, zCenter);
    strip.userData.golfTerrain = true;
    group.add(strip);
  }
}

export function buildGreenComplex(
  group: THREE.Group,
  chartStop: boolean,
  mats: {
    fairA: THREE.MeshStandardMaterial;
    fairB: THREE.MeshStandardMaterial;
    fringe: THREE.MeshStandardMaterial;
    green: THREE.MeshStandardMaterial;
  },
) {
  const firstCut = new THREE.Mesh(
    new THREE.CylinderGeometry(4.8, 5.2, 0.08, 28),
    mats.fringe,
  );
  firstCut.position.set(0, 0.05, chartStop ? 0.15 : 0);
  group.add(firstCut);

  const fringe = new THREE.Mesh(
    new THREE.CylinderGeometry(3.9, 4.2, 0.1, 32),
    mats.fringe,
  );
  fringe.position.set(0, 0.08, chartStop ? 0.18 : 0.02);
  group.add(fringe);

  const green = new THREE.Mesh(
    new THREE.CylinderGeometry(2.85, 3.05, 0.14, 36),
    mats.green,
  );
  green.position.set(0, chartStop ? 0.14 : 0.11, chartStop ? 0.22 : 0);
  group.add(green);

  const cup = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.22, 0.12, 20),
    new THREE.MeshStandardMaterial({ color: 0x0a0a0e, roughness: 1 }),
  );
  cup.position.set(0, 0.12, chartStop ? 0.22 : 0);
  group.add(cup);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.28, 0.035, 8, 24),
    new THREE.MeshStandardMaterial({ color: 0xf8f4ee, roughness: 0.7 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.set(0, 0.135, chartStop ? 0.22 : 0);
  group.add(ring);
}

export function buildBunker(
  group: THREE.Group,
  x: number,
  z: number,
  rng: () => number,
  sandMaterial: THREE.MeshStandardMaterial,
) {
  const r = 1.5 + rng() * 1.2;
  const lip = new THREE.Mesh(
    new THREE.TorusGeometry(r + 0.35, 0.22, 6, 24, Math.PI * 1.35),
    new THREE.MeshStandardMaterial({ color: 0x489858, roughness: 0.86 }),
  );
  lip.rotation.x = Math.PI / 2;
  lip.position.set(x, 0.1, z);
  group.add(lip);

  const bowl = new THREE.Mesh(
    new THREE.SphereGeometry(r, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2.1),
    sandMaterial,
  );
  bowl.scale.y = 0.32;
  bowl.position.set(x, -0.02, z);
  group.add(bowl);

  for (let rake = 0; rake < 3; rake++) {
    const line = new THREE.Mesh(
      new THREE.BoxGeometry(r * 1.6, 0.015, 0.06),
      new THREE.MeshStandardMaterial({ color: 0xd9c89a, roughness: 1 }),
    );
    line.position.set(x, 0.045, z - 0.35 + rake * 0.28);
    line.rotation.y = (rng() - 0.5) * 0.15;
    group.add(line);
  }
}

export interface FlagParts {
  cloth: THREE.Mesh;
  baseX: number;
  phase: number;
  flagPhaseUniform: { value: number };
}

export function buildFlag(
  group: THREE.Group,
  color: number,
  phase: number,
  at: { x: number; z: number },
): FlagParts {
  const flagPhaseUniform = { value: phase };
  const stick = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.028, 2.65, 8),
    new THREE.MeshStandardMaterial({ color: 0xf5f0e0, roughness: 0.5, metalness: 0.15 }),
  );
  stick.position.set(at.x, 1.35, at.z);
  group.add(stick);

  const clothGeo = new THREE.PlaneGeometry(0.95, 0.62, 8, 4);
  const clothMat = new THREE.MeshStandardMaterial({
    color,
    side: THREE.DoubleSide,
    roughness: 0.65,
    metalness: 0.02,
  });
  clothMat.onBeforeCompile = (shader) => {
    shader.uniforms.uFlagPhase = flagPhaseUniform;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      `#include <common>
      uniform float uFlagPhase;`,
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      float fold = sin(position.x * 8.0 + uFlagPhase) * 0.08;
      transformed.z += fold;
      transformed.y += cos(position.x * 6.0 + uFlagPhase * 1.3) * 0.04;`,
    );
  };
  const cloth = new THREE.Mesh(clothGeo, clothMat);
  cloth.position.set(at.x + 0.5, 2.2, at.z);
  group.add(cloth);
  return { cloth, baseX: at.x + 0.5, phase: phase * 1.7, flagPhaseUniform };
}

export function buildTeeBox(group: THREE.Group, x: number, z: number, chartStop: boolean) {
  const tee = new THREE.Mesh(
    new THREE.BoxGeometry(1.6, 0.12, 2.4),
    new THREE.MeshStandardMaterial({ color: 0xe8f0d8, roughness: 0.88 }),
  );
  tee.position.set(x, 0.09, z);
  group.add(tee);
  for (const [dx, col] of [
    [-0.45, 0xe11d48],
    [0.45, 0x2563eb],
  ] as const) {
    const marker = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.04, 10),
      new THREE.MeshStandardMaterial({ color: col }),
    );
    marker.position.set(x + dx, 0.18, z + 0.75);
    group.add(marker);
  }
  void chartStop;
}

export function buildCartPath(points: THREE.Vector3[]): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, 64, 0.35, 6, false);
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0xc8c0b0, roughness: 0.92 }),
  );
  mesh.position.y = 0.04;
  mesh.userData.golfTerrain = true;
  return mesh;
}

export function buildYardageStone(group: THREE.Group, x: number, z: number, yards: number) {
  const stone = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.35, 0.28),
    new THREE.MeshStandardMaterial({ color: 0x9a9588, roughness: 0.95, flatShading: true }),
  );
  stone.position.set(x, 0.2, z);
  stone.rotation.y = 0.2;
  group.add(stone);
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 32;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f5f0e8";
  ctx.font = "bold 18px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(String(yards), 32, 22);
  const tex = new THREE.CanvasTexture(canvas);
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 0.22),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true }),
  );
  plate.position.set(x, 0.38, z + 0.15);
  group.add(plate);
}

export function buildIcePlantPatch(group: THREE.Group, x: number, z: number, rng: () => number) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xc85a7a,
    roughness: 0.9,
    emissive: new THREE.Color(0x401018),
    emissiveIntensity: 0.05,
  });
  for (let i = 0; i < 8; i++) {
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.18 + rng() * 0.12, 5, 4), mat);
    p.position.set(x + (rng() - 0.5) * 2, 0.08, z + (rng() - 0.5) * 1.5);
    p.scale.y = 0.45;
    group.add(p);
  }
}