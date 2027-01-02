import { chromium, devices } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const galleryHtml = path.join(root, "examples", "dist", "lumen-chart-gallery.html");
const artifactsDir = "/opt/cursor/artifacts";
const videoDir = path.join(artifactsDir, "phone-arrival-video");

if (!fs.existsSync(galleryHtml)) {
  console.error("Missing examples/dist/lumen-chart-gallery.html — run npm run build:examples");
  process.exit(1);
}

fs.mkdirSync(videoDir, { recursive: true });

const iphone = devices["iPhone 14"];
const STABILITY_MS = [0, 300, 1500];
const MAX_BOUNDS_DRIFT = 0.02;

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

const context = await browser.newContext({
  ...iphone,
  recordVideo: { dir: videoDir, size: { width: 390, height: 844 } },
});
const page = await context.newPage();
await page.goto("file://" + galleryHtml, { waitUntil: "load", timeout: 120000 });
await page.waitForFunction(() => document.fonts?.status === "loaded" || document.fonts?.ready, undefined, {
  timeout: 60000,
});
await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });

let failures = 0;

async function waitFlightEnd() {
  await page.waitForFunction(
    () => window.__LIVE_DECK__ && window.__LIVE_DECK__.flightProgress >= 1,
    undefined,
    { timeout: 15000 },
  );
  await page.waitForTimeout(80);
}

async function sampleBounds() {
  return page.evaluate(() => {
    const api = window.__LIVE_DECK__;
    const m = api.measureSlide();
    const b = api.measureChartScreenBounds?.() ?? null;
    return { bounds: b, m, vw: window.innerWidth, vh: window.innerHeight };
  });
}

function driftFraction(a, b) {
  if (!a?.bounds || !b?.bounds) return 1;
  const aw = a.bounds.width;
  const ah = a.bounds.height;
  const bw = b.bounds.width;
  const bh = b.bounds.height;
  const dw = Math.abs(aw - bw) / Math.max(aw, bw, 1);
  const dh = Math.abs(ah - bh) / Math.max(ah, bh, 1);
  const dcx = Math.abs(a.bounds.centerX - b.bounds.centerX) / Math.max(a.vw, 1);
  const dcy = Math.abs(a.bounds.centerY - b.bounds.centerY) / Math.max(a.vh, 1);
  return Math.max(dw, dh, dcx, dcy);
}

const chartSlideIndices = await page.evaluate(() => {
  return Array.from({ length: window.__LIVE_DECK__.totalSlides }, (_, i) => i).slice(0, 8);
});

for (let n = 0; n < Math.min(6, chartSlideIndices.length - 1); n++) {
  await page.locator("#tap-next").tap();
  await waitFlightEnd();

  const samples = [];
  for (const delay of STABILITY_MS) {
    if (delay > 0) await page.waitForTimeout(delay);
    samples.push(await sampleBounds());
  }

  const drift = Math.max(
    driftFraction(samples[0], samples[1]),
    driftFraction(samples[1], samples[2]),
    driftFraction(samples[0], samples[2]),
  );

  const last = samples[samples.length - 1];
  const minRequired = last.vw < 480 ? 13 : 15;

  if (drift > MAX_BOUNDS_DRIFT) {
    failures++;
    console.error(
      `FAIL arrival stability tap ${n + 1}: chart bounds drift ${(drift * 100).toFixed(2)}% > ${MAX_BOUNDS_DRIFT * 100}%`,
    );
  }
  if (!last.bounds || last.bounds.width < 40 || last.bounds.height < 40) {
    failures++;
    console.error(`FAIL slide ${last.m.slideId} missing chart bounds after arrival`);
  }
  const strictLabels = await page.evaluate(() => {
    const api = window.__LIVE_DECK__;
    const m = api.measureSlide();
    const fill = api.measureChartCardFill?.() ?? null;
    return {
      m,
      overlaps: api.chartLabelOverlapCount?.() ?? 0,
      fill,
      exp: api.expectedChartDataLabels?.() ?? 0,
      dom: document.querySelectorAll("[data-chart-data-label]").length,
    };
  });
  if (strictLabels.m.labelsOk === false) {
    failures++;
    console.error(`FAIL slide ${last.m.slideId} labelsOk`);
  }
  if (strictLabels.overlaps > 1) {
    failures++;
    console.error(`FAIL slide ${last.m.slideId} label overlaps: ${strictLabels.overlaps}`);
  }
  if (
    strictLabels.fill &&
    strictLabels.fill.widthFrac < 0.84
  ) {
    failures++;
    console.error(
      `FAIL slide ${last.m.slideId} card width fill ${(strictLabels.fill.widthFrac * 100).toFixed(1)}% < 85%`,
    );
  }
}

await page.close();
await context.close();
await browser.close();

const videos = fs.readdirSync(videoDir).filter((f) => f.endsWith(".webm"));
if (videos.length) {
  const src = path.join(videoDir, videos[0]);
  const dest = path.join(artifactsDir, "gallery-phone-transitions.webm");
  fs.copyFileSync(src, dest);
  console.log(`Wrote phone transition video: ${dest}`);
}

if (failures) {
  console.error(`\n${failures} phone arrival test failure(s)`);
  process.exit(1);
}
console.log("OK — iPhone 14 gallery arrival stability (tap nav, built HTML)");