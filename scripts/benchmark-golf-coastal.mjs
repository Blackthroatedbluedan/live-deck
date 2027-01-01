/**
 * Phone-profile draw calls / tris at busiest chart stop + averaged FPS.
 */
import { chromium, devices } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import yaml from "js-yaml";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = path.join(root, "examples", "dist", "golf-demo.html");
const deck = yaml.load(fs.readFileSync(path.join(root, "examples", "golf-demo.yaml"), "utf8"));

if (!fs.existsSync(html)) {
  console.error("Missing golf-demo.html — run npm run build:examples");
  process.exit(1);
}

const busiest = deck.slides.findIndex((s) => s.type === "bar-race");
const target = busiest >= 0 ? busiest : 2;

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});
const iphone = devices["iPhone 14"];
const ctx = await browser.newContext({ ...iphone });
const page = await ctx.newPage();
await page.goto(`file://${html}`, { waitUntil: "load", timeout: 120000 });
await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });

while ((await page.evaluate(() => window.__LIVE_DECK__.currentIndex)) < target) {
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(
    () => window.__LIVE_DECK__.flightProgress >= 1 && !window.__LIVE_DECK__.flying,
    undefined,
    { timeout: 120000 },
  );
  await page.waitForTimeout(2600);
}

const stats = await page.evaluate(() => window.__LIVE_DECK__.measureRendererStats());
const fps = await page.evaluate(() => window.__LIVE_DECK__.measureFrameFps(2800));
const slideId = deck.slides[target]?.id ?? String(target + 1);

await ctx.close();
await browser.close();

const report = {
  slideIndex: target,
  slideId,
  drawCalls: stats.drawCalls,
  triangles: stats.triangles,
  phoneFps: Math.round(fps * 10) / 10,
};
console.log(JSON.stringify(report, null, 2));

const outDir = path.join(root, "artifacts", "golf-demo-real-nav");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "coastal-benchmark.json"), JSON.stringify(report, null, 2));