#!/usr/bin/env node
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const engineDir = path.join(root, "engine");

function ensureEngine() {
  const bundle = path.join(engineDir, "bundle.js");
  if (!fs.existsSync(bundle)) {
    console.error("Engine not built. Run: npm install && npm run build");
    process.exit(1);
  }
}

function usage() {
  console.log(`Usage: live-deck build <deck.yaml|deck.json> [-o output.html]

Build a self-contained offline HTML presentation (3D world + slide overlay).
Worlds: dark-space (default), golf, assembly, office, clean. See schema/deck.schema.json for content format.`);
}

const args = process.argv.slice(2);
if (args[0] !== "build" || !args[1]) {
  usage();
  process.exit(args[0] === "help" || args[0] === "--help" ? 0 : 1);
}

const deckPath = path.resolve(args[1]);
let outPath = deckPath.replace(/\.(json|ya?ml)$/i, ".html");
const oIdx = args.indexOf("-o");
if (oIdx !== -1 && args[oIdx + 1]) {
  outPath = path.resolve(args[oIdx + 1]);
}

ensureEngine();

const buildMod = await import(pathToFileURL(path.join(root, "dist", "build-html.js")).href);
const { writeDeckHtml } = buildMod;
const { sizeKb } = writeDeckHtml(deckPath, outPath, engineDir);
console.log(`Wrote ${outPath} (${sizeKb} KB)`);