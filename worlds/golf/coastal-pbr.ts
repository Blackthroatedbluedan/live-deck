import * as THREE from "three";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";

import texFairway from "./assets/grass-fairway.jpg";
import texRough from "./assets/grass-rough.jpg";
import texSand from "./assets/sand.jpg";
import texRock from "./assets/rock-cliff.jpg";
import texRockNor from "./assets/rock-normal.jpg";
import texPath from "./assets/path-dirt.jpg";
import texWaterNorm from "./assets/water-normal-512.jpg";
import texHdri from "./assets/sky-hdri-1k.hdr";

const loader = new THREE.TextureLoader();
let pmrem: THREE.PMREMGenerator | null = null;
let coastalMaxAniso = 8;

/** Call from `configureRenderer` before world `build`. */
export function setCoastalTextureQuality(renderer: THREE.WebGLRenderer): void {
  coastalMaxAniso = renderer.capabilities.getMaxAnisotropy();
}

export function applyStandardTextureSampling(
  tex: THREE.Texture,
  opts: { anisotropy?: number; srgb?: boolean } = {},
): void {
  tex.wrapS = tex.wrapT ?? THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = opts.anisotropy ?? coastalMaxAniso;
  if (opts.srgb !== false) {
    tex.colorSpace = THREE.SRGBColorSpace;
  } else {
    tex.colorSpace = THREE.NoColorSpace;
  }
  tex.needsUpdate = true;
}

function loadColor(url: string, repeat = 8): THREE.Texture {
  const t = loader.load(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  applyStandardTextureSampling(t, { srgb: true });
  return t;
}

export interface CoastalPbrKit {
  fairA: THREE.Texture;
  fairB: THREE.Texture;
  fringe: THREE.Texture;
  rough: THREE.Texture;
  sand: THREE.Texture;
  rock: THREE.Texture;
  rockNor: THREE.Texture;
  path: THREE.Texture;
  waterNormals: THREE.Texture;
}

export function finishCoastalPbrKit(kit: CoastalPbrKit): void {
  applyStandardTextureSampling(kit.fairA);
  applyStandardTextureSampling(kit.fairB);
  applyStandardTextureSampling(kit.fringe);
  applyStandardTextureSampling(kit.rough);
  applyStandardTextureSampling(kit.sand);
  applyStandardTextureSampling(kit.rock);
  applyStandardTextureSampling(kit.rockNor, { srgb: false });
  applyStandardTextureSampling(kit.path);
  applyStandardTextureSampling(kit.waterNormals, { srgb: false });
}

export function createCoastalPbrKit(): CoastalPbrKit {
  const fairA = loadColor(texFairway, 5);
  const fairB = fairA.clone();
  fairB.repeat.copy(fairA.repeat);
  fairB.offset.set(0.37, 0.21);
  fairB.rotation = 0.08;
  applyStandardTextureSampling(fairB);

  const fringe = loadColor(texFairway, 6);
  fringe.offset.set(0.12, 0.44);

  const rough = loadColor(texRough, 4);
  const sand = loadColor(texSand, 3);
  const rock = loadColor(texRock, 2.5);
  const rockNor = loader.load(texRockNor);
  rockNor.wrapS = rockNor.wrapT = THREE.RepeatWrapping;
  rockNor.repeat.set(2.5, 2);
  applyStandardTextureSampling(rockNor, { srgb: false });

  const path = loadColor(texPath, 4);

  const waterNormals = loader.load(texWaterNorm);
  waterNormals.wrapS = waterNormals.wrapT = THREE.RepeatWrapping;
  applyStandardTextureSampling(waterNormals, { srgb: false });

  const kit = { fairA, fairB, fringe, rough, sand, rock, rockNor, path, waterNormals };
  finishCoastalPbrKit(kit);
  return kit;
}

let sharedFoliageTex: THREE.CanvasTexture | null = null;

export function createFoliageAlphaTexture(): THREE.CanvasTexture {
  if (sharedFoliageTex) return sharedFoliageTex;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 512, 512);
  const spray = (cx: number, cy: number, rx: number, ry: number, a: number) => {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry));
    g.addColorStop(0, `rgba(58,110,72,${a})`);
    g.addColorStop(0.35, `rgba(42,88,56,${a * 0.82})`);
    g.addColorStop(0.72, `rgba(28,62,40,${a * 0.35})`);
    g.addColorStop(1, "rgba(12,32,22,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  const sprays = 48;
  for (let i = 0; i < sprays; i++) {
    spray(
      40 + Math.random() * 432,
      36 + Math.random() * 440,
      28 + Math.random() * 52,
      18 + Math.random() * 36,
      0.5 + Math.random() * 0.4,
    );
  }
  const tex = new THREE.CanvasTexture(canvas);
  applyStandardTextureSampling(tex);
  sharedFoliageTex = tex;
  return tex;
}

export function turfMat(
  map: THREE.Texture,
  opts: { roughness?: number; color?: number; repeat?: number } = {},
): THREE.MeshStandardMaterial {
  let albedo = map;
  if (opts.repeat !== undefined) {
    albedo = map.clone();
    albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
    albedo.repeat.set(opts.repeat, opts.repeat);
    applyStandardTextureSampling(albedo);
  }
  return new THREE.MeshStandardMaterial({
    map: albedo,
    color: opts.color ?? 0xffffff,
    roughness: opts.roughness ?? 0.84,
    metalness: 0.02,
    flatShading: false,
  });
}

export function rockMat(kit: CoastalPbrKit): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: kit.rock,
    normalMap: kit.rockNor,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.94,
    metalness: 0.01,
    color: 0xeeeeee,
    flatShading: false,
  });
}

let envReady: Promise<void> | null = null;

/** HDRI sky + PMREM environment (call once before first frame). */
export function loadCoastalEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
): Promise<void> {
  setCoastalTextureQuality(renderer);
  if (envReady) return envReady;
  envReady = new Promise((resolve, reject) => {
    pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    new RGBELoader().load(
      texHdri,
      (hdr) => {
        hdr.mapping = THREE.EquirectangularReflectionMapping;
        applyStandardTextureSampling(hdr, { srgb: false });
        const env = pmrem!.fromEquirectangular(hdr).texture;
        scene.environment = env;
        scene.background = hdr;
        resolve();
      },
      undefined,
      (err) => reject(err),
    );
  });
  return envReady;
}

export function disposeCoastalEnvironment(): void {
  pmrem?.dispose();
  pmrem = null;
  envReady = null;
  sharedFoliageTex = null;
}