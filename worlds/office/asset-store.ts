import * as THREE from "three";
import { unzlibSync } from "three/addons/libs/fflate.module.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";

export const ROOM_NAMES = ["lobby", "openplan", "boardroom", "studio", "lab", "lounge", "library", "ops", "roof"] as const;
export const TILE_NAMES = ["asphalt", "brick", "carpet", "concrete", "grass", "oak", "parquet", "pavers", "terrazzo", "travertine", "walnut"] as const;
export const FACADE_NAMES = ["facade001", "facade006", "facade018a", "facade019a", "facade021a", "facade023a"] as const;

export const STREET_NAMES = ["car", "suv", "bus", "lamp", "bench", "walker", "stander"] as const;

export type RoomName = (typeof ROOM_NAMES)[number];
export type StreetName = (typeof STREET_NAMES)[number];
export type TileName = (typeof TILE_NAMES)[number];
export type FacadeName = (typeof FACADE_NAMES)[number];

export interface OfficeAssetUrls {
  atlasArm: string;
  atlasColor: string;
  meshes: string;
  skyBand: string;
  skyLight: string;
  sprays: string;
  facades: Record<FacadeName, { color: string; arm: string }>;
  lightmaps: Record<RoomName, string>;
  tiles: Record<TileName, string>;
}

declare global {
  // eslint-disable-next-line no-var
  var __LIVE_DECK_OFFICE_ASSETS__: OfficeAssetUrls | undefined;
}

interface Stream {
  offset: number;
  length: number;
}

interface PackedIndex extends Stream {
  count: number;
  size: 2 | 4;
}

interface PackedMesh {
  vertices: number;
  near: PackedIndex;
  far?: PackedIndex;
  position: Stream;
  normal: Stream;
  uv: Stream;
  light: Stream;
}

export interface SurfaceData {
  position: number[];
  normal: number[];
  /** Metres along the surface. */
  tile: number[];
  light: number[];
}

interface PackedRoom {
  clear: number;
  glass: number[][][];
  solid: PackedMesh;
  foliage?: PackedMesh;
  surfaces: Record<string, SurfaceData>;
}

/** Near and far versions share their vertex buffers and differ in the index only. */
export interface DetailedGeometry {
  near: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
}

export interface RoomData {
  clear: number;
  glass: number[][][];
  solid: DetailedGeometry;
  foliage?: DetailedGeometry;
  surfaces: Record<string, SurfaceData>;
  lightmap: THREE.Texture;
}

export interface OfficeAssets {
  atlasArm: THREE.Texture;
  atlasColor: THREE.Texture;
  skyBand: THREE.Texture;
  sprays: THREE.Texture;
  environment: THREE.Texture;
  facades: Record<FacadeName, { color: THREE.Texture; arm: THREE.Texture }>;
  tiles: Record<TileName, THREE.Texture>;
  rooms: Record<RoomName, RoomData>;
  /** Cars, lamps and the like, with ambient occlusion in the `light` attribute. */
  street: Record<StreetName, THREE.BufferGeometry>;
}

// Keep in step with scripts/office/quantise.py.
const BOX_MIN = new THREE.Vector3(-11, -1, -15);
const BOX_SIZE = new THREE.Vector3(22, 10, 16);

