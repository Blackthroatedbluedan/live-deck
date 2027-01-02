/**
 * Packs the quantised office meshes into one container: meshopt streams, deflated.
 *
 * node pack.mjs <work dir> <output .bin>
 *
 * Inflated layout: uint32 header length, JSON header, padding to 4 bytes, then the compressed streams.
 */
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";

const [work, output] = process.argv.slice(2);
const FAR_ERROR = 0.02;
const FAR_SHARE = 0.16;
const FAR_LEAVES = 0.34;
/** Street props are only ever seen from across the street. */
const PROP_SHARE = 0.34;
const PROP_ERROR = 0.012;
const STRIDES = { position: 8, normal: 4, uv: 4, light: 4 };

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
MeshoptSimplifier.useExperimentalFeatures = true;

const chunks = [];
let offset = 0;
function push(bytes) {
  const entry = { offset, length: bytes.length };
  const padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4);
  padded.set(bytes);
  chunks.push(padded);
  offset += padded.length;
  return entry;
}

function readMesh({ file, vertices, triangles }) {
  const raw = fs.readFileSync(path.join(work, file));
  const bytes = new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const streams = {};
  let at = 0;
  for (const [name, stride] of Object.entries(STRIDES)) {
    streams[name] = bytes.slice(at, at + vertices * stride);
    at += vertices * stride;
  }
  return { streams, index: new Uint32Array(bytes.buffer, at, triangles * 3).slice() };
}

function packIndex(index, vertexCount) {
  const size = vertexCount > 65535 ? 4 : 2;
  const source = size === 4 ? index : Uint16Array.from(index);
  const data = MeshoptEncoder.encodeGltfBuffer(new Uint8Array(source.buffer, source.byteOffset, source.byteLength), index.length, size, "TRIANGLES");
  return { ...push(data), count: index.length, size };
}

function simplify(mesh, index, vertices, share, error) {
  const quantised = new Uint16Array(mesh.streams.position.buffer);
  const positions = new Float32Array(vertices * 3);
  for (let v = 0; v < vertices; v++) {
    positions[v * 3] = (quantised[v * 4] / 65535) * 22;
    positions[v * 3 + 1] = (quantised[v * 4 + 1] / 65535) * 10;
    positions[v * 3 + 2] = (quantised[v * 4 + 2] / 65535) * 16;
  }
  const attributes = new Float32Array(vertices * 5);
  const uv = new Uint16Array(mesh.streams.uv.buffer);
  for (let v = 0; v < vertices; v++) {
    attributes[v * 5] = uv[v * 2] / 65535;
    attributes[v * 5 + 1] = uv[v * 2 + 1] / 65535;
    for (let c = 0; c < 3; c++) attributes[v * 5 + 2 + c] = mesh.streams.light[v * 4 + c] / 255;
  }
  const target = Math.floor((index.length / 3) * share) * 3;
  return MeshoptSimplifier.simplifyWithAttributes(index, positions, 3, attributes, 5, [2, 2, 0.15, 0.15, 0.15], null, target, error, ["Permissive", "Prune"])[0];
}

/** Triangles after `index.length - frame * 3` are structure that the far version keeps as is. */
function farIndex(mesh, info, leafy) {
  const split = mesh.index.length - info.frame * 3;
  const detail = mesh.index.subarray(0, split);
  const frame = mesh.index.subarray(split);
  if (leafy) {
    const kept = [];
    let seed = 7;
    for (let i = 0; i < detail.length; i += 3) {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      if (seed / 2 ** 32 < FAR_LEAVES) kept.push(detail[i], detail[i + 1], detail[i + 2]);
    }
    return Uint32Array.from(kept);
  }
  const simple = simplify(mesh, detail, info.vertices, FAR_SHARE, FAR_ERROR);
  const joined = new Uint32Array(simple.length + frame.length);
  joined.set(simple);
  joined.set(frame, simple.length);
  return joined;
}

/** Packs one mesh. With `far`, a lighter index list over the same vertices goes along. */
function packMesh(label, info, far) {
  const mesh = readMesh(info);
  if (!far) mesh.index = simplify(mesh, mesh.index, info.vertices, PROP_SHARE, PROP_ERROR);
  const lists = [mesh.index, ...(far ? [farIndex(mesh, info, far === "leaves")] : [])];
  const all = new Uint32Array(lists.reduce((sum, list) => sum + list.length, 0));
  lists.reduce((at, list) => (all.set(list, at), at + list.length), 0);
  const [remap, used] = MeshoptEncoder.reorderMesh(all.slice(), true, true);
  const [near, distant] = lists.map((list) => packIndex(list.map((v) => remap[v]), used));
  const packed = { vertices: used, near, far: distant };
  for (const [stream, stride] of Object.entries(STRIDES)) {
    const moved = new Uint8Array(used * stride);
    const source = mesh.streams[stream];
    for (let v = 0; v < info.vertices; v++) {
      if (remap[v] === 0xffffffff) continue;
      moved.set(source.subarray(v * stride, v * stride + stride), remap[v] * stride);
    }
    packed[stream] = push(MeshoptEncoder.encodeGltfBuffer(moved, used, stride, "ATTRIBUTES"));
  }
  console.log(`${label}: ${used} vertices, ${near.count / 3} triangles${distant ? ` near, ${distant.count / 3} far` : ""}`);
  return packed;
}

const { rooms, street } = JSON.parse(fs.readFileSync(path.join(work, "meshes.json"), "utf8"));
for (const [name, room] of Object.entries(rooms)) {
  room.solid = packMesh(`${name}/solid`, room.solid, "simplified");
  if (room.foliage) room.foliage = packMesh(`${name}/foliage`, room.foliage, "leaves");
}
for (const [name, prop] of Object.entries(street)) street[name] = packMesh(name, prop);

let header = JSON.stringify({ rooms, street });
header += " ".repeat((4 - ((header.length + 4) % 4)) % 4);
const head = Buffer.alloc(4);
head.writeUInt32LE(header.length);
fs.writeFileSync(output, zlib.deflateSync(Buffer.concat([head, Buffer.from(header, "latin1"), ...chunks]), { level: 9 }));
console.log(`${path.basename(output)}: ${Math.round(fs.statSync(output).size / 1024)} KB`);
