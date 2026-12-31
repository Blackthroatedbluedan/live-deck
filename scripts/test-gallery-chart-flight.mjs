import { chromium, devices } from "playwright";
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

function isChartSlide(slide) {
  return slide && CHART_TYPES.has(slide.type);
}

function assertSample(sample, progress, label) {
  if (sample.hudLayersAbove30 > 1) {
    throw new Error(
      `${label} @ ${progress}: ${sample.hudLayersAbove30} HUD layers above 30% opacity`,
    );
  }
  if (!sample.anyChartOnScreen) {
    throw new Error(`${label} @ ${progress}: no chart geometry on screen`);
  }
  if (progress <= 0.26) {
    if (!sample.outgoingChartVisible && sample.departingFade < 0.12) {
      throw new Error(
        `${label} @ ${progress}: outgoing chart not visible (${JSON.stringify(sample)})`,
      );
    }
  }
  if (progress >= 0.49 && progress <= 0.51) {
    const midOk =
      sample.outgoingChartVisible ||
      sample.incomingGrow > 0.02 ||
      sample.departingFade > 0.08 ||
      sample.incomingFade > 0.35;
    if (!midOk) {
      throw new Error(`${label} @ ${progress}: mid-flight gap (${JSON.stringify(sample)})`);
    }
  }
  if (progress >= 0.74) {
    if (sample.incomingGrow < 0.04) {
      throw new Error(
        `${label} @ ${progress}: incoming grow too low (${sample.incomingGrow.toFixed(3)})`,
      );
    }
    if (!sample.incomingChartVisible) {
      throw new Error(`${label} @ ${progress}: incoming chart mount not visible`);
    }
  }
}

async function runScrubbedTransition(page, from, to, label) {
  await page.evaluate((idx) => {
    window.__LIVE_DECK__.setFlightScrubPaused(false);
    window.__LIVE_DECK__.goTo(idx);
  }, from);
  await page.waitForFunction(() => window.__LIVE_DECK__.flightProgress >= 1, undefined, {
    timeout: 20000,
  });
  await page.waitForTimeout(40);
  await page.evaluate(() => window.__LIVE_DECK__.setFlightScrubPaused(true));
  await page.evaluate((idx) => window.__LIVE_DECK__.goTo(idx), to);
  await page.waitForFunction(() => window.__LIVE_DECK__.flying, undefined, { timeout: 5000 });

  for (const p of [0.25, 0.5, 0.75, 1]) {
    await page.evaluate((prog) => window.__LIVE_DECK__.scrubFlight(prog), p);
    await page.waitForTimeout(16);
    const sample = await page.evaluate(() => window.__LIVE_DECK__.sampleTransitionFrame());
    const fromChart = isChartSlide(deck.slides[from]);
    const toChart = isChartSlide(deck.slides[to]);
    if (fromChart && toChart) {
      assertSample(sample, p, `${label} ${from}->${to}`);
    } else if (fromChart || toChart) {
      if (sample.hudLayersAbove30 > 1) {
        throw new Error(`${label} @ ${p}: HUD overlap on mixed transition`);
      }
      if (!sample.anyChartOnScreen && p < 1) {
        throw new Error(`${label} @ ${p}: blank during mixed chart transition`);
      }
    }
  }
  await page.evaluate(() => window.__LIVE_DECK__.setFlightScrubPaused(false));
  await page.waitForFunction(() => window.__LIVE_DECK__.flightProgress >= 1, undefined, {
    timeout: 5000,
  });
}

async function runRealtimeRapidDouble(page) {
  await page.evaluate((idx) => window.__LIVE_DECK__.goTo(idx), 4);
  await page.waitForFunction(() => window.__LIVE_DECK__.flightProgress >= 1);
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(40);
  await page.keyboard.press("ArrowRight");
  const marks = [0.25, 0.5, 0.75, 1];
  const seen = [];
  const deadline = Date.now() + 18000;
  while (seen.length < marks.length && Date.now() < deadline) {
    const snap = await page.evaluate(() => ({
      p: window.__LIVE_DECK__.flightProgress,
      s: window.__LIVE_DECK__.sampleTransitionFrame(),
      flying: window.__LIVE_DECK__.flying,
    }));
    const next = marks[seen.length];
    if (!snap.flying && snap.p >= 1) {
      seen.push({ progress: 1, sample: snap.s });
      break;
    }
    if (snap.p >= next - 0.02) {
      await page.evaluate((prog) => {
        if (window.__LIVE_DECK__.flying) window.__LIVE_DECK__.scrubFlight(prog);
      }, next);
      seen.push({ progress: next, sample: snap.s });
    }
    await page.waitForTimeout(24);
  }
  if (seen.length < marks.length) {
    throw new Error(`rapid double: only captured ${seen.length}/${marks.length} samples`);
  }
  for (const { progress, sample } of seen) {
    assertSample(sample, progress, `rapid-double-${progress}`);
  }
  await page.waitForFunction(() => window.__LIVE_DECK__.currentIndex === 6);
}

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

for (const vp of [
  { name: "phone", width: 390, height: 844 },
]) {
  const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
  await page.goto("file://" + galleryHtml, { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 30000 });

  await runScrubbedTransition(page, 4, 5, "forward-bar");
  await runScrubbedTransition(page, 5, 6, "signal-stack");
  await runScrubbedTransition(page, 6, 5, "back-stack-signal");
  await runScrubbedTransition(page, 5, 6, "forward-after-back");
  await runRealtimeRapidDouble(page);

  await page.close();
  console.log(`OK — chart flight samples (${vp.name})`);
}

await browser.close();
console.log("OK — gallery chart flight mid-transition assertions");