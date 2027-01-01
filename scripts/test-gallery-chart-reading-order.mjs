import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import yaml from "js-yaml";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const galleryHtml = path.join(root, "examples", "dist", "lumen-chart-gallery.html");
const deckYaml = path.join(root, "examples", "lumen-chart-gallery.yaml");
const CHART_TYPES = new Set([
  "bar",
  "line-area",
  "pie",
  "scatter",
  "waterfall",
  "gauge",
  "table",
  "timeline",
  "comparison",
  "process",
  "funnel",
  "bar-race",
]);

const deck = yaml.load(fs.readFileSync(deckYaml, "utf8"));

if (!fs.existsSync(galleryHtml)) {
  console.error("Missing examples/dist/lumen-chart-gallery.html — run npm run build:examples");
  process.exit(1);
}

function categoryCount(slide) {
  switch (slide?.type) {
    case "bar":
      return slide.categories.length;
    case "line-area":
      return slide.labels.length;
    case "table":
      return slide.headers.length;
    case "timeline":
      return slide.events.length;
    case "process":
      return slide.steps.length;
    case "comparison":
      return slide.items.length;
    case "waterfall":
      return slide.steps.length;
    default:
      return 0;
  }
}

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

for (const vp of [
  { name: "phone", width: 390, height: 844 },
  { name: "laptop", width: 1440, height: 900 },
]) {
  const page = await browser.newPage({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.name === "phone" ? 2 : 1,
  });
  const url = "file://" + galleryHtml + "?test=1";
  await page.goto(url, { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 30000 });

  for (let i = 0; i < deck.slides.length; i++) {
    const slide = deck.slides[i];
    if (!CHART_TYPES.has(slide?.type)) continue;
    await page.evaluate((idx) => window.__LIVE_DECK__.goTo(idx), i);
    await page.waitForTimeout(120);

    if (slide?.type === "scatter") {
      const xs = await page.evaluate(() => window.__LIVE_DECK__.chartNumericAxisScreenXs());
      if (xs.length < 2) {
        throw new Error(`${vp.name} scatter: expected numeric axis ticks`);
      }
      for (let k = 0; k < xs.length - 1; k++) {
        if (!(xs[k] < xs[k + 1] - 0.5)) {
          throw new Error(
            `${vp.name} scatter: tick ${k} x ${xs[k]} >= tick ${k + 1} x ${xs[k + 1]}`,
          );
        }
      }
      continue;
    }

    const n = categoryCount(slide);
    if (n < 2) continue;

    if (slide?.type === "timeline" && vp.width < 420) {
      const ys = await page.evaluate(() => window.__LIVE_DECK__.chartCategoryScreenYs());
      if (ys.length < 2) continue;
      for (let k = 0; k < ys.length - 1; k++) {
        if (ys[k] > ys[k + 1] + 0.5) {
          throw new Error(
            `${vp.name} timeline slide ${i + 1}: event ${k} y ${ys[k]} below event ${k + 1} y ${ys[k + 1]}`,
          );
        }
      }
      continue;
    }

    const xs = await page.evaluate(() => window.__LIVE_DECK__.chartCategoryScreenXs());
    if (xs.length < 2) continue;
    for (let k = 0; k < xs.length - 1; k++) {
      if (!(xs[k] < xs[k + 1] - 1)) {
        throw new Error(
          `${vp.name} slide ${i + 1} (${slide.id}): category ${k} screen-x ${xs[k]} >= ${xs[k + 1]} (${k + 1})`,
        );
      }
    }
  }
  await page.close();
  console.log(`OK — chart category LTR (${vp.name})`);
}

await browser.close();
console.log("OK — gallery chart reading order (screen-x)");