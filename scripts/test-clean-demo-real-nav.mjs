/**
 * Clean studio: walks the demo with real ArrowRight presses (no ?test=1) at three sizes and checks
 * that text stays inside its panel, labels never overlap, the navigation never covers content and
 * no chart sinks below the grid. Then covers the other slide types and the controls.
 */
import { chromium } from "playwright";
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import yaml from "js-yaml";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = path.join(root, "examples", "dist", "clean-demo.html");
const deck = yaml.load(fs.readFileSync(path.join(root, "examples", "clean-demo.yaml"), "utf8"));
const artifacts = path.join(root, "artifacts", "clean-demo-real-nav");
const MAX_HTML_BYTES = 1.5 * 1024 * 1024;
const CHARTS = new Set(["bar", "bar-race", "pie", "waterfall", "line-area", "table"]);

if (!fs.existsSync(html)) {
  console.error("Missing clean-demo.html — run npm run build:examples");
  process.exit(1);
}

const viewports = [
  { name: "phone-390x844", width: 390, height: 844, dpr: 2, mobile: true },
  { name: "phone-844x390", width: 844, height: 390, dpr: 2, mobile: true },
  { name: "laptop-1440x900", width: 1440, height: 900, dpr: 1, mobile: false },
];

/** Runs in the page. Measures the glyphs themselves, so text spilling out of or clipped by a box is caught. */
function inspect({ allowScroll }) {
  const fails = [];
  const live = window.__LIVE_DECK__;
  const vw = innerWidth;
  const vh = innerHeight;
  const screen = { left: 0, top: 0, right: vw, bottom: vh };
  const slide = document.querySelector(".cl-slide:not(.cl-leaving)");
  const visible = (n) => n.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const box = (n) => n.getBoundingClientRect();
  const hit = (a, b, tol = 0.5) => a.left < b.right - tol && b.left < a.right - tol && a.top < b.bottom - tol && b.top < a.bottom - tol;
  const out = (a, b, tx, ty = tx) => a.left < b.left - tx || a.right > b.right + tx || a.top < b.top - ty || a.bottom > b.bottom + ty;
  const name = (n) => `${n.className || n.tagName} "${n.textContent.trim().slice(0, 30)}"`;

  // 1. Text stays inside its own box, its panel, any clipping ancestor and the screen.
  const texts = [];
  for (const scope of [slide, document.querySelector(".cl-nav")]) {
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      const owner = t.parentElement;
      if (!t.textContent.trim() || !visible(owner)) continue;
      const scroller = owner.closest(".cl-scroll, .cl-sheet-body");
      if (scroller && allowScroll) continue;
      const range = document.createRange();
      range.selectNodeContents(t);
      const size = parseFloat(getComputedStyle(owner).fontSize);
      // Glyph boxes are taller than tight line boxes; allow that slack vertically only.
      const slack = size * 0.2;
      let block = owner;
      while (getComputedStyle(block).display === "inline") block = block.parentElement;
      // The navigation title is the one place meant to truncate; judge it by the box that shows.
      const truncated = owner.matches(".cl-nav-title");
      if (truncated) {
        const cs = getComputedStyle(owner);
        if (cs.whiteSpace !== "nowrap" || cs.textOverflow !== "ellipsis" || cs.overflowX !== "hidden") fails.push("navigation title does not truncate with an ellipsis");
        if (box(owner).height > size * 2) fails.push("navigation title wraps");
      }
      for (const r of truncated ? [box(owner)] : range.getClientRects()) {
        if (r.width < 1) continue;
        const label = `"${t.textContent.trim().slice(0, 30)}"`;
        if (out(r, screen, 1, slack)) fails.push(`${label} leaves the screen`);
        if (out(r, box(block), 1.5, slack + 1)) fails.push(`${label} spills out of ${block.className || block.tagName}`);
        for (let a = block; a && a !== document.body; a = a.parentElement) {
          const cs = getComputedStyle(a);
          const clips = cs.overflowX !== "visible" || cs.overflowY !== "visible";
          const panel = a.matches("[data-panel], .cl-card, .cl-nav, .cl-head");
          if ((clips || panel) && a.id !== "app" && out(r, box(a), 1.5, clips ? 1 : slack)) {
            fails.push(`${label} is ${clips ? "clipped by" : "outside"} ${a.className || a.id}`);
            break;
          }
        }
        texts.push({ r, owner, label });
      }
    }
  }
  if (!texts.length) fails.push("no visible text");
  if (!allowScroll) {
    for (const n of slide.querySelectorAll(".cl-scroll")) fails.push(`${name(n)} needs scrolling`);
  }

  // 2. No text overlaps other text, and no label overlaps another label.
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i];
      const b = texts[j];
      if (a.owner === b.owner) continue;
      const tol = Math.min(a.r.height, b.r.height) * 0.25;
      if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - tol && b.r.top < a.r.bottom - tol) {
        fails.push(`${a.label} overlaps ${b.label}`);
      }
    }
  }
  const labels = [...slide.querySelectorAll(".cl-label")].filter(visible);
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) {
      if (hit(box(labels[i]), box(labels[j]))) fails.push(`labels overlap: ${name(labels[i])} / ${name(labels[j])}`);
    }
  }

  // 3. Navigation, header, panels and chart each keep to their own space.
  const chart = live.measureChart();
  const blocks = [...slide.querySelector(".cl-content").children].filter((n) => visible(n) && box(n).height > 0);
  const chrome = [...document.querySelectorAll(".cl-nav, .cl-full")];
  if (chrome.length !== 2) fails.push("navigation is missing");
  for (const c of chrome) {
    if (out(box(c), screen, 0.5)) fails.push(`${name(c)} leaves the screen`);
    for (const n of [...blocks, ...labels]) if (hit(box(c), box(n))) fails.push(`${c.className} covers ${name(n)}`);
    if (chart && hit(box(c), chart.rect)) fails.push(`${c.className} covers the chart`);
  }
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.classList.contains("cl-sheet")) continue;
    for (let j = i + 1; j < blocks.length; j++) if (hit(box(b), box(blocks[j]))) fails.push(`${name(b)} overlaps ${name(blocks[j])}`);
    for (const l of labels) if (hit(box(b), box(l))) fails.push(`${name(l)} overlaps ${b.className}`);
    if (chart && hit(box(b), chart.rect, 2)) fails.push(`chart overlaps ${b.className}`);
  }

  // 4. The chart stands on the grid and inside its area.
  if (chart) {
    if (!(chart.minY >= chart.gridY - 1e-4)) fails.push(`chart reaches ${chart.minY.toFixed(3)}, below the grid at ${chart.gridY}`);
    if (out(chart.rect, chart.plot, 3)) fails.push("chart leaves its plot area");
    if (!labels.length) fails.push("chart has no labels");
  }

  // 5. On a portrait phone the side panel sits below the chart.
  const side = slide.querySelector(".cl-side");
  if (side && visible(side) && !side.classList.contains("cl-sheet") && chart && vh > vw) {
    if (box(side).top < chart.rect.bottom) fails.push("side panel is not below the chart");
    if (chart.plot.right - chart.plot.left < vw * 0.85) fails.push("side panel squeezes the chart");
  }
  return { fails: [...new Set(fails)], hasChart: !!chart, hidden: slide.querySelectorAll(".cl-label[hidden]").length };
}

