/**
 * Assembly demo with real ArrowRight navigation (no query string) on a phone both ways up and on a laptop.
 * On every landed frame: text stays inside its panel, labels do not overlap each other or the HUD, charts
 * are unobstructed and above the floor, the camera holds still, and nothing is teal.
 * Pass a viewport name (for example 390x844) to run just that one.
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import yaml from "js-yaml";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = path.join(root, "examples", "dist", "assembly-demo.html");
const deck = yaml.load(fs.readFileSync(path.join(root, "examples", "assembly-demo.yaml"), "utf8"));
const artifacts = path.join(root, "artifacts", "assembly-demo-real-nav");

const MAX_FILE_MB = 8;
const CHART_WIDTH_MIN = 0.55;
const PIE_RING = [0.45, 0.51];
/** Share of a screenshot that may be teal or cyan. */
const TEAL_MAX = 0.001;
const CHARTS = new Set(["bar", "pie", "waterfall", "bar-race", "line-area", "funnel", "comparison"]);

const viewports = [
  { name: "390x844", width: 390, height: 844, dpr: 2, mobile: true, widthGate: true, labelPx: 13 },
  { name: "844x390", width: 844, height: 390, dpr: 2, mobile: true, widthGate: false, labelPx: 16 },
  { name: "1440x900", width: 1440, height: 900, dpr: 1, mobile: false, widthGate: true, labelPx: 16 },
].filter((vp) => !process.argv[2] || vp.name === process.argv[2]);

if (!fs.existsSync(html)) {
  console.error("Missing assembly-demo.html — run npm run build:examples");
  process.exit(1);
}

const frames = (page, n = 3) =>
  page.evaluate(async (count) => {
    for (let i = 0; i < count; i++) await new Promise((r) => requestAnimationFrame(r));
  }, n);

async function waitLanded(page) {
  await page.waitForFunction(() => window.__LIVE_DECK__.flightProgress >= 1 && !window.__LIVE_DECK__.flying);
  await frames(page);
}

async function nextSlide(page, index) {
  for (let press = 0; press < 12; press++) {
    await page.keyboard.press("ArrowRight");
    if ((await page.evaluate(() => window.__LIVE_DECK__.currentIndex)) >= index) return waitLanded(page);
    await page.waitForTimeout(150);
  }
  throw new Error(`ArrowRight did not reach slide ${index + 1}`);
}

/** Layout checks made straight from the page, apart from the engine's own measurements. */
function pageIssues(page, { chart, labelPx, edge }) {
  return page.evaluate(
    ({ chart, labelPx, edge }) => {
      const out = [];
      const seen = (el) => el && el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.getBoundingClientRect().width > 1;
      const all = (sel) => [...document.querySelectorAll(sel)].filter(seen);
      const name = (el) => (el.id ? `#${el.id}` : `"${el.textContent.trim().slice(0, 30)}"`);
      const hit = (a, b) => a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top + 1 && b.bottom > a.top + 1;
      const within = (a, b, s = 0) => a.left >= b.left - s && a.top >= b.top - s && a.right <= b.right + s && a.bottom <= b.bottom + s;
      const screen = (e) => ({ left: e, top: e, right: innerWidth - e, bottom: innerHeight - e });
      const box = (el) => el.getBoundingClientRect();

      const chips = ["hud", "notes-toggle", "controls-help"].map((id) => document.getElementById(id)).filter(seen);
      if (chips.length < 2) out.push("slide counter or Notes button is missing");
      const panels = all(chart ? ".chart-hero, .chart-race-ui, .chart-side-panel" : ".holo-panel-outer");
      if (!panels.length) out.push("no panel on screen");

      for (const panel of panels) {
        if (!within(box(panel), screen(0))) out.push(`${name(panel)} leaves the screen`);
        const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!n.textContent.trim() || !seen(n.parentElement)) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          for (const r of range.getClientRects()) {
            if (r.width > 1 && !within(r, box(panel), 2)) {
              out.push(`"${n.textContent.trim()}" is outside its panel`);
              break;
            }
          }
        }
      }
      if (!chart && panels[0]) {
        const inner = panels[0].querySelector(".holo-panel-inner");
        for (const el of [panels[0], inner]) if (parseFloat(getComputedStyle(el).borderTopWidth) > 0) out.push("text panel has a border");
      }

      const labels = chart ? all(".chart-3d-label").filter((el) => el.textContent.trim()) : [];
      if (chart && !labels.length) out.push("no labels on the chart");
      for (const el of labels) {
        const px = parseFloat(getComputedStyle(el).fontSize);
        if (px < labelPx) out.push(`${name(el)} is ${px}px (min ${labelPx})`);
        if (!within(box(el), screen(edge), 0.5)) out.push(`${name(el)} is cut off`);
      }
      const items = [...panels, ...labels];
      items.forEach((a, i) => {
        for (const b of [...items.slice(i + 1), ...chips]) if (hit(box(a), box(b))) out.push(`${name(a)} overlaps ${name(b)}`);
      });
      return out;
    },
    { chart, labelPx, edge },
  );
}

/** The overflow measurement has to notice a panel that visibly clips its text. */
function clippingCaught(page) {
  return page.evaluate(() => {
    const panel = document.querySelector(".holo-panel-outer");
    const slide = panel.querySelector(".slide");
    const before = slide.getAttribute("style");
    slide.style.transform = "translateY(70%)";
    const caught = window.__LIVE_DECK__.measureSlide().overflowOk === false;
    if (before === null) slide.removeAttribute("style");
    else slide.setAttribute("style", before);
    return caught && window.__LIVE_DECK__.measureSlide().overflowOk;
  });
}

