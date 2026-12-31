/**
 * Real HTML gallery: composite chart screen bounds must clear viewport edges (16px).
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const galleryHtml = path.join(root, "examples", "dist", "lumen-chart-gallery.html");
const PAD = 16;

/** slide index (0-based) -> slide id for margin checks */
const PHONE_SLIDES = [
  { index: 3, id: "process", label: "launch process" },
  { index: 4, id: "compare", label: "beacon compare" },
  { index: 5, id: "bar-grouped", label: "grouped bars" },
  { index: 6, id: "bar-stacked", label: "stacked bars" },
  { index: 11, id: "funnel", label: "funnel" },
];

if (!fs.existsSync(galleryHtml)) {
  console.error("Missing gallery HTML");
  process.exit(1);
}

async function waitChartReady(page) {
  await page.waitForFunction(
    () => window.__LIVE_DECK__.flightProgress >= 1 && !window.__LIVE_DECK__.flying,
    undefined,
    { timeout: 120000 },
  );
  await page.waitForFunction(
    () => {
      const b = window.__LIVE_DECK__.chartScreenBounds?.();
      return b && b.right - b.left > 8;
    },
    undefined,
    { timeout: 15000 },
  );
}

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
});

/** ?test=1 uses the same HTML bundle; goTo runs the chart fit loop before we assert bounds. */
const url = "file://" + galleryHtml + "?test=1";
await page.goto(url, { waitUntil: "load", timeout: 120000 });
await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 30000 });

for (const { index, id, label } of PHONE_SLIDES) {
  await page.evaluate((idx) => window.__LIVE_DECK__.goTo(idx, 99), index);
  await page.waitForTimeout(150);

  const vw = 390;
  const result = await page.evaluate(({ pad }) => {
    const b = window.__LIVE_DECK__.chartScreenBounds();
    if (!b) return { ok: false, reason: "no bounds" };
    const launchText = [...document.querySelectorAll(".chart-3d-label-category")].map((el) =>
      el.textContent?.trim(),
    );
    return {
      ok: b.left >= pad - 1 && b.right <= 390 - pad + 1,
      b,
      launchText,
    };
  }, { pad: PAD });

  if (!result.ok) {
    console.error(
      `FAIL ${label} (${id}): bounds left=${result.b?.left} right=${result.b?.right} (need >=${PAD} and <=${vw - PAD})`,
    );
    process.exit(1);
  }

  if (id === "process") {
    const texts = result.launchText ?? [];
    const joined = texts.join("|");
    const truncated = texts.some(
      (t) =>
        t === "Warm thrus" ||
        t === "Chart inje" ||
        (typeof t === "string" && (t.endsWith("…") || t.endsWith("..."))),
    );
    if (truncated) {
      console.error(`FAIL launch process labels truncated: ${joined}`);
      process.exit(1);
    }
    if (!joined.includes("Warm thrusters") || !joined.includes("Chart injection")) {
      console.error(`FAIL launch process missing full labels: ${joined}`);
      process.exit(1);
    }
  }
}

await browser.close();
console.log("OK — gallery phone chart screen margins (real HTML, 16px)");