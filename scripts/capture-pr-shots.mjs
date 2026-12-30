import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const deck = path.join(root, "examples", "dist", "lumen-arc-overview.html");
const outDir = path.join(root, "docs", "images");
fs.mkdirSync(outDir, { recursive: true });

const shots = [
  { file: "lumen-laptop-title.png", vp: { width: 1440, height: 900 }, slide: 0, id: "intro" },
  { file: "lumen-laptop-bullets.png", vp: { width: 1440, height: 900 }, slide: 2, id: "pillars" },
  { file: "lumen-laptop-kpi.png", vp: { width: 1440, height: 900 }, slide: 5, id: "kpi" },
  { file: "lumen-laptop-two-col.png", vp: { width: 1440, height: 900 }, slide: 3, id: "split" },
  { file: "lumen-phone-title.png", vp: { width: 390, height: 844 }, slide: 0, id: "intro" },
  { file: "lumen-phone-kpi.png", vp: { width: 390, height: 844 }, slide: 5, id: "kpi" },
  { file: "lumen-landscape-bullets.png", vp: { width: 844, height: 390 }, slide: 2, id: "pillars" },
];

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

for (const s of shots) {
  const page = await browser.newPage({ viewport: s.vp });
  await page.goto("file://" + deck + "?test=1", { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 30000 });
  await page.evaluate((idx) => window.__LIVE_DECK__.goTo(idx, 99), s.slide);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(outDir, s.file) });
  await page.close();
  console.log("wrote", s.file);
}

await browser.close();