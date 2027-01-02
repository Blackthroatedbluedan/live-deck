import * as esbuild from "esbuild";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const engineDir = path.join(root, "engine");
const distDir = path.join(root, "dist");

fs.mkdirSync(engineDir, { recursive: true });
fs.mkdirSync(distDir, { recursive: true });

const css = fs.readFileSync(path.join(root, "src", "runtime", "styles.css"), "utf8");
fs.writeFileSync(path.join(engineDir, "styles.css"), css);

await esbuild.build({
  entryPoints: [path.join(root, "src", "runtime", "main.ts")],
  bundle: true,
  format: "iife",
  outfile: path.join(engineDir, "bundle.js"),
  minify: true,
  target: ["es2020"],
  legalComments: "none",
});

// Golf textures live in their own script so only golf decks carry them (see src/build-html.ts).
await esbuild.build({
  entryPoints: [path.join(root, "worlds", "golf", "asset-bundle.ts")],
  bundle: true,
  format: "iife",
  outfile: path.join(engineDir, "world-golf.js"),
  minify: true,
  target: ["es2020"],
  loader: { ".jpg": "dataurl", ".png": "dataurl", ".hdr": "dataurl", ".bin": "dataurl" },
});

// The clean world has its own runtime, so no other world carries or runs its code.
await esbuild.build({
  entryPoints: [path.join(root, "worlds", "clean", "runtime.ts")],
  bundle: true,
  format: "iife",
  outfile: path.join(engineDir, "runtime-clean.js"),
  minify: true,
  target: ["es2020"],
  legalComments: "none",
});
fs.copyFileSync(path.join(root, "worlds", "clean", "styles.css"), path.join(engineDir, "runtime-clean.css"));

await esbuild.build({
  entryPoints: [path.join(root, "src", "build-html.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: path.join(distDir, "build-html.js"),
  target: ["node18"],
});

await esbuild.build({
  entryPoints: [path.join(root, "src", "schema", "deck.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: path.join(distDir, "schema", "deck.js"),
  target: ["node18"],
});

const kb = Math.round(fs.statSync(path.join(engineDir, "bundle.js")).size / 1024);
console.log(`Engine bundle: ${kb} KB`);