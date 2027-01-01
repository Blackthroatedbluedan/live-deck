/**
 * Download CC0 assets for coastal-links golf world (run manually; files are committed).
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "worlds", "golf", "assets");
fs.mkdirSync(out, { recursive: true });

async function fetchBuf(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function phFiles(slug) {
  return (await fetch(`https://api.polyhaven.com/files/${slug}`)).json();
}

async function phHdr(slug, res = "1k") {
  const meta = await phFiles(slug);
  const url = meta.hdri?.[res]?.hdr?.url;
  if (!url) throw new Error(`No hdr ${res} for ${slug}`);
  return url;
}

async function phTexDiff(slug, res = "1k", ext = "jpg") {
  const meta = await phFiles(slug);
  const maps = meta.Diffuse ?? meta.diffuse ?? meta.basecolor ?? meta.Base ?? meta.textures?.Diffuse;
  const url = maps?.[res]?.[ext]?.url ?? maps?.[res]?.jpg?.url;
  if (!url) throw new Error(`No diffuse ${res} for ${slug}`);
  return url;
}

async function phTexNor(slug, res = "1k") {
  const meta = await phFiles(slug);
  const maps = meta.nor_gl ?? meta.Normal ?? meta.normal ?? meta.NormalGL;
  const url = maps?.[res]?.jpg?.url ?? maps?.[res]?.png?.url;
  if (!url) throw new Error(`No normal for ${slug}`);
  return url;
}

const jobs = [
  { name: "sky-hdri-1k.hdr", url: () => phHdr("kloofendal_48d_partly_cloudy", "1k") },
  { name: "grass-fairway.jpg", url: () => phTexDiff("leafy_grass", "1k") },
  { name: "grass-rough.jpg", url: () => phTexDiff("withered_grass", "1k") },
  { name: "sand.jpg", url: () => phTexDiff("coast_sand_02", "1k") },
  { name: "rock-cliff.jpg", url: () => phTexDiff("rock_face", "1k") },
  { name: "rock-normal.jpg", url: () => phTexNor("rock_face", "1k") },
  { name: "path-dirt.jpg", url: () => phTexDiff("dirt", "1k") },
  {
    name: "water-normal-512.jpg",
    url: "https://raw.githubusercontent.com/mrdoob/three.js/r171/examples/textures/waternormals.jpg",
  },
];

for (const job of jobs) {
  const dest = path.join(out, job.name);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 500) {
    console.log(`skip ${job.name} (${fs.statSync(dest).size} bytes)`);
    continue;
  }
  const url = typeof job.url === "function" ? await job.url() : job.url;
  console.log(`fetch ${job.name}`);
  const buf = await fetchBuf(url);
  fs.writeFileSync(dest, buf);
}

console.log("Done — assets in", out);
for (const f of fs.readdirSync(out)) {
  const p = path.join(out, f);
  console.log(`  ${f}: ${(fs.statSync(p).size / 1024).toFixed(1)} KB`);
}