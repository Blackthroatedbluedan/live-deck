import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const galleryHtml = path.join(root, "examples", "dist", "lumen-chart-gallery.html");

if (!fs.existsSync(galleryHtml)) {
  console.error("Missing examples/dist/lumen-chart-gallery.html — run npm run build:examples");
  process.exit(1);
}

const VIEWPORTS = [
  { name: "laptop", width: 1440, height: 900 },
  { name: "mobile-portrait", width: 390, height: 844 },
];

const SLIDE_WAIT_MS = 3500;

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

let failures = 0;

for (const vp of VIEWPORTS) {
  const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
  await page.goto("file://" + galleryHtml, { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });

  const total = await page.evaluate(() => window.__LIVE_DECK__.totalSlides);

  for (let i = 0; i < total; i++) {
    if (i > 0) {
      await page.keyboard.press("ArrowRight");
    }
    await page.waitForTimeout(SLIDE_WAIT_MS);

    const m = await page.evaluate(() => window.__LIVE_DECK__.measureSlide());
    if (m.holoOcclusionOk === false) {
      failures++;
      console.error(`FAIL ${vp.name} slide ${i + 1} (${m.slideId}) holo occludes chart`);
    }
    const holo = await page.evaluate(() => {
      const el = document.querySelector(".holo-panel-outer");
      if (!el) return { area: 0, display: "none" };
      const r = el.getBoundingClientRect();
      return { area: r.width * r.height, display: getComputedStyle(el).display };
    });
    if (m.holoOcclusionOk !== undefined && holo.display !== "none" && holo.area > 200) {
      failures++;
      console.error(
        `FAIL ${vp.name} slide ${i + 1} (${m.slideId}) holo panel visible (area=${Math.round(holo.area)})`,
      );
    }
  }

  await page.close();
}

await browser.close();

if (failures) {
  console.error(`\n${failures} viewer holo-occlusion failure(s)`);
  process.exit(1);
}
console.log(`OK — gallery viewer holo checks (${VIEWPORTS.length} viewports, real HTML, keyboard nav)`);