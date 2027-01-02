import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";

export type AssemblyModelKey =
  | "boxSmall"
  | "boxWide"
  | "catwalk"
  | "conveyorEnd"
  | "conveyorLong"
  | "conveyorMid"
  | "crane"
  | "displayFrame"
  | "machine"
  | "machineBed"
  | "robotArmA"
  | "robotArmB"
  | "structureHigh"
  | "structureTruss"
  | "structureWall"
  | "structureWindowWide";

export interface AssemblyAssetUrls {
  floorConcrete: string;
  floorLane: string;
  metalPanel: string;
  clerestoryBand: string;
  warehouseLight: string;
  models: Record<AssemblyModelKey, string>;
}

declare global {
  // eslint-disable-next-line no-var
  var __LIVE_DECK_ASSEMBLY_ASSETS__: AssemblyAssetUrls | undefined;
}

export interface AssemblyAssets {
  textures: {
    floorConcrete: THREE.Texture;
    floorLane: THREE.Texture;
    metalPanel: THREE.Texture;
    clerestoryBand: THREE.Texture;
  };
  environment: THREE.Texture;
  models: Record<AssemblyModelKey, THREE.Group>;
}

function configure(tex: THREE.Texture, srgb: boolean, tiled: boolean, anisotropy: number) {
  tex.wrapS = tex.wrapT = tiled ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
}

async function loadModel(loader: GLTFLoader, url: string): Promise<THREE.Group> {
  const gltf = await loader.loadAsync(url);
  const root = gltf.scene;
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial) {
          m.roughness = Math.min(0.92, m.roughness + 0.08);
          m.metalness = Math.max(0.1, m.metalness);
        }
      }
    }
  });
  return root;
}

export async function loadAssemblyAssets(renderer: THREE.WebGLRenderer): Promise<AssemblyAssets> {
  const urls = globalThis.__LIVE_DECK_ASSEMBLY_ASSETS__;
  if (!urls) throw new Error("Assembly world assets are missing. Rebuild the deck with live-deck build.");
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  const texLoader = new THREE.TextureLoader();
  const loadTex = async (url: string, srgb: boolean, tiled: boolean) => {
    const tex = await texLoader.loadAsync(url);
    configure(tex, srgb, tiled, anisotropy);
    return tex;
  };
  const [floorConcrete, floorLane, metalPanel, clerestoryBand, hdr, ...modelEntries] = await Promise.all([
    loadTex(urls.floorConcrete, true, true),
    loadTex(urls.floorLane, true, true),
    loadTex(urls.metalPanel, true, true),
    loadTex(urls.clerestoryBand, true, false),
    new RGBELoader().loadAsync(urls.warehouseLight),
    ...Object.entries(urls.models).map(async ([key, url]) => {
      const group = await loadModel(new GLTFLoader(), url);
      return [key, group] as const;
    }),
  ]);
  clerestoryBand.wrapS = THREE.RepeatWrapping;
  clerestoryBand.generateMipmaps = false;
  clerestoryBand.minFilter = THREE.LinearFilter;
  floorConcrete.repeat.set(6, 3);
  floorLane.repeat.set(2, 8);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const models = Object.fromEntries(modelEntries) as Record<AssemblyModelKey, THREE.Group>;
  return {
    textures: { floorConcrete, floorLane, metalPanel, clerestoryBand },
    environment: hdr,
    models,
  };
}

/** Kenney factory GLBs share a consistent footprint; scale to metres. */
export function cloneModel(assets: AssemblyAssets, key: AssemblyModelKey): THREE.Group {
  return assets.models[key].clone(true);
}