const settle = (page) => page.waitForFunction(() => window.__LIVE_DECK__.settled, undefined, { timeout: 20000 });
const index = (page) => page.evaluate(() => window.__LIVE_DECK__.currentIndex);

async function open(browser, file, vp) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.dpr,
    ...(vp.mobile ? { isMobile: true, hasTouch: true } : {}),
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`file://${file}`);
  await page.waitForFunction(() => window.__LIVE_DECK__);
  await settle(page);
  return { context, page, errors };
}

async function seekRace(page, at) {
  await page.evaluate((v) => {
    const r = document.querySelector(".cl-range");
    r.value = String(v);
    r.dispatchEvent(new Event("input"));
  }, at);
}

async function runDemo(browser, vp) {
  const fails = [];
  const dir = path.join(artifacts, vp.name);
  fs.mkdirSync(dir, { recursive: true });
  const { context, page, errors } = await open(browser, html, vp);

  // The checker itself must notice clipped text.
  const caught = await page.evaluate((src) => {
    const h = document.querySelector(".cl-title");
    h.style.cssText = "height:20px;overflow:hidden";
    const r = (0, eval)(`(${src})`)({ allowScroll: false });
    h.style.cssText = "";
    return r.fails.some((f) => f.includes("clipped"));
  }, inspect.toString());
  if (!caught) fails.push("checker missed deliberately clipped text");

  for (let i = 0; i < deck.slides.length; i++) {
    const slide = deck.slides[i];
    const where = `${vp.name} slide ${i + 1} (${slide.id})`;
    if (i > 0) {
      const before = await page.evaluate(() => window.__LIVE_DECK__.cameraPose());
      await page.keyboard.press("ArrowRight");
      const moving = await page.evaluate(() => ({ i: window.__LIVE_DECK__.currentIndex, flying: window.__LIVE_DECK__.flying, ms: window.__LIVE_DECK__.glideMs }));
      if (moving.i !== i) {
        fails.push(`${where}: ArrowRight stayed on slide ${moving.i + 1}`);
        break;
      }
      if (!moving.flying) fails.push(`${where}: no camera glide`);
      if (moving.ms < 600 || moving.ms > 900) fails.push(`${where}: glide lasts ${moving.ms}ms`);
      await page.waitForFunction(() => !window.__LIVE_DECK__.flying);
      const landed = await page.evaluate(() => window.__LIVE_DECK__.cameraPose());
      await settle(page);
      const after = await page.evaluate(() => window.__LIVE_DECK__.cameraPose());
      if (JSON.stringify(landed) !== JSON.stringify(after)) fails.push(`${where}: camera moved after landing`);
      const travel = Math.hypot(...after.position.map((v, k) => v - before.position[k]));
      if (travel < 0.5 || travel > 25) fails.push(`${where}: camera travelled ${travel.toFixed(1)} units`);
    }

    if (slide.type === "bar-race") {
      const last = slide.frames.length - 1;
      const ui = await page.locator(".cl-race").boundingBox();
      if (!vp.mobile || vp.width > vp.height) {
        if (ui.x < vp.width / 2 || ui.y > vp.height * 0.2) fails.push(`${where}: month slider is not top-right`);
      }
      for (let at = 0; at <= last; at += 0.125) {
        await seekRace(page, at);
        const n = await page.evaluate(() => window.__LIVE_DECK__.measureChartLabelOverlaps());
        if (n) fails.push(`${where}: ${n} label overlap(s) at frame ${at}`);
      }
      // Vertical columns on one baseline that grow over time, mirrored by the running-total table.
      const state = () => page.evaluate(() => ({
        bars: window.__LIVE_DECK__.measureRaceBars(),
        rows: [...document.querySelectorAll(".cl-side tbody tr")].map((r) => [...r.children].map((c) => c.textContent)),
        total: document.querySelector(".cl-side tfoot td:last-child")?.textContent,
        card: document.querySelector(".cl-side")?.getBoundingClientRect().toJSON(),
      }));
      await seekRace(page, 0);
      const first = await state();
      await seekRace(page, last);
      const end = await state();
      const entries = slide.frames[last].entries;
      if (end.bars.length !== entries.length) fails.push(`${where}: ${end.bars.length} columns`);
      const bases = end.bars.map((b) => b.bottom);
      if (Math.max(...bases) - Math.min(...bases) > 2) fails.push(`${where}: columns do not share a baseline`);
      end.bars.forEach((b, k) => {
        const want = String(entries.find((e) => e.label === b.label).value);
        if (k > 0 && b.left <= end.bars[k - 1].right) fails.push(`${where}: ${b.label} is not right of the previous column`);
        if (!(b.top < first.bars[k].top)) fails.push(`${where}: ${b.label} did not grow`);
        if (b.value.text !== want || b.value.bottom > b.top + 1) fails.push(`${where}: ${b.label} value is not above its column`);
        if (b.name.top < b.bottom - 1) fails.push(`${where}: ${b.label} name is not below its column`);
        const row = end.rows.find((r) => r[0] === b.label);
        if (row?.at(-1) !== want) fails.push(`${where}: table shows ${row?.at(-1)} for ${b.label}`);
      });
      const sum = (fr) => String(fr.entries.reduce((a, e) => a + e.value, 0));
      if (first.total !== sum(slide.frames[0]) || end.total !== sum(slide.frames[last])) fails.push(`${where}: running total reads ${first.total} then ${end.total}`);
      if (vp.width > vp.height && !(end.card?.left >= Math.max(...end.bars.map((b) => b.right)))) fails.push(`${where}: running total is not right of the columns`);

      // A real click near the start of the slider, then on to the end.
      const r = await page.locator(".cl-range").boundingBox();
      await page.mouse.click(r.x + 4, r.y + r.height / 2);
      const period = await page.locator(".cl-race-period").textContent();
      if (period !== slide.frames[0].time) fails.push(`${where}: slider click showed ${period}`);
      await seekRace(page, last);
    }

    const res = await page.evaluate(inspect, { allowScroll: false });
    fails.push(...res.fails.map((f) => `${where}: ${f}`));
    if (CHARTS.has(slide.type) && !res.hasChart) fails.push(`${where}: no 3D chart`);
    if (res.hidden) fails.push(`${where}: ${res.hidden} label(s) dropped`);
    const nav = await page.locator(".cl-nav").innerText();
    if (!nav.includes(`${i + 1} / ${deck.slides.length}`) || !nav.includes(slide.title)) fails.push(`${where}: navigation reads "${nav}"`);

    await page.screenshot({ path: path.join(dir, `slide-${String(i + 1).padStart(2, "0")}-${slide.id}.png`) });
  }

  // Idle decks stop rendering.
  const f0 = await page.evaluate(() => window.__LIVE_DECK__.measureRendererStats().frames);
  await page.waitForTimeout(400);
  const f1 = await page.evaluate(() => window.__LIVE_DECK__.measureRendererStats().frames);
  if (f1 !== f0) fails.push(`${vp.name}: still rendering while idle`);

  await page.locator(".cl-prev").click();
  if ((await index(page)) !== deck.slides.length - 2) fails.push(`${vp.name}: previous button did nothing`);
  await page.locator(".cl-next").click();
  if ((await index(page)) !== deck.slides.length - 1) fails.push(`${vp.name}: next button did nothing`);
  await page.keyboard.press("Home");
  await settle(page);
  if ((await index(page)) !== 0) fails.push(`${vp.name}: Home did nothing`);

  fails.push(...errors.map((e) => `${vp.name}: ${e}`));
  await context.close();
  return fails;
}

