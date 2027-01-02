/**
 * Golf demo: real ArrowRight navigation (no ?test=1), final-frame gates + screenshots.
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import yaml from "js-yaml";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = path.join(root, "examples", "dist", "golf-demo.html");
const deck = yaml.load(fs.readFileSync(path.join(root, "examples", "golf-demo.yaml"), "utf8"));
const artifacts = path.join(root, "artifacts", "golf-demo-real-nav");

const GOLF_CHART_WIDTH_MIN = 0.55;
const PIE_RING_MIN = 0.45;
const PIE_RING_MAX = 0.5;
const LAPTOP_RACE_WIDTH_MAX = 0.6;
const LABEL_MIN_PX = { phone: 12, laptop: 14 };
const LABEL_MIN_WEIGHT = 600;

if (!fs.existsSync(html)) {
  console.error("Missing golf-demo.html — run npm run build:examples");
  process.exit(1);
}

async function waitLanded(page) {
  await page.waitForFunction(
    () => window.__LIVE_DECK__.flightProgress >= 1 && !window.__LIVE_DECK__.flying,
    undefined,
    { timeout: 180000 },
  );
  await page.evaluate(async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    }
  });
  await page.waitForTimeout(2500);
}

async function arrowToIndex(page, targetIndex, isPhone) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const cur = await page.evaluate(() => window.__LIVE_DECK__.currentIndex);
    if (cur >= targetIndex) break;
    await page.keyboard.press("ArrowRight");
    if (await page.evaluate(() => window.__LIVE_DECK__.flying)) {
      await waitLanded(page);
    } else {
      await page.waitForTimeout(isPhone ? 220 : 140);
    }
  }
  const end = await page.evaluate(() => window.__LIVE_DECK__.currentIndex);
  if (end < targetIndex) {
    throw new Error(`ArrowRight did not reach slide ${targetIndex + 1} (stuck at ${end + 1})`);
  }
  await waitLanded(page);
}

function pieLabelBoxes(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll(".chart-pie-label")].map((el) => {
      const r = el.getBoundingClientRect();
      return { text: (el.textContent ?? "").trim(), ...r.toJSON() };
    }),
  );
}

function pieLabelOk(boxes, vw, vh) {
  const edge = 16;
  const fails = [];
  if (boxes.length < 4) fails.push(`pie labels: expected 4, got ${boxes.length}`);
  for (const b of boxes) {
    if (b.right > vw - edge || b.left < edge || b.top < edge || b.bottom > vh - edge) {
      fails.push(`pie clip: ${b.text}`);
    }
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const sep =
        a.right <= b.left + 4 ||
        b.right <= a.left + 4 ||
        a.bottom <= b.top + 4 ||
        b.bottom <= a.top + 4;
      if (!sep) fails.push(`pie overlap: ${a.text} vs ${b.text}`);
    }
  }
  return fails;
}

/** Chart labels must be white, at least semibold, outlined, and large enough to read. */
function labelStyleFailures(page, minPx) {
  return page.evaluate(
    ({ minPx, minWeight }) =>
      [...document.querySelectorAll(".chart-3d-label")]
        .filter((el) => el.checkVisibility() && el.textContent.trim())
        .flatMap((el) => {
          const c = getComputedStyle(el);
          const px = parseFloat(c.fontSize);
          const text = el.textContent.trim();
          const out = [];
          if (px < minPx) out.push(`label "${text}" is ${px}px (min ${minPx})`);
          if (Number(c.fontWeight) < minWeight) out.push(`label "${text}" weight ${c.fontWeight}`);
          if (c.color !== "rgb(255, 255, 255)") out.push(`label "${text}" colour ${c.color}`);
          if (c.textShadow === "none") out.push(`label "${text}" has no outline`);
          return out;
        }),
    { minPx, minWeight: LABEL_MIN_WEIGHT },
  );
}

function labelOverlapFailures(selector, budget = 0) {
  return async (page, label) => {
    const n = await page.evaluate(
      (sel) => window.__LIVE_DECK__.measureChartLabelOverlaps(sel),
      selector,
    );
    if (n > budget) {
      return [`${label}: ${n} overlapping label pair(s) (max ${budget})`];
    }
    return [];
  };
}

const viewports = [
  { name: "phone-390x844", width: 390, height: 844, dpr: 2, mobile: true },
  { name: "laptop-1440x900", width: 1440, height: 900, dpr: 1, mobile: false },
];

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

const failures = [];

