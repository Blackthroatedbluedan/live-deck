/**
 * Office demo with real ArrowRight navigation (no query string) on a phone both ways up and on a laptop:
 * final-frame chart gates, nothing clipped or overlapping, no teal, a pull-out to the whole tower between
 * floors, and screenshots.
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import yaml from "js-yaml";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = path.join(root, "examples", "dist", "office-demo.html");
const deck = yaml.load(fs.readFileSync(path.join(root, "examples", "office-demo.yaml"), "utf8"));
const artifacts = path.join(root, "artifacts", "office-demo-real-nav");

const MAX_FILE_MB = 8;
const CHART_WIDTH_MIN = 0.55;
const PIE_RING = [0.45, 0.51];
const LAPTOP_RACE_WIDTH_MAX = 0.6;
/** Share of the picture that may be teal or cyan. A few pixels of glass and bottles always are. */
const TEAL_MAX = 0.001;
const LABEL_MIN_WEIGHT = 600;
/** Wide shots must leave the building at least this far behind. */
const PULL_OUT_MIN = 60;
const EDGE = 8;
const PIE_EDGE = 16;
const WIDTH_GATED = new Set(["bar", "waterfall", "bar-race", "line-area", "funnel"]);
const CHARTS = new Set([...WIDTH_GATED, "pie"]);

if (!fs.existsSync(html)) {
  console.error("Missing office-demo.html — run npm run build:examples");
  process.exit(1);
}

async function waitLanded(page) {
  await page.waitForFunction(() => !window.__LIVE_DECK__.flying);
  await page.waitForTimeout(2500);
  // Software rendering can take seconds per frame, so let the text panel finish its short CSS fade too.
  await page.waitForFunction(() => [...document.querySelectorAll(".holo-panel-outer")].every((el) => !el.checkVisibility() || getComputedStyle(el).opacity > 0.99 || Number(el.style.opacity) < 0.99));
}

/** Bars pass each other during the race, so judge the final ranking once it is in place. */
async function waitForRace(page, lastPeriod) {
  await page.waitForFunction((period) => document.querySelector(".chart-race-period")?.textContent === period && document.querySelector(".chart-race-progress span")?.style.width === "100%", lastPeriod);
  await page.waitForTimeout(8000);
}

/** Presses ArrowRight until the slide changes; fragments may take a press each. */
async function nextSlide(page, index) {
  for (let press = 0; press < 12; press++) {
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(120);
    if ((await page.evaluate(() => window.__LIVE_DECK__.currentIndex)) >= index) return;
  }
  throw new Error(`ArrowRight did not reach slide ${index + 1}`);
}

function labelFailures(page, minPx, pie) {
  return page.evaluate(
    ({ minPx, minWeight, edge }) => {
      const labels = [...document.querySelectorAll(".chart-3d-label, .chart-pie-label")].filter((el) => el.checkVisibility() && el.textContent.trim());
      const boxes = labels.map((el) => ({ text: el.textContent.trim(), box: el.getBoundingClientRect(), style: getComputedStyle(el) }));
      const out = [];
      if (boxes.length === 0) out.push("no labels on the chart");
      boxes.forEach(({ text, box, style }, i) => {
        const px = parseFloat(style.fontSize);
        if (px < minPx) out.push(`label "${text}" is ${px}px (min ${minPx})`);
        if (Number(style.fontWeight) < minWeight) out.push(`label "${text}" weight ${style.fontWeight}`);
        if (style.color !== "rgb(255, 255, 255)") out.push(`label "${text}" colour ${style.color}`);
        if (style.textShadow === "none") out.push(`label "${text}" has no outline`);
        if (box.left < edge || box.top < edge || box.right > innerWidth - edge || box.bottom > innerHeight - edge) out.push(`label "${text}" is cut off`);
        for (const other of boxes.slice(i + 1)) {
          const b = other.box;
          if (labels[i].contains(labels[boxes.indexOf(other)])) continue;
          const apart = box.right <= b.left + 1 || b.right <= box.left + 1 || box.bottom <= b.top + 1 || b.bottom <= box.top + 1;
          if (!apart) out.push(`labels overlap: "${text}" and "${other.text}"`);
        }
      });
      return out;
    },
    { minPx, minWeight: LABEL_MIN_WEIGHT, edge: pie ? PIE_EDGE : EDGE },
  );
}

/** Share of a screenshot whose colour is a clear teal or cyan. */
function tealShare(page, png) {
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const { data: px } = context.getImageData(0, 0, image.width, image.height);
    let teal = 0;
    for (let i = 0; i < px.length; i += 4) {
      const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
      const max = Math.max(r, g, b);
      const spread = max - Math.min(r, g, b);
      if (r >= g || r >= b || max < 56 || spread < max * 0.35) continue;
      const hue = g >= b ? 120 + (60 * (b - r)) / spread : 240 - (60 * (g - r)) / spread;
      if (hue > 160 && hue < 198) teal++;
    }
    return teal / (px.length / 4);
  }, png.toString("base64"));
}