/** The derived headline sums counts and currency only. */
const HEADLINES = [
  ["h-count", "75", { title: "Regions", unit: "count" }],
  ["h-usd", "75", { title: "Regions", unit: "USD" }],
  ["h-inferred", "75", { title: "Orders by region" }],
  ["h-revenue", "75", { title: "By region", caption: "USD millions" }],
  ["h-pct", "", { title: "Revenue", unit: "%" }],
  ["h-avg", "", { title: "Orders", unit: "average" }],
  ["h-avg-inferred", "", { title: "Average order value" }],
  ["h-pct-inferred", "", { title: "Customers", yLabel: "Share (%)" }],
  ["h-unknown", "", { title: "Signal strength" }],
  ["h-other", "", { title: "Revenue", unit: "kg" }],
];

/** Every other slide type, taken from the existing examples, plus crowded data. */
function extraDeck(withHeadlines = true) {
  const load = (f) => yaml.load(fs.readFileSync(path.join(root, "examples", f), "utf8")).slides;
  const many = Array.from({ length: 12 }, (_, i) => `Region ${i + 1}`);
  return {
    meta: { title: "Clean coverage", world: "clean-studio" },
    slides: [
      ...load("lumen-arc-overview.yaml"),
      ...load("lumen-chart-gallery.yaml").filter((s) => s.type !== "title" && s.type !== "closing"),
      ...load("golf-demo.yaml").filter((s) => s.type === "bar"),
      { type: "bar", id: "crowded", title: "Twelve regions", categories: many, series: [{ name: "Units", values: many.map((_, i) => 100 + i * 37) }] },
      { type: "table", id: "text-table", title: "Owners", headers: ["Area", "Owner"], rows: [["North", "Team A"], ["South", "Team B"]] },
      { ...load("lumen-chart-gallery.yaml").find((s) => s.type === "bar-race"), id: "race-rows", orientation: "horizontal" },
      ...(withHeadlines ? HEADLINES : []).map(([id, , extra]) => ({ type: "bar", id, categories: ["A", "B"], series: [{ name: "Now", values: [30, 45] }], ...extra })),
      ...(withHeadlines ? [{ type: "pie", id: "pie-pct", title: "Spend", unit: "percent", slices: [{ label: "A", value: 30 }, { label: "B", value: 45 }] }] : []),
      { type: "line-area", id: "two-lines", title: "Two lines", labels: ["A", "B", "C", "D"], series: [{ name: "One", values: [3, 5, 4, 8] }, { name: "Two", values: [6, 4, 5, 7] }] },
    ],
  };
}

