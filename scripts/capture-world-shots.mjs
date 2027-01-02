/**
 * Screenshot each world example at phone portrait, phone landscape, and laptop.
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, "examples", "dist");
const outDir =
  process.env.WORLD_SHOTS_OUT || path.join(root, "artifacts", "world-shots");
fs.mkdirSync(outDir, { recursive: true });

const worlds = ["lumen-world-golf", "lumen-world-assembly", "lumen-world-office"];
const viewports = [
  { tag: "phone-390x844", width: 390, height: 844 },
  { tag: "laptop-1440x900", width: 1440, height: 900 },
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
    await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });
    await page.waitForTimeout(2000);
    const total = await page.evaluate(() => window.__LIVE_DECK__.totalSlides);
    for (let i = 0; i < total; i++) {
      await page.evaluate((idx) => window.__LIVE_DECK__.goTo(idx, 99), i);
      await page.waitForTimeout(vp.width < 500 ? 1200 : 600);
      for (let f = 0; f < 5; f++) {
        await page.evaluate(async () => {
          await new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          );
        });
      }
      const slideId = await page.evaluate(
        () => window.__LIVE_DECK__.measureSlide().slideId,
      );
      const safeId = String(slideId).replace(/[^a-z0-9_-]+/gi, "-");
      const shot = path.join(
        outDir,
        `${base}-${vp.tag}-slide-${String(i + 1).padStart(2, "0")}-${safeId}.png`,
      );
      await page.screenshot({ path: shot });
    }
    await page.close();
  }
}

await browser.close();
console.log(`World shots OK — ${outDir}`);