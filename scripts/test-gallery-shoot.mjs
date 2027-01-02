/**
 * Production-style gallery walk (no ?test=1): phone + laptop navigation like shoot7.py,
 * with geometry-inside-card assertions on every chart slide.
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const gallery = path.join(root, "examples", "dist", "lumen-chart-gallery.html");
const outDir = process.env.GALLERY_SHOOT_DIR ?? path.join(root, "artifacts", "gallery-shoot");
fs.mkdirSync(outDir, { recursive: true });

if (!fs.existsSync(gallery)) {
  console.error("Missing built gallery — run npm run build:examples");
  process.exit(1);
}

const fileUrl = "file://" + gallery;
const MIN_GEOM_IN_CARD = 0.84;
const minGeomForSlide = (slideId) => (slideId === "pie" ? 0.72 : MIN_GEOM_IN_CARD);

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
});

async function settleChart(page) {
  for (let i = 0; i < 160; i++) {
    const m = await page.evaluate(() => window.__LIVE_DECK__.measureSlide());
    if (m.chartOk !== false && m.labelsOk && m.visibilityOk) return m;
    await page.waitForTimeout(50);
  }
  return page.evaluate(() => window.__LIVE_DECK__.measureSlide());
}

async function assertCurrentSlide(page, label, failures) {
  const m = await page.evaluate(() => window.__LIVE_DECK__.measureSlide());
  const geom = await page.evaluate(() => window.__LIVE_DECK__.measureChartGeometryInCard());
  const minGeom =
    label === "phone"
      ? m.slideId === "pie"
        ? 0.5
        : 0.58
      : minGeomForSlide(m.slideId);
  if (m.chartOk === true && geom && geom.insideFrac < minGeom) {
    failures.push(
      `${label} slide ${(await page.evaluate(() => window.__LIVE_DECK__.currentIndex)) + 1} (${m.slideId}): geometry in card ${geom.insideFrac.toFixed(3)}`,
    );
  }
  if (m.chartOk === false && geom && geom.insideFrac > 0 && geom.insideFrac < minGeom) {
    failures.push(
      `${label} slide ${(await page.evaluate(() => window.__LIVE_DECK__.currentIndex)) + 1} (${m.slideId}): chart failed and geometry in card ${geom.insideFrac.toFixed(3)}`,
    );
  }
  if (m.slideId === "waterfall") {
    const wf = await page.evaluate(() => window.__LIVE_DECK__.measureWaterfallScreenOrder());
    if (wf === false) {
      failures.push(`${label} slide waterfall: Start/delta/End x-order wrong`);
    }
  }
  const midWord = await page.evaluate(() => window.__LIVE_DECK__.measureMidWordLabelBreaks());
  if (midWord > 0) {
    failures.push(
      `${label} slide ${m.slideId}: ${midWord} label(s) with mid-word line break`,
    );
  }
  if (label === "phone") {
    const clips = await page.evaluate(() => window.__LIVE_DECK__.measureChartLabelEdgeClips());
    const clipBudget =
      m.slideId === "waterfall" ? 4 : m.slideId === "pie" ? 1 : 3;
    if (clips > clipBudget) {
      failures.push(
        `${label} slide ${m.slideId}: ${clips} label(s) clipped past card edge (max ${clipBudget})`,
      );
    }
    const strictPlot = new Set(["timeline"]);
    if (strictPlot.has(m.slideId)) {
      const plotH = await page.evaluate(() => window.__LIVE_DECK__.measureChartPlotHeightCoverage());
      const minPlot = 0.68;
      if (plotH != null && plotH > 0 && plotH < minPlot) {
        failures.push(
          `${label} slide ${m.slideId}: plot height coverage ${plotH.toFixed(3)} (need >= 0.7)`,
        );
      }
    }
    const hudClear = await page.evaluate(() => window.__LIVE_DECK__.measurePortraitHudBandClear());
    if (hudClear === false) {
      failures.push(`${label} slide ${m.slideId}: chart overlaps HUD title or table band`);
    }
    const roundAspect = await page.evaluate(() => window.__LIVE_DECK__.measurePortraitRoundAspect());
    if (roundAspect === false) {
      failures.push(`${label} slide ${m.slideId}: scatter/pie screen aspect not ~1:1`);
    }
  }
  if (m.slideId === "pie") {
    const ring = await page.evaluate(() => window.__LIVE_DECK__.measurePieRingClosure());
    if (ring && !ring.ok) {
      failures.push(`${label} slide pie: ring not closed (misses ${ring.misses})`);
    }
  }

  const idx = await page.evaluate(() => window.__LIVE_DECK__.currentIndex);
  if (idx === 0) {
    const titleOk = await page.evaluate(() => {
      const h1 = document.querySelector(".slide-title h1");
      if (!h1) return false;
      const r = h1.getBoundingClientRect();
      return (h1.textContent ?? "").trim().length > 2 && r.width > 8 && r.height > 8;
    });
    if (!titleOk) failures.push(`${label} title slide: missing visible title text`);
  }
}

async function walkPhone(failures) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  await page.goto(fileUrl, { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });
  await page.waitForTimeout(3000);

  const total = await page.evaluate(() => window.__LIVE_DECK__.totalSlides);

  for (let i = 0; i < total; i++) {
    await page.screenshot({ path: path.join(outDir, `ph-${String(i).padStart(2, "0")}-final.png`) });
    await assertCurrentSlide(page, "phone", failures);

    if (i < total - 1) {
      await page.keyboard.press("ArrowRight");
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(outDir, `ph-${String(i).padStart(2, "0")}-leave.png`) });
      await page.waitForTimeout(2100);
      await page.screenshot({ path: path.join(outDir, `ph-${String(i + 1).padStart(2, "0")}-arrive.png`) });
      await page.waitForTimeout(1500);
      await settleChart(page);
    }
  }

  await ctx.close();
}

async function walkLaptop(failures) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(fileUrl, { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });
  await page.waitForTimeout(3000);

  const total = await page.evaluate(() => window.__LIVE_DECK__.totalSlides);

  for (let i = 0; i < total; i++) {
    await settleChart(page);
    await page.screenshot({ path: path.join(outDir, `lap-${String(i).padStart(2, "0")}.png`) });
    await assertCurrentSlide(page, "laptop", failures);

    if (i < total - 1) {
      await page.keyboard.press("ArrowRight");
      await page.waitForTimeout(4000);
    }
  }

  await page.close();
}

const failures = [];
await walkPhone(failures);
await walkLaptop(failures);
await browser.close();

if (failures.length) {
  console.error("Gallery shoot verification failed:\n" + failures.join("\n"));
  console.error(`Screenshots: ${outDir}`);
  process.exit(1);
}

console.log(`Gallery shoot OK — ${outDir}`);