function decodeDataUrl(url: string): Uint8Array {
  const binary = atob(url.slice(url.indexOf(",") + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function unpackMesh(data: Uint8Array, mesh: PackedMesh): DetailedGeometry {
  const slice = ({ offset, length }: Stream) => data.subarray(offset, offset + length);
  const attribute = (stream: Stream, stride: number) => {
    const out = new Uint8Array(mesh.vertices * stride);
    MeshoptDecoder.decodeGltfBuffer(out, mesh.vertices, stride, slice(stream), "ATTRIBUTES");
    return out.buffer;
  };
  const index = (packed: PackedIndex) => {
    const out = new Uint8Array(packed.count * packed.size);
    MeshoptDecoder.decodeGltfBuffer(out, packed.count, packed.size, slice(packed), "TRIANGLES");
    return new THREE.BufferAttribute(packed.size === 4 ? new Uint32Array(out.buffer) : new Uint16Array(out.buffer), 1);
  };
  const quantised = new Uint16Array(attribute(mesh.position, 8));
  const position = new Float32Array(mesh.vertices * 3);
  for (let v = 0; v < mesh.vertices; v++) {
    position[v * 3] = (quantised[v * 4]! / 65535) * BOX_SIZE.x + BOX_MIN.x;
    position[v * 3 + 1] = (quantised[v * 4 + 1]! / 65535) * BOX_SIZE.y + BOX_MIN.y;
    position[v * 3 + 2] = (quantised[v * 4 + 2]! / 65535) * BOX_SIZE.z + BOX_MIN.z;
  }
  const attributes = {
    position: new THREE.BufferAttribute(position, 3),
    normal: new THREE.BufferAttribute(new Int8Array(attribute(mesh.normal, 4)), 4, true),
    uv: new THREE.BufferAttribute(new Uint16Array(attribute(mesh.uv, 4)), 2, true),
    light: new THREE.BufferAttribute(new Uint8Array(attribute(mesh.light, 4)), 4, true),
  };
  const build = (packed: PackedIndex) => {
    const geometry = new THREE.BufferGeometry();
    for (const [name, value] of Object.entries(attributes)) geometry.setAttribute(name, value);
    geometry.setIndex(index(packed));
    return geometry;
  };
  const near = build(mesh.near);
  near.computeBoundingSphere();
  if (!mesh.far) return { near, far: near };
  const far = build(mesh.far);
  far.boundingSphere = near.boundingSphere;
  return { near, far };
}

export async function loadOfficeAssets(renderer: THREE.WebGLRenderer): Promise<OfficeAssets> {
  const urls = globalThis.__LIVE_DECK_OFFICE_ASSETS__;
  if (!urls) throw new Error("Office world assets are missing. Rebuild the deck with live-deck build.");
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  const loader = new THREE.TextureLoader();
  const load = async (url: string, color: boolean, tiled: boolean) => {
    const texture = await loader.loadAsync(url);
    texture.wrapS = texture.wrapT = tiled ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = anisotropy;
    return texture;
  };
  const loadEach = async <K extends string, V>(names: readonly K[], one: (name: K) => Promise<V>) =>
    Object.fromEntries(await Promise.all(names.map(async (name) => [name, await one(name)] as const))) as Record<K, V>;

  const [atlasArm, atlasColor, sprays, skyBand, facades, tiles, lightmaps, hdr] = await Promise.all([
    load(urls.atlasArm, false, false),
    load(urls.atlasColor, true, false),
    load(urls.sprays, true, false),
    load(urls.skyBand, true, false),
    loadEach(FACADE_NAMES, async (name) => ({
      color: await load(urls.facades[name].color, true, true),
      arm: await load(urls.facades[name].arm, false, true),
    })),
    loadEach(TILE_NAMES, (name) => load(urls.tiles[name], true, true)),
    loadEach(ROOM_NAMES, (name) => load(urls.lightmaps[name], false, false)),
    new RGBELoader().loadAsync(urls.skyLight),
    MeshoptDecoder.ready,
  ]);
  for (const texture of [atlasArm, atlasColor, ...Object.values(lightmaps)]) texture.flipY = false;
  skyBand.wrapS = THREE.RepeatWrapping;
  skyBand.generateMipmaps = false;
  skyBand.minFilter = THREE.LinearFilter;

  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromEquirectangular(hdr).texture;
  hdr.dispose();
  pmrem.dispose();

  const bytes = unzlibSync(decodeDataUrl(urls.meshes));
  const headerLength = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
  const packed = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + headerLength))) as {
    rooms: Record<RoomName, PackedRoom>;
    street: Record<StreetName, PackedMesh>;
  };
  const data = bytes.subarray(4 + headerLength);
  const rooms = Object.fromEntries(
    ROOM_NAMES.map((name) => {
      const room = packed.rooms[name];
      const unpacked: RoomData = {
        clear: room.clear,
        glass: room.glass,
        surfaces: room.surfaces,
        lightmap: lightmaps[name],
        solid: unpackMesh(data, room.solid),
        foliage: room.foliage && unpackMesh(data, room.foliage),
      };
      return [name, unpacked];
    }),
  ) as Record<RoomName, RoomData>;

  const street = Object.fromEntries(STREET_NAMES.map((name) => [name, unpackMesh(data, packed.street[name]).near])) as Record<StreetName, THREE.BufferGeometry>;

  return { atlasArm, atlasColor, sprays, skyBand, environment, facades, tiles, rooms, street };
}
