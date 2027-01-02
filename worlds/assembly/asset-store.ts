import * as THREE from "three";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";

export type AssemblyAssetUrls = Record<"factory" | "floor" | "floorNormal" | "floorRough" | "hallLight" | "sky", string>;

declare global {
  // eslint-disable-next-line no-var
  var __LIVE_DECK_ASSEMBLY_ASSETS__: AssemblyAssetUrls | undefined;
}

export type ModelName =
  | "hall" | "lamp" | "crane" | "robot" | "engine" | "engineFar" | "hoist" | "carton" | "conveyor" | "conveyorEnd" 
  | "forklift" | "machines" | "controlRoom" | "racking" | "load" | "pallet" | "crate" | "bench" | "hood" | "gantry"
  | "drum" | "cone" | "cabinet" | "boxes" | "screen";

export interface Piece {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial | THREE.MeshBasicMaterial;
}

export interface Part {
  /** Offset from the parent part. */
  at: THREE.Vector3;
  pieces: Piece[];
}

export type Model = Record<string, Part>;

export interface AssemblyAssets {
  models: Record<ModelName, Model>;
  floor: THREE.Texture;
  floorNormal: THREE.Texture;
  floorRough: THREE.Texture;
  sky: THREE.Texture;
  environment: THREE.Texture;
}

interface PackedMesh {
  mat: number; n: number; i: number; lo: number[]; span: number[];
  pos: number; nor: number; idx: number; uv?: number; uvr?: number[]; col?: number; wide?: boolean;
}
interface PackedMaterial {
  name?: string; rough?: number; metal?: number; map?: number; normal?: number; color?: number[]; vc?: boolean; glow?: boolean; double?: boolean;
}
interface PackHeader {
  images: [number, number][];
  materials: PackedMaterial[];
  models: Record<string, Record<string, { at: number[]; meshes: PackedMesh[] }>>;
}