for (const vp of viewports) {
  const dir = path.join(artifacts, vp.name);
  fs.mkdirSync(dir, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.dpr,
    ...(vp.mobile ? { isMobile: true, hasTouch: true } : {}),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(180000);
  await page.goto(`file://${html}`, { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });
  const isPhone = vp.width < 420;
  await waitLanded(page);

  for (let i = 0; i < deck.slides.length; i++) {
    if (i > 0) {
      await arrowToIndex(page, i, isPhone);
    }
    const m = await page.evaluate(() => window.__LIVE_DECK__.measureSlide());
    if (
      !m.labelsOk ||
      m.overflowOk === false ||
      !m.visibilityOk ||
      !m.worldVisibleOk ||
      m.chartOk === false
    ) {
      failures.push(
        `${vp.name} slide ${i + 1} (${m.slideId}): labels=${m.labelsOk} vis=${m.visibilityOk} chart=${m.chartOk}`,
      );
    }
    const slide = deck.slides[i];
    const chartTypes = new Set(["bar", "pie", "waterfall", "bar-race", "comparison"]);
    if (chartTypes.has(slide.type)) {
      const gates = await page.evaluate(() => window.__LIVE_DECK__.measureGolfChartGates());
      const styleFails = await labelStyleFailures(page, isPhone ? LABEL_MIN_PX.phone : LABEL_MIN_PX.laptop);
      failures.push(...styleFails.map((f) => `${vp.name} slide ${i + 1} (${slide.id}): ${f}`));
      if (slide.type === "bar-race" && !isPhone && gates.chartWidthFrac > LAPTOP_RACE_WIDTH_MAX) {
        failures.push(
          `${vp.name} slide ${i + 1} (${slide.id}): race bars ${(gates.chartWidthFrac * 100).toFixed(1)}% > ${(LAPTOP_RACE_WIDTH_MAX * 100).toFixed(0)}%`,
        );
      }
      if (slide.type !== "pie" && gates.chartWidthFrac < GOLF_CHART_WIDTH_MIN) {
        failures.push(
          `${vp.name} slide ${i + 1} (${slide.id}): chart width ${(gates.chartWidthFrac * 100).toFixed(1)}% < ${(GOLF_CHART_WIDTH_MIN * 100).toFixed(0)}%`,
        );
      }
      if (slide.type === "pie") {
        if (gates.pieRingWidthFrac < PIE_RING_MIN) {
          failures.push(
            `${vp.name} slide ${i + 1} (${slide.id}): pie ring ${(gates.pieRingWidthFrac * 100).toFixed(1)}% < ${(PIE_RING_MIN * 100).toFixed(0)}%`,
          );
        }
        if (gates.pieRingWidthFrac > PIE_RING_MAX + 0.01) {
          failures.push(
            `${vp.name} slide ${i + 1} (${slide.id}): pie ring ${(gates.pieRingWidthFrac * 100).toFixed(1)}% > ${(PIE_RING_MAX * 100).toFixed(0)}%`,
          );
        }
      }
      if (slide.type === "pie") {
        const where = `${vp.name} slide ${i + 1} (${slide.id})`;
        if (!(await page.evaluate(() => window.__LIVE_DECK__.measurePieLeadersOnSlices()))) {
          failures.push(`${where}: a pie label points at the wrong slice`);
        }
        failures.push(...pieLabelOk(await pieLabelBoxes(page), vp.width, vp.height).map((f) => `${where}: ${f}`));
      }
      if (!gates.terrainOcclusionOk) {
        failures.push(`${vp.name} slide ${i + 1} (${slide.id}): terrain blocks chart`);
      }
      const ground = await page.evaluate(() =>
        window.__LIVE_DECK__.measureGolfChartMeshGroundClearance(),
      );
      if (!ground.ok) {
        failures.push(
          `${vp.name} slide ${i + 1} (${slide.id}): chart mesh minY ${ground.minMeshWorldY.toFixed(3)} < disc top ${ground.referenceY.toFixed(3)}`,
        );
      }
      const grassSep = await page.evaluate(() =>
        window.__LIVE_DECK__.measureChartGrassColorSeparation(),
      );
      if (!grassSep.ok) {
        failures.push(
          `${vp.name} slide ${i + 1} (${slide.id}): chart colour too close to fairway (worst ${grassSep.worst.toFixed(3)} < ${grassSep.minRequired})`,
        );
      }
    }
    const shot = path.join(
      dir,
      `slide-${String(i + 1).padStart(2, "0")}-${slide.id ?? slide.type}.png`,
    );
    await page.screenshot({ path: shot, timeout: 180000 });
  }

  if (vp.width === 390) {
    const pieIndex = deck.slides.findIndex((s) => s.type === "pie");
    if (pieIndex >= 0) {
      await page.evaluate(() => window.__LIVE_DECK__.goTo(0, 0));
      await waitLanded(page);
      await arrowToIndex(page, pieIndex, true);
      const boxes = await pieLabelBoxes(page);
      failures.push(...pieLabelOk(boxes, vp.width, vp.height));

      const golfRing = await page.evaluate(() =>
        window.__LIVE_DECK__.measurePieRingWidthFrac(),
      );
      if (golfRing < PIE_RING_MIN || golfRing > PIE_RING_MAX + 0.01) {
        failures.push(
          `golf pie true ring width ${(golfRing * 100).toFixed(1)}% (want ${PIE_RING_MIN * 100}–${PIE_RING_MAX * 100}%)`,
        );
      }
      failures.push(
        ...(await labelOverlapFailures(
          ".chart-pie-label",
          0,
        )(page, "golf pie labels")),
      );

    }

    const wfIndex = deck.slides.findIndex((s) => s.type === "waterfall");
    if (wfIndex >= 0) {
      await page.evaluate(() => window.__LIVE_DECK__.goTo(0, 0));
      await waitLanded(page);
      await arrowToIndex(page, wfIndex, true);
      failures.push(
        ...(await labelOverlapFailures(
          ".chart-waterfall-category, .chart-3d-label-wrap.chart-waterfall-category",
          0,
        )(page, "golf waterfall x labels")),
      );
    }

    const raceIndex = deck.slides.findIndex((s) => s.type === "bar-race");
    if (raceIndex >= 0) {
      await page.evaluate(() => window.__LIVE_DECK__.goTo(0, 0));
      await waitLanded(page);
      await arrowToIndex(page, raceIndex, true);
      failures.push(
        ...(await labelOverlapFailures(
          ".chart-3d-label-value, .chart-3d-label-category",
          0,
        )(page, "golf bar-race labels")),
      );
    }
  }

  await context.close();
}

await browser.close();

if (failures.length) {
  console.error("Golf real-nav failures:\n" + failures.join("\n"));
  process.exit(1);
}
console.log(`OK — golf-demo real navigation; frames in ${artifacts}`);