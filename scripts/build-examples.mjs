import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const examplesDir = path.join(root, "examples");
const outDir = path.join(examplesDir, "dist");
const engineDir = path.join(root, "engine");

const { writeDeckHtml } = await import(pathToFileURL(path.join(root, "dist", "build-html.js")).href);

fs.mkdirSync(outDir, { recursive: true });
const decks = fs.readdirSync(examplesDir).filter((f) => f.endsWith(".json"));
for (const deck of decks) {
  const inPath = path.join(examplesDir, deck);
  const outPath = path.join(outDir, deck.replace(/\.json$/, ".html"));
  const { sizeKb } = writeDeckHtml(inPath, outPath, engineDir);
  console.log(`${deck} → dist/${path.basename(outPath)} (${sizeKb} KB)`);
}