function decodeDataUrl(url: string): Uint8Array<ArrayBuffer> {
  const binary = atob(url.slice(url.indexOf(",") + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function configure(tex: THREE.Texture, srgb: boolean, anisotropy: number): THREE.Texture {
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const SRGB_TO_LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

function readGeometry(buffer: ArrayBuffer, base: number, m: PackedMesh): THREE.BufferGeometry {
  const q = new Uint16Array(buffer, base + m.pos, m.n * 3);
  const position = new Float32Array(m.n * 3);
  for (let i = 0; i < position.length; i++) position[i] = m.lo[i % 3]! + (q[i]! / 65535) * m.span[i % 3]!;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(position, 3));
  const n8 = new Int8Array(buffer, base + m.nor, m.n * 3);
  geo.setAttribute("normal", new THREE.BufferAttribute(Float32Array.from(n8, (v) => v / 127), 3));
  if (m.col !== undefined) {
    const c8 = new Uint8Array(buffer, base + m.col, m.n * 3);
    geo.setAttribute("color", new THREE.BufferAttribute(Float32Array.from(c8, (v) => SRGB_TO_LINEAR[v]!), 3));
  } else {
    const [u0, v0, du, dv] = m.uvr as [number, number, number, number];
    const t = new Uint16Array(buffer, base + m.uv!, m.n * 2);
    const uv = new Float32Array(m.n * 2);
    for (let i = 0; i < uv.length; i += 2) {
      uv[i] = u0 + (t[i]! / 65535) * du;
      uv[i + 1] = v0 + (t[i + 1]! / 65535) * dv;
    }
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  }
  geo.setIndex(new THREE.BufferAttribute(m.wide ? new Uint32Array(buffer, base + m.idx, m.i) : new Uint16Array(buffer, base + m.idx, m.i), 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

const SHELL_SHINY = new Set(["paint", "housing", "crane"]);

function makeMaterial(m: PackedMaterial, images: THREE.Texture[]): Piece["material"] {
  const color = m.color ? new THREE.Color(m.color[0], m.color[1], m.color[2]) : new THREE.Color(1, 1, 1);
  const side = m.double ? THREE.DoubleSide : THREE.FrontSide;
  const map = m.map !== undefined ? images[m.map]! : null;
  // The building shell is matte paint and cladding, which diffuse shading covers at a fraction of the cost.
  if (m.name && !SHELL_SHINY.has(m.name)) {
    const mat = new THREE.MeshLambertMaterial({ color, map, side });
    mat.name = m.name;
    return mat;
  }
  const mat = m.glow
    ? new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide })
    : new THREE.MeshStandardMaterial({
        color,
        map,
        normalMap: m.normal !== undefined ? images[m.normal]! : null,
        roughness: Math.max(m.rough ?? 0.5, 0.25),
        metalness: Math.min(m.metal ?? 0, 0.6),
        vertexColors: m.vc === true,
        side,
      });
  mat.name = m.name ?? "";
  return mat;
}

/** See scripts/bake-assembly-assets.py for the layout. */
async function readPack(url: string, anisotropy: number): Promise<Record<ModelName, Model>> {
  const stream = new Blob([decodeDataUrl(url)]).stream().pipeThrough(new DecompressionStream("gzip"));
  const buffer = await new Response(stream).arrayBuffer();
  const headLength = new DataView(buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headLength))) as PackHeader;
  const base = 4 + headLength;
  const dataMaps = new Set(head.materials.map((m) => m.normal));
  const images = await Promise.all(
    head.images.map(async ([at, length], i) => {
      const blob = new Blob([new Uint8Array(buffer, base + at, length)], { type: "image/webp" });
      const tex = new THREE.Texture(await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" }));
      tex.flipY = false;
      return configure(tex, !dataMaps.has(i), anisotropy);
    }),
  );
  const materials = head.materials.map((m) => makeMaterial(m, images));
  const models = {} as Record<ModelName, Model>;
  for (const [name, parts] of Object.entries(head.models)) {
    const model: Model = {};
    for (const [key, part] of Object.entries(parts)) {
      model[key] = {
        at: new THREE.Vector3().fromArray(part.at),
        pieces: part.meshes.map((m) => ({ geometry: readGeometry(buffer, base, m), material: materials[m.mat]! })),
      };
    }
    models[name as ModelName] = model;
  }
  return models;
}

export async function loadAssemblyAssets(renderer: THREE.WebGLRenderer): Promise<AssemblyAssets> {
  const urls = globalThis.__LIVE_DECK_ASSEMBLY_ASSETS__;
  if (!urls) throw new Error("Assembly world assets are missing. Rebuild the deck with live-deck build.");
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const loader = new THREE.TextureLoader();
  const load = async (url: string, srgb: boolean) => configure(await loader.loadAsync(url), srgb, anisotropy);
  const [models, floor, floorNormal, floorRough, sky, hdr] = await Promise.all([
    readPack(urls.factory, anisotropy),
    load(urls.floor, true),
    load(urls.floorNormal, false),
    load(urls.floorRough, false),
    load(urls.sky, true),
    new RGBELoader().loadAsync(urls.hallLight),
  ]);
  sky.wrapS = THREE.MirroredRepeatWrapping;
  sky.wrapT = THREE.ClampToEdgeWrapping;
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromEquirectangular(hdr).texture;
  hdr.dispose();
  pmrem.dispose();
  return { models, floor, floorNormal, floorRough, sky, environment };
}

export function partGroup(part: Part, shadow = true): THREE.Group {
  const group = new THREE.Group();
  group.position.copy(part.at);
  for (const { geometry, material } of part.pieces) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = shadow && !(material instanceof THREE.MeshBasicMaterial);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

export function place(x: number, y: number, z: number, turn = 0, scale: number | THREE.Vector3 = 1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, turn),
    typeof scale === "number" ? new THREE.Vector3(scale, scale, scale) : scale,
  );
}

/** Collects still props and draws every copy of a model in one call. */
export class PropBatch {
  private readonly copies = new Map<Part, THREE.Matrix4[]>();
  private readonly sets: { meshes: THREE.InstancedMesh[]; list: THREE.Matrix4[]; balls: THREE.Sphere[] }[] = [];

  add(part: Part, matrix: THREE.Matrix4): void {
    const list = this.copies.get(part);
    if (list) list.push(matrix);
    else this.copies.set(part, [matrix]);
  }

  build(shadow = true): THREE.Group {
    const group = new THREE.Group();
    for (const [part, list] of this.copies) {
      const box = new THREE.Box3();
      const meshes = part.pieces.map(({ geometry, material }) => {
        box.union(geometry.boundingBox!);
        const mesh = new THREE.InstancedMesh(geometry, material, list.length);
        list.forEach((m, i) => mesh.setMatrixAt(i, m));
        mesh.castShadow = shadow && !(material instanceof THREE.MeshBasicMaterial);
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        group.add(mesh);
        return mesh;
      });
      const ball = box.getBoundingSphere(new THREE.Sphere());
      this.sets.push({ meshes, list, balls: list.map((m) => ball.clone().applyMatrix4(m)) });
    }
    return group;
  }

  /** Draws only the copies in view; `null` draws them all. */
  cull(view: THREE.Frustum | null): void {
    for (const { meshes, list, balls } of this.sets) {
      let n = 0;
      for (let i = 0; i < list.length; i++) {
        if (view && !view.intersectsSphere(balls[i]!)) continue;
        for (const mesh of meshes) mesh.setMatrixAt(n, list[i]!);
        n++;
      }
      for (const mesh of meshes) {
        mesh.count = n;
        mesh.visible = n > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }
}
