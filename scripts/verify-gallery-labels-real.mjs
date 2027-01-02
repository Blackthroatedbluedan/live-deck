/** Real navigation label sanity — not ?test=1. Fails if category labels collapse. */
import { chromium } from "playwright";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const galleryHtml = path.join(root, "examples", "dist", "lumen-chart-gallery.html");
/** slide index -> min visible category labels */
const MIN_CAT = {
  1: 3,
  2: 3,
  4: 2,
  5: 3,
  6: 3,
  7: 3,
  8: 4,
  9: 3,
  10: 2,
  11: 3,
  13: 4,
};

async function runVp(width, height, dpr, label) {
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader"],
  });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpr });
  await page.goto(`file://${galleryHtml}`);
  await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });
  const fails = [];
  for (let s = 0; s < 15; s++) {
    if (s) await page.keyboard.press("ArrowRight");
    await page.waitForFunction(
      () => window.__LIVE_DECK__.flightProgress >= 1 && !window.__LIVE_DECK__.flying,
      undefined,
      { timeout: 120000 },
    );
    await page.waitForTimeout(250);
    const min = MIN_CAT[s];
    if (min == null) continue;
    const count = await page.evaluate(() => {
      let n = 0;
      document.querySelectorAll(".chart-3d-label-category").forEach((el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        if (s.visibility !== "hidden" && s.display !== "none" && r.width > 2 && r.height > 2) n++;
      });
      return n;
    });
    if (count < min) fails.push(`${label} slide ${s + 1}: ${count} category labels (need ${min})`);
  }
  await browser.close();
  return fails;
}

const all = [
  ...(await runVp(390, 844, 2, "phone")),
  ...(await runVp(1440, 900, 1, "laptop")),
];
if (all.length) {
  console.error(all.join("\n"));
  process.exit(1);
}
console.log("label counts OK");