/**
 * Screenshot each world example at phone portrait, phone landscape, and laptop.
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, "examples", "dist");
const outDir = path.join(root, "artifacts", "world-shots");
fs.mkdirSync(outDir, { recursive: true });

const worlds = ["lumen-world-golf", "lumen-world-assembly", "lumen-world-office"];
const viewports = [
  { tag: "phone", width: 390, height: 844 },
  { tag: "phone-land", width: 844, height: 390 },
  { tag: "laptop", width: 1440, height: 900 },
];

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

for (const base of worlds) {
  const html = path.join(dist, `${base}.html`);
  if (!fs.existsSync(html)) {
    console.error(`Missing ${html} — run npm run build:examples`);
    process.exit(1);
  }
  const url = "file://" + html;
  for (const vp of viewports) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    await page.goto(url, { waitUntil: "load", timeout: 120000 });
    await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 30000 });
    await page.waitForTimeout(2000);
    const total = await page.evaluate(() => window.__LIVE_DECK__.totalSlides);
    for (let i = 0; i < Math.min(total, 4); i++) {
      await page.evaluate((idx) => window.__LIVE_DECK__.goTo(idx, 99), i);
      await page.waitForTimeout(vp.width < 500 ? 1200 : 600);
      const shot = path.join(outDir, `${base}-${vp.tag}-slide-${i + 1}.png`);
      await page.screenshot({ path: shot });
    }
    await page.close();
  }
}

await browser.close();
console.log(`World shots OK — ${outDir}`);