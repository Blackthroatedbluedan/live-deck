import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const deck = path.join(root, "examples", "dist", "lumen-chart-gallery.html");
const outDir =
  process.env.CHART_SHOT_DIR || path.join(root, "docs", "images", "charts");
fs.mkdirSync(outDir, { recursive: true });

const charts = [
  { id: "table", slide: 1 },
  { id: "timeline", slide: 2 },
  { id: "process", slide: 3 },
  { id: "comparison", slide: 4 },
  { id: "bar-grouped", slide: 5 },
  { id: "bar-stacked", slide: 6 },
  { id: "line-area", slide: 7 },
  { id: "pie", slide: 8 },
  { id: "waterfall", slide: 9 },
  { id: "scatter", slide: 10 },
  { id: "funnel", slide: 11 },
  { id: "gauge", slide: 12 },
  { id: "bar-race", slide: 13 },
];

const viewports = [
  { suffix: "laptop", width: 1440, height: 900 },
  { suffix: "phone-portrait", width: 390, height: 844 },
];

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

for (const vp of viewports) {
  const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
  await page.goto("file://" + deck + "?test=1", { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 30000 });

  for (const c of charts) {
    await page.evaluate((idx) => window.__LIVE_DECK__.goTo(idx, 99), c.slide);
    await page.waitForFunction(
      () => {
        const m = window.__LIVE_DECK__.measureSlide();
        return (
          m.labelsOk &&
          m.overflowOk &&
          m.visibilityOk &&
          m.worldVisibleOk &&
          m.chartOk !== false
        );
      },
      undefined,
      { timeout: 45000 },
    );
    await page.waitForTimeout(vp.suffix === "laptop" ? 600 : 400);
    const file = `chart-${c.id}-${vp.suffix}.png`;
    await page.screenshot({ path: path.join(outDir, file) });
    console.log("wrote", file);
  }
  await page.close();
}

await browser.close();
console.log("Screenshots in", outDir);