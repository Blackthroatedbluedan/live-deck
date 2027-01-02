/**
 * Unpacks a meshopt + KTX2 compressed GLB into plain arrays that scripts/bake-assembly-assets.py can edit.
 * Usage: node scripts/assembly/unpack.mjs model.glb outDir
 * Writes scene.json, scene.bin (float32 / uint32 arrays) and one raw RGBA file per image.
 */
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import * as THREE from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const basisDir = path.join(root, "node_modules/three/examples/jsm/libs/basis");
const BASIS = new Function("require", "__filename", "__dirname", "module", "exports",
  fs.readFileSync(path.join(basisDir, "basis_transcoder.js"), "utf8") + ";return BASIS;")(
  require, path.join(basisDir, "basis_transcoder.js"), basisDir, {}, {});
const basis = await BASIS({ wasmBinary: fs.readFileSync(path.join(basisDir, "basis_transcoder.wasm")) });
basis.initializeBasis();
await MeshoptDecoder.ready;
const RGBA32 = 13;

const [input, outDir] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const glb = fs.readFileSync(input);
const jsonLength = glb.readUInt32LE(12);
const doc = JSON.parse(glb.subarray(20, 20 + jsonLength).toString());
const bin = new Uint8Array(glb.subarray(28 + jsonLength));

const views = doc.bufferViews.map((view) => {
  const ext = view.extensions?.EXT_meshopt_compression;
  if (!ext) return bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
  const out = new Uint8Array(ext.count * ext.byteStride);
  const start = ext.byteOffset ?? 0;
  MeshoptDecoder.decodeGltfBuffer(out, ext.count, ext.byteStride, bin.subarray(start, start + ext.byteLength), ext.mode, ext.filter ?? "NONE");
  return out;
});

const TYPES = { 5120: [Int8Array, 127], 5121: [Uint8Array, 255], 5122: [Int16Array, 32767], 5123: [Uint16Array, 65535], 5125: [Uint32Array, 1], 5126: [Float32Array, 1] };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function read(index) {
  const acc = doc.accessors[index];
  const [Type, max] = TYPES[acc.componentType];
  const n = WIDTH[acc.type];
  const view = views[acc.bufferView];
  const stride = doc.bufferViews[acc.bufferView].byteStride ?? n * Type.BYTES_PER_ELEMENT;
  const out = new Float64Array(acc.count * n);
  const copy = new Uint8Array(view).buffer;
  for (let i = 0; i < acc.count; i++) {
    const row = new Type(copy, (acc.byteOffset ?? 0) + i * stride, n);
    for (let k = 0; k < n; k++) out[i * n + k] = acc.normalized ? Math.max(row[k] / max, -1) : row[k];
  }
  return out;
}

const chunks = [];
let offset = 0;
function push(array) {
  const buf = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
  chunks.push(buf);
  const at = offset;
  offset += buf.length;
  return [at, array.length];
}

const nodes = [];
const prims = [];
const v = new THREE.Vector3();
function walk(index, parent, parentMatrix) {
  const node = doc.nodes[index];
  const local = new THREE.Matrix4();
  if (node.matrix) local.fromArray(node.matrix);
  else local.compose(new THREE.Vector3(...(node.translation ?? [0, 0, 0])), new THREE.Quaternion(...(node.rotation ?? [0, 0, 0, 1])), new THREE.Vector3(...(node.scale ?? [1, 1, 1])));
  const world = parentMatrix.clone().multiply(local);
  const id = nodes.length;
  nodes.push({ name: node.name ?? `node${index}`, parent, origin: new THREE.Vector3().setFromMatrixPosition(world).toArray(), mesh: node.mesh !== undefined });
  if (node.mesh !== undefined) {
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(world);
    for (const prim of doc.meshes[node.mesh].primitives) {
      const pos = read(prim.attributes.POSITION);
      const nor = read(prim.attributes.NORMAL);
      for (let i = 0; i < pos.length; i += 3) {
        v.fromArray(pos, i).applyMatrix4(world).toArray(pos, i);
        v.fromArray(nor, i).applyMatrix3(normalMatrix).normalize().toArray(nor, i);
      }
      const uv = prim.attributes.TEXCOORD_0 !== undefined ? read(prim.attributes.TEXCOORD_0) : new Float64Array((pos.length / 3) * 2);
      const idx = prim.indices !== undefined ? read(prim.indices) : Float64Array.from({ length: pos.length / 3 }, (_, i) => i);
      prims.push({ node: id, material: prim.material ?? -1, pos: push(Float32Array.from(pos)), nor: push(Float32Array.from(nor)), uv: push(Float32Array.from(uv)), idx: push(Uint32Array.from(idx)) });
    }
  }
  for (const child of node.children ?? []) walk(child, id, world);
}
for (const i of doc.scenes[doc.scene ?? 0].nodes) walk(i, -1, new THREE.Matrix4());

const images = (doc.images ?? []).map((image, i) => {
  const file = new basis.KTX2File(new Uint8Array(views[image.bufferView]));
  file.startTranscoding();
  const { origWidth: width, origHeight: height } = file.getImageLevelInfo(0, 0, 0);
  const dst = new Uint8Array(file.getImageTranscodedSizeInBytes(0, 0, 0, RGBA32));
  if (!file.transcodeImage(dst, 0, 0, 0, RGBA32, 0, -1, -1)) throw new Error(`cannot decode ${image.name}`);
  const alpha = file.getHasAlpha();
  file.close();
  file.delete();
  fs.writeFileSync(path.join(outDir, `img${i}.rgba`), dst);
  return { name: image.name, width, height, alpha };
});

const source = (ref) => {
  if (!ref) return null;
  const tex = doc.textures[ref.index];
  return tex.extensions?.KHR_texture_basisu?.source ?? tex.source;
};
const materials = (doc.materials ?? []).map((m) => {
  const pbr = m.pbrMetallicRoughness ?? {};
  const strength = m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
  return {
    name: m.name ?? "",
    color: pbr.baseColorFactor ?? [1, 1, 1, 1],
    metal: pbr.metallicFactor ?? 1,
    rough: pbr.roughnessFactor ?? 1,
    emissive: (m.emissiveFactor ?? [0, 0, 0]).map((c) => c * strength),
    map: source(pbr.baseColorTexture),
    normal: source(m.normalTexture),
    orm: source(pbr.metallicRoughnessTexture),
    alpha: m.alphaMode ?? "OPAQUE",
    cutoff: m.alphaCutoff ?? 0.5,
    glass: Boolean(m.extensions?.KHR_materials_transmission),
    double: Boolean(m.doubleSided),
  };
});

fs.writeFileSync(path.join(outDir, "scene.bin"), Buffer.concat(chunks));
fs.writeFileSync(path.join(outDir, "scene.json"), JSON.stringify({ nodes, prims, images, materials }));