async function runExtra(browser, vp, file, extra) {
  const fails = [];
  const { context, page, errors } = await open(browser, file, { ...vp, dpr: 1 });
  for (let i = 0; i < extra.slides.length; i++) {
    const slide = extra.slides[i];
    const where = `${vp.name} extra (${slide.id})`;
    for (let k = 0; k < 10 && (await index(page)) < i; k++) await page.keyboard.press("ArrowRight");
    if (slide.fragment) for (let k = 1; k < slide.bullets.length; k++) await page.keyboard.press("ArrowRight");
    await settle(page);
    await page.waitForTimeout(slide.fragment ? 350 : 0);
    if (slide.type === "bar-race") await seekRace(page, slide.frames.length - 1);
    const res = await page.evaluate(inspect, { allowScroll: true });
    fails.push(...res.fails.map((f) => `${where}: ${f}`));
    const expect = slide.id === "pie-pct" ? "" : HEADLINES.find(([id]) => id === slide.id)?.[1];
    if (expect !== undefined) {
      const got = await page.evaluate(() => document.querySelector(".cl-slide:not(.cl-leaving) .cl-big")?.textContent ?? "");
      if (got !== expect) fails.push(`${where}: headline is "${got}", expected "${expect}"`);
    }
    if (slide.id === "race-rows") {
      const bars = await page.evaluate(() => window.__LIVE_DECK__.measureRaceBars());
      if (bars.length < 2 || Math.abs(bars[0].left - bars[1].left) > 2 || bars[1].top <= bars[0].top) fails.push(`${where}: horizontal option did not draw rows`);
    }
    if (slide.id === "crowded" && vp.height > vp.width) {
      const toggle = page.locator(".cl-sheet-toggle");
      if (!(await toggle.count())) fails.push(`${where}: long panel did not collapse into a sheet`);
      else {
        await toggle.click();
        if (!(await page.locator(".cl-sheet").isVisible())) fails.push(`${where}: sheet did not open`);
        await page.locator(".cl-sheet-close").click();
        if (await page.locator(".cl-sheet").isVisible()) fails.push(`${where}: sheet did not close`);
      }
    }
  }
  fails.push(...errors.map((e) => `${vp.name} extra: ${e}`));
  await context.close();
  return fails;
}

