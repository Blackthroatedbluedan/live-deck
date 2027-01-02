import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const deck = path.join(root, "examples", "dist", "lumen-arc-overview.html");
const outDir = path.join(root, "docs", "images");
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

// Fly hop (1→2), warp to section (0→1), warp jump to KPI (2→5)
await page.evaluate(() => window.__LIVE_DECK__.goTo(0, 99));
await page.waitForTimeout(1200);
await page.evaluate(() => window.__LIVE_DECK__.goTo(1, 99));
await page.waitForTimeout(1800);
await page.evaluate(() => window.__LIVE_DECK__.goTo(2, 99));
await page.waitForTimeout(1800);
await page.evaluate(() => window.__LIVE_DECK__.goTo(5, 99));
await page.waitForTimeout(2200);

await context.close();
await browser.close();

const webms = fs.readdirSync(outDir).filter((f) => f.endsWith(".webm"));
if (webms.length) {
  const src = path.join(outDir, webms[webms.length - 1]);
  const dest = path.join(outDir, "lumen-flight-demo.webm");
  fs.renameSync(src, dest);
  for (const f of fs.readdirSync(outDir)) {
    if (f.endsWith(".webm") && f !== "lumen-flight-demo.webm") fs.unlinkSync(path.join(outDir, f));
  }
  console.log("Wrote", dest, fs.statSync(dest).size, "bytes");
}