import { chromium } from "playwright";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const gallery = path.join(root, "examples", "dist", "lumen-chart-gallery.html");
const out = process.argv[2] || "/opt/cursor/artifacts/charts-v2-step4";
const slides = (process.argv[3] || "2,8,3,11").split(",").map((x) => parseInt(x, 10));

fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

for (const vp of [
  { name: "phone-390x844@2x", width: 390, height: 844, dpr: 2 },
  { name: "laptop-1440x900", width: 1440, height: 900, dpr: 1 },
]) {
  const page = await browser.newPage({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.dpr,
  });
  await page.goto("file://" + gallery + "?test=1", { waitUntil: "load" });
  await page.waitForFunction(() => window.__LIVE_DECK__);
  for (const idx of slides) {
    await page.evaluate((i) => window.__LIVE_DECK__.goTo(i, 99), idx);
    await page.waitForTimeout(200);
    const file = path.join(out, vp.name, `slide-${idx + 1}.png`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await page.screenshot({ path: file });
    console.log(file);
  }
  await page.close();
}

await browser.close();
fs.copyFileSync(gallery, path.join(out, "lumen-chart-gallery.html"));