const failures = [];
const bytes = fs.statSync(html).size;
if (bytes > MAX_HTML_BYTES) failures.push(`clean-demo.html is ${(bytes / 1048576).toFixed(2)} MB`);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "live-deck-clean-"));
function buildExtra(name, extra) {
  fs.writeFileSync(path.join(tmp, `${name}.json`), JSON.stringify(extra));
  execFileSync(process.execPath, [path.join(root, "bin", "live-deck.mjs"), "build", path.join(tmp, `${name}.json`), "-o", path.join(tmp, `${name}.html`)]);
  return [path.join(tmp, `${name}.html`), extra];
}
const extra = buildExtra("extra", extraDeck(false));
const extraFull = buildExtra("extra-full", extraDeck(true));

const browser = await chromium.launch({ headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader"] });
for (const vp of viewports) {
  failures.push(...(await runDemo(browser, vp)));
  failures.push(...(await runExtra(browser, vp, ...(vp.mobile ? extra : extraFull))));
  console.log(`checked ${vp.name}`);
}
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });

if (failures.length) {
  console.error("Clean demo failures:\n" + failures.join("\n"));
  process.exit(1);
}
console.log(`OK — clean-demo real navigation (${Math.round(bytes / 1024)} KB); frames in ${artifacts}`);
