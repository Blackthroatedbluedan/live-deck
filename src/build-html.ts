import fs from "fs";
import path from "path";
import { loadDeckFile } from "./load-deck.js";

export interface BuildHtmlOptions {
  bundleJs: string;
  stylesCss: string;
  /** Extra script for worlds that ship textures. */
  worldAssetsJs?: string;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildHtml(deckPath: string, options: BuildHtmlOptions): string {
  const deck = loadDeckFile(deckPath);
  const title = deck.meta.title;
  const worldScript = options.worldAssetsJs ? `<script>${options.worldAssetsJs}</script>\n  ` : "";
  const deckJson = JSON.stringify(deck);
  const escapedJson = deckJson.replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="color-scheme" content="dark" />
  <title>${escapeHtml(title)}</title>
  <style>${options.stylesCss}</style>
</head>
<body>
  <div id="app">
    <div id="canvas-host"></div>
    <div id="css-host" aria-live="polite"></div>
    <div id="chart-hud" class="chart-hud" aria-live="polite"></div>
    <div id="progress" style="width:0%"></div>
    <div id="hud" aria-live="polite">1 / 1</div>
    <button type="button" id="notes-toggle" aria-label="Toggle speaker notes">Notes</button>
    <div id="nav-tap" aria-hidden="true">
      <div id="tap-back" title="Previous"></div>
      <div></div>
      <div id="tap-next" title="Next"></div>
    </div>
    <div id="controls-help">← → · swipe · Space · Home/End · Alt+N notes · F fullscreen</div>
    <aside id="presenter-panel" aria-label="Presenter notes">
      <h2>Speaker notes</h2>
      <div id="presenter-notes"></div>
      <div id="presenter-next"></div>
    </aside>
  </div>
  <script>
    globalThis.__LIVE_DECK_DATA__ = ${escapedJson};
  </script>
  ${worldScript}<script>${options.bundleJs}</script>
</body>
</html>
`;
}

export function writeDeckHtml(
  deckPath: string,
  outPath: string,
  engineDir: string,
): { sizeKb: number } {
  const world = loadDeckFile(deckPath).meta.world;
  // The clean world ships its own lightweight runtime and styles (see worlds/clean).
  const own = world === "clean" || world === "clean-studio" ? "runtime-clean" : undefined;
  const bundleJs = fs.readFileSync(path.join(engineDir, `${own ?? "bundle"}.js`), "utf8");
  const stylesCss = fs.readFileSync(path.join(engineDir, `${own ?? "styles"}.css`), "utf8");
  const worldAssets = path.join(engineDir, `world-${world}.js`);
  const worldAssetsJs = !own && fs.existsSync(worldAssets) ? fs.readFileSync(worldAssets, "utf8") : undefined;
  const html = buildHtml(deckPath, { bundleJs, stylesCss, worldAssetsJs });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html);
  return { sizeKb: Math.round(html.length / 1024) };
}