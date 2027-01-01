import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const deck = path.join(root, "examples", "dist", "lumen-chart-gallery.html");
const outDir =
  process.env.CHART_SHOT_DIR || path.join(root, "docs", "images", "charts");
fs.mkdirSync(outDir, { recursive: true });
for (const f of fs.readdirSync(outDir)) {
  if (f.endsWith(".webm")) fs.unlinkSync(path.join(outDir, f));
}

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: { dir: outDir, size: { width: 1440, height: 900 } },
});
const page = await context.newPage();
await page.goto("file://" + deck, { waitUntil: "load", timeout: 120000 });
await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });
await page.evaluate(() => window.__LIVE_DECK__.goTo(13, 99));
await page.waitForTimeout(9000);

await context.close();
await browser.close();

const webms = fs.readdirSync(outDir).filter((f) => f.endsWith(".webm"));
if (webms.length) {
  const src = path.join(outDir, webms[webms.length - 1]);
  const dest = path.join(outDir, "chart-bar-race-demo.webm");
  fs.renameSync(src, dest);
  for (const f of fs.readdirSync(outDir)) {
    if (f.endsWith(".webm") && f !== "chart-bar-race-demo.webm") {
      fs.unlinkSync(path.join(outDir, f));
    }
  }
  console.log("Wrote", dest, fs.statSync(dest).size, "bytes");
}