const viewports = [
  { name: "phone-390x844", phone: true, labelPx: 12, options: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
  { name: "phone-landscape-844x390", phone: true, labelPx: 12, options: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
  { name: "laptop-1440x900", phone: false, labelPx: 14, options: { viewport: { width: 1440, height: 900 } } },
];

const failures = [];
const size = fs.statSync(html).size / 1024 / 1024;
if (size > MAX_FILE_MB) failures.push(`office-demo.html is ${size.toFixed(1)} MB (max ${MAX_FILE_MB})`);

const browser = await chromium.launch({ headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader"] });
for (const vp of viewports) {
  const dir = path.join(artifacts, vp.name);
  fs.mkdirSync(dir, { recursive: true });
  const context = await browser.newContext(vp.options);
  const page = await context.newPage();
  page.setDefaultTimeout(300000);
  page.on("pageerror", (error) => failures.push(`${vp.name}: page error ${error.message}`));
  await page.goto(`file://${html}`);
  await page.waitForFunction(() => window.__LIVE_DECK__);
  await waitLanded(page);

  for (let i = 0; i < deck.slides.length; i++) {
    const slide = deck.slides[i];
    const where = `${vp.name} slide ${i + 1} (${slide.id})`;
    const shot = (suffix) => page.screenshot({ path: path.join(dir, `slide-${String(i + 1).padStart(2, "0")}-${slide.id}${suffix}.png`) });
    if (i > 0) {
      await nextSlide(page, i);
      const reach = await page.evaluate(() => {
        window.__LIVE_DECK__.setFlightScrubPaused(true);
        window.__LIVE_DECK__.scrubFlight(0.5);
        return window.__LIVE_DECK__.cameraPose().position[2];
      });
      if (reach < PULL_OUT_MIN) failures.push(`${where}: camera only pulled out to ${reach.toFixed(0)} m`);
      if (i === 3) await shot("-pull-out");
      await page.evaluate(() => window.__LIVE_DECK__.setFlightScrubPaused(false));
      await waitLanded(page);
    }
    if (slide.type === "bar-race") await waitForRace(page, slide.frames.at(-1).time);
    const teal = await tealShare(page, await shot(""));
    if (teal > TEAL_MAX) failures.push(`${where}: ${(teal * 100).toFixed(2)}% of the picture is teal or cyan`);
    failures.push(...(await page.evaluate(() => window.__LIVE_DECK__.measureLayoutIssues())).map((issue) => `${where}: ${issue}`));

    const m = await page.evaluate(() => window.__LIVE_DECK__.measureSlide());
    for (const check of ["labelsOk", "overflowOk", "visibilityOk", "worldVisibleOk", "chartOk"]) if (m[check] === false) failures.push(`${where}: ${check} failed`);
    if (!CHARTS.has(slide.type)) continue;

    failures.push(...(await labelFailures(page, vp.labelPx, slide.type === "pie")).map((f) => `${where}: ${f}`));
    const { gates, ground, leaders } = await page.evaluate(() => ({
      gates: window.__LIVE_DECK__.measureGolfChartGates(),
      ground: window.__LIVE_DECK__.measureGolfChartMeshGroundClearance(),
      leaders: window.__LIVE_DECK__.measurePieLeadersOnSlices(),
    }));
    if (!gates.terrainOcclusionOk) failures.push(`${where}: something blocks the chart`);
    if (!ground.ok) failures.push(`${where}: chart sinks into the floor (${ground.minMeshWorldY.toFixed(3)} < ${ground.referenceY.toFixed(3)})`);
    const width = gates.chartWidthFrac;
    if (WIDTH_GATED.has(slide.type) && width < CHART_WIDTH_MIN) failures.push(`${where}: chart is ${(width * 100).toFixed(1)}% wide (min ${CHART_WIDTH_MIN * 100}%)`);
    if (slide.type === "bar-race" && !vp.phone && width > LAPTOP_RACE_WIDTH_MAX) failures.push(`${where}: race bars are ${(width * 100).toFixed(1)}% wide`);
    if (slide.type === "pie") {
      const ring = gates.pieRingWidthFrac;
      if (ring < PIE_RING[0] || ring > PIE_RING[1]) failures.push(`${where}: pie ring is ${(ring * 100).toFixed(1)}% wide (want 45-50%)`);
      if (!leaders) failures.push(`${where}: a pie label points at the wrong slice`);
    }
  }
  const stats = await page.evaluate(() => window.__LIVE_DECK__.measureRendererStats());
  console.log(`${vp.name}: ${stats.drawCalls} draw calls, ${stats.triangles} triangles on the last slide`);
  await context.close();
}
await browser.close();

if (failures.length) {
  console.error("Office demo failures:\n" + failures.join("\n"));
  process.exit(1);
}
console.log(`OK — office demo, ${size.toFixed(1)} MB`);
