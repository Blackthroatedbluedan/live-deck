import * as THREE from "three";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";

const COLOR_TEXTURES = ["bark", "rockDark", "rockOchre", "sand", "turfRough", "turfShort"] as const;
const DATA_TEXTURES = ["rockDarkNormal", "waterNormals"] as const;
const CUTOUT_TEXTURES = ["cypressSpray", "fescue"] as const;

type TextureName =
  | (typeof COLOR_TEXTURES)[number]
  | (typeof DATA_TEXTURES)[number]
  | (typeof CUTOUT_TEXTURES)[number]
  | "skyBand";

export type GolfAssetUrls = Record<TextureName | "boulder" | "skyLight", string>;

declare global {
  // eslint-disable-next-line no-var
  var __LIVE_DECK_GOLF_ASSETS__: GolfAssetUrls | undefined;
}

export interface GolfAssets {
  textures: Record<TextureName, THREE.Texture>;
  boulder: THREE.BufferGeometry;
  environment: THREE.Texture;
}

function configure(tex: THREE.Texture, srgb: boolean, tiled: boolean, anisotropy: number) {
  tex.wrapS = tex.wrapT = tiled ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
}

function decodeDataUrl(url: string): ArrayBuffer {
  const binary = atob(url.slice(url.indexOf(",") + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/** See scripts/bake-golf-boulder.py for the layout. */
function parseBoulder(buffer: ArrayBuffer): THREE.BufferGeometry {
  const [vertexCount, indexCount] = new Uint32Array(buffer, 0, 2) as unknown as [number, number];
  const quantised = new Int16Array(buffer, 8, vertexCount * 3);
  const position = Float32Array.from(quantised, (v) => v / 32767);
  const index = new Uint16Array(buffer.slice(8 + vertexCount * 6, 8 + vertexCount * 6 + indexCount * 2));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeVertexNormals();
  return geo;
}

export async function loadGolfAssets(renderer: THREE.WebGLRenderer): Promise<GolfAssets> {
  const urls = globalThis.__LIVE_DECK_GOLF_ASSETS__;
  if (!urls) throw new Error("Golf world assets are missing. Rebuild the deck with live-deck build.");
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  const loader = new THREE.TextureLoader();
  const textures = {} as Record<TextureName, THREE.Texture>;
  const load = async (name: TextureName, srgb: boolean, tiled: boolean) => {
    const tex = await loader.loadAsync(urls[name]);
    configure(tex, srgb, tiled, anisotropy);
    textures[name] = tex;
  };

  const hdrPromise = new RGBELoader().loadAsync(urls.skyLight);
  await Promise.all([
    ...COLOR_TEXTURES.map((n) => load(n, true, true)),
    ...DATA_TEXTURES.map((n) => load(n, false, true)),
    ...CUTOUT_TEXTURES.map((n) => load(n, true, false)),
    load("skyBand", true, false),
  ]);
  // The band is always magnified on screen and wraps once, so mip levels would only add a seam.
  textures.skyBand.wrapS = THREE.RepeatWrapping;
  textures.skyBand.generateMipmaps = false;
  textures.skyBand.minFilter = THREE.LinearFilter;

  const hdr = await hdrPromise;
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromEquirectangular(hdr).texture;
  hdr.dispose();
  pmrem.dispose();

  return { textures, boulder: parseBoulder(decodeDataUrl(urls.boulder)), environment };
}
