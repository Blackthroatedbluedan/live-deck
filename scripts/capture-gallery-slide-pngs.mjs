import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const galleryHtml = path.join(root, "examples", "dist", "lumen-chart-gallery.html");
const outRoot = process.argv[2] || "/opt/cursor/artifacts/charts-v2-step2";
const slideIndices = (process.argv[3] || "1,2,3,4,5,6,7,11")
  .split(",")
  .map((x) => parseInt(x, 10));

if (!fs.existsSync(galleryHtml)) {
  console.error("Missing gallery HTML");
  process.exit(1);
}

async function snap(page, vp, label, slideIndex) {
  await page.evaluate((idx) => window.__LIVE_DECK__.goTo(idx), slideIndex);
  await page.waitForTimeout(200);
  const dir = path.join(outRoot, label);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `slide-${slideIndex + 1}.png`);
  await page.screenshot({ path: file });
  console.log(file);
}

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

for (const vp of [
  { label: "phone-390x844@2x", width: 390, height: 844, dpr: 2 },
  { label: "laptop-1440x900", width: 1440, height: 900, dpr: 1 },
]) {
  const page = await browser.newPage({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.dpr,
  });
  await page.goto("file://" + galleryHtml + "?test=1", { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });
  for (const idx of slideIndices) {
    await snap(page, vp, vp.label, idx);
  }
  await page.close();
}

await browser.close();