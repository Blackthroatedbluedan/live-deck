import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const engineDir = path.join(root, "engine");
const examplesDir = path.join(root, "examples");
const outDir = path.join(examplesDir, "dist");
fs.mkdirSync(outDir, { recursive: true });

const buildMod = await import(pathToFileURL(path.join(root, "dist", "build-html.js")).href);
const { writeDeckHtml } = buildMod;

const sources = fs.readdirSync(examplesDir).filter((f) => /\.(json|ya?ml)$/i.test(f));
if (!sources.length) {
  console.error("No deck files in examples/");
  process.exit(1);
}

for (const src of sources) {
  const inPath = path.join(examplesDir, src);
  const base = src.replace(/\.(json|ya?ml)$/i, "");
  const outPath = path.join(outDir, `${base}.html`);
  const { sizeKb } = writeDeckHtml(inPath, outPath, engineDir);
  console.log(`${base}.html (${sizeKb} KB)`);
}