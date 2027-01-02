/**
 * Gallery chart HUD must match the active chart slide after each navigation
 * (forward, backward, rapid double-step). Uses real HTML (no ?test=1).
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import yaml from "js-yaml";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const galleryHtml = path.join(root, "examples", "dist", "lumen-chart-gallery.html");
const galleryYaml = path.join(root, "examples", "lumen-chart-gallery.yaml");

if (!fs.existsSync(galleryHtml)) {
  console.error("Missing built gallery — run npm run build:examples");
  process.exit(1);
}

const CHART_TYPES = [
  "table",
  "timeline",
  "process",
  "comparison",
  "bar",
  "line-area",
  "pie",
  "waterfall",
  "scatter",
  "funnel",
  "gauge",
  "bar-race",
];

const deck = yaml.load(fs.readFileSync(galleryYaml, "utf8"));

const HOLO_CHART_TYPES = CHART_TYPES;

async function waitSettled(page) {
  for (let i = 0; i < 200; i++) {
    const flying = await page.evaluate(() => window.__LIVE_DECK__.flying);
    if (!flying) break;
    await page.waitForTimeout(40);
  }
  await page.waitForFunction(
    ({ chartTypes }) => {
      if (window.__LIVE_DECK__.flightProgress < 1) return false;
      const slide = window.__LIVE_DECK_DATA__.slides[window.__LIVE_DECK__.currentIndex];
      if (!slide || chartTypes.includes(slide.type)) return true;
      const holo = document.querySelector(".holo-panel-outer");
      if (!holo || getComputedStyle(holo).display === "none") return false;
      const op = parseFloat(getComputedStyle(holo).opacity);
      const text = document.querySelector(".holo-panel-inner")?.textContent?.trim() ?? "";
      return op > 0.45 && text.length > 2;
    },
    { chartTypes: HOLO_CHART_TYPES },
    { timeout: 4000 },
  );
}

async function readHudTitle(page) {
  const loc = page.locator(".chart-hero-title");
  if ((await loc.count()) === 0) return null;
  const texts = await loc.allTextContents();
  let best = "";
  for (const t of texts) {
    const s = t.trim();
    if (s.length >= best.length) best = s;
  }
  return best || null;
}

async function probeSlideContentVisible(page, slideIndex) {
  return page.evaluate(
    ({ idx, chartTypes }) => {
      const slide = window.__LIVE_DECK_DATA__.slides[idx];
      const chart = chartTypes.includes(slide?.type);
      if (chart) {
        const hud = document.querySelector(".chart-hud.visible");
        const hudOp = hud ? parseFloat(getComputedStyle(hud).opacity) : 0;
        const titles = [...document.querySelectorAll(".chart-hero-title")].map((el) =>
          el.textContent?.trim(),
        );
        return {
          ok: Boolean(hud) && hudOp > 0.45 && titles.some((t) => (t?.length ?? 0) > 0),
          kind: "chart",
          hudOp,
          titles,
        };
      }
      const holo = document.querySelector(".holo-panel-outer");
      const op = holo ? parseFloat(getComputedStyle(holo).opacity) : 0;
      const display = holo ? getComputedStyle(holo).display : "none";
      const text = document.querySelector(".holo-panel-inner")?.textContent?.trim() ?? "";
      return {
        ok: holo && display !== "none" && op > 0.45 && text.length > 2,
        kind: "holo",
        op,
        display,
        textLen: text.length,
      };
    },
    { idx: slideIndex, chartTypes: CHART_TYPES },
  );
}

async function assertSlideContentVisible(page, slideIndex) {
  const v = await probeSlideContentVisible(page, slideIndex);
  if (!v.ok) {
    throw new Error(
      `Slide ${slideIndex + 1}: expected visible ${v.kind} content after settle: ${JSON.stringify(v)}`,
    );
  }
}

async function assertHudForIndex(page, slideIndex) {
  const meta = await page.evaluate(
    ({ idx, chartTypes }) => {
      const slides = window.__LIVE_DECK_DATA__.slides;
      const slide = slides[idx];
      const chart = chartTypes.includes(slide?.type);
      return {
        currentIndex: window.__LIVE_DECK__.currentIndex,
        slideId: slide?.id ?? "?",
        expected: chart ? (slide.title ?? slide.type) : null,
      };
    },
    { idx: slideIndex, chartTypes: CHART_TYPES },
  );
  if (meta.currentIndex !== slideIndex) {
    throw new Error(`Index mismatch: expected ${slideIndex}, got ${meta.currentIndex}`);
  }
  const hud = await readHudTitle(page);
  await assertSlideContentVisible(page, slideIndex);
  if (meta.expected === null) {
    if (hud) {
      throw new Error(
        `Slide ${slideIndex + 1} (${meta.slideId}): expected no chart HUD, got "${hud}"`,
      );
    }
    return;
  }
  if (hud !== meta.expected) {
    throw new Error(
      `Slide ${slideIndex + 1} (${meta.slideId}): HUD title "${hud}" !== YAML "${meta.expected}"`,
    );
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
  const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
  await page.goto("file://" + galleryHtml, { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });
  await waitSettled(page);
  await assertHudForIndex(page, 0);

  for (let i = 1; i < deck.slides.length; i++) {
    await page.keyboard.press("ArrowRight");
    await waitSettled(page);
    await assertHudForIndex(page, i);
  }

  for (let i = deck.slides.length - 2; i >= 0; i--) {
    await page.keyboard.press("ArrowLeft");
    await waitSettled(page);
    await assertHudForIndex(page, i);
  }

  await page.evaluate(() => window.__LIVE_DECK__.goTo(4, 99));
  await waitSettled(page);
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(60);
  await page.keyboard.press("ArrowRight");
  await waitSettled(page);
  await assertHudForIndex(page, 6);

  await page.close();
  console.log(`OK — chart HUD titles (${vp.name})`);
}

await browser.close();
console.log("OK — gallery chart HUD sync (forward, back, rapid double)");