function tealShare(page, png) {
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const ctx = new OffscreenCanvas(image.width, image.height).getContext("2d");
    ctx.drawImage(image, 0, 0);
    const px = ctx.getImageData(0, 0, image.width, image.height).data;
    let teal = 0;
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i], g = px[i + 1], b = px[i + 2];
      const max = Math.max(g, b);
      const spread = max - r;
      if (r >= g || r >= b || max < 56 || spread < max * 0.35) continue;
      const hue = g >= b ? 120 + (60 * (b - r)) / spread : 240 - (60 * (g - r)) / spread;
      if (hue > 160 && hue < 198) teal++;
    }
    return teal / (px.length / 4);
  }, png.toString("base64"));
}

const failures = [];
const size = fs.statSync(html).size / 1e6;
if (size > MAX_FILE_MB) failures.push(`assembly-demo.html is ${size.toFixed(1)} MB (max ${MAX_FILE_MB})`);

const browser = await chromium.launch({ headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader"] });
for (const vp of viewports) {
  const dir = path.join(artifacts, vp.name);
  fs.mkdirSync(dir, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.dpr,
    ...(vp.mobile ? { isMobile: true, hasTouch: true } : {}),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(240000);
  page.on("pageerror", (e) => failures.push(`${vp.name}: page error ${e.message}`));
  page.on("console", (m) => m.type() === "error" && failures.push(`${vp.name}: console error ${m.text()}`));
  await page.goto(`file://${html}`);
  await page.waitForFunction(() => window.__LIVE_DECK__);
  await waitLanded(page);

  for (const [i, slide] of deck.slides.entries()) {
    const where = `${vp.name} slide ${i + 1} (${slide.id})`;
    const fail = (msg) => failures.push(`${where}: ${msg}`);
    const chart = CHARTS.has(slide.type);
    if (i > 0) await nextSlide(page, i);
    const landed = await page.evaluate(() => JSON.stringify(window.__LIVE_DECK__.cameraPose()));

    if (slide.type === "bar-race") {
      await page.waitForFunction(
        (last) => document.querySelector(".chart-race-period")?.textContent === last && document.querySelector(".chart-race-progress span")?.style.width === "100%",
        slide.frames.at(-1).time,
      );
      // Snaps the rows to their final places before the picture is taken.
      await page.evaluate(() => window.__LIVE_DECK__.measureStageIssues());
    }

    const m = await page.evaluate(() => window.__LIVE_DECK__.measureSlide());
    for (const check of ["labelsOk", "overflowOk", "visibilityOk", "worldVisibleOk", "chartOk"]) if (m[check] === false) fail(`${check} failed`);
    (await page.evaluate(() => window.__LIVE_DECK__.measureStageIssues())).forEach(fail);
    (await pageIssues(page, { chart, labelPx: vp.labelPx, edge: slide.type === "pie" ? 16 : 8 })).forEach(fail);

    if (chart) {
      const { gates, ground, leaders, contrast } = await page.evaluate(() => {
        const L = window.__LIVE_DECK__;
        return {
          gates: L.measureGolfChartGates(),
          ground: L.measureGolfChartMeshGroundClearance(),
          leaders: L.measurePieLeadersOnSlices(),
          contrast: L.measureChartGrassColorSeparation(),
        };
      });
      if (!gates.terrainOcclusionOk) fail("scenery blocks the chart");
      if (!ground.ok || ground.minMeshWorldY < 0) fail(`chart is below the floor (${ground.minMeshWorldY.toFixed(2)})`);
      if (!contrast.ok) fail("chart colours blend into the backdrop");
      const pct = (v) => `${(v * 100).toFixed(1)}%`;
      if (slide.type === "pie") {
        if (!leaders) fail("a pie label points at the wrong slice");
        if (vp.width < 420 && (gates.pieRingWidthFrac < PIE_RING[0] || gates.pieRingWidthFrac > PIE_RING[1])) fail(`pie ring is ${pct(gates.pieRingWidthFrac)} wide`);
      } else if (vp.widthGate && gates.chartWidthFrac < CHART_WIDTH_MIN) fail(`chart is ${pct(gates.chartWidthFrac)} wide (min ${pct(CHART_WIDTH_MIN)})`);
      await frames(page, 2);
      if ((await page.evaluate(() => JSON.stringify(window.__LIVE_DECK__.cameraPose()))) !== landed) fail("camera moved after landing");
    } else if (i === 0 && !(await clippingCaught(page))) fail("overflow measurement missed a clipped panel");

    const png = await page.screenshot({ path: path.join(dir, `slide-${String(i + 1).padStart(2, "0")}-${slide.id}.png`) });
    const teal = await tealShare(page, png);
    if (teal > TEAL_MAX) fail(`${(teal * 100).toFixed(2)}% of the picture is teal or cyan`);
    console.log(`${where} checked`);
  }

  // Going back works too.
  await page.keyboard.press("ArrowLeft");
  await waitLanded(page);
  if ((await page.evaluate(() => window.__LIVE_DECK__.currentIndex)) !== deck.slides.length - 2) failures.push(`${vp.name}: ArrowLeft did not go back`);
  (await page.evaluate(() => window.__LIVE_DECK__.measureStageIssues())).forEach((f) => failures.push(`${vp.name} going back: ${f}`));
  await context.close();
}
await browser.close();

if (failures.length) {
  console.error("Assembly real-nav failures:\n" + failures.join("\n"));
  process.exit(1);
}
console.log(`OK — assembly demo real navigation (${size.toFixed(1)} MB); frames in ${artifacts}`);
