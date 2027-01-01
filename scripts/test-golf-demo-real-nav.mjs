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

if (!fs.existsSync(html)) {
  console.error("Missing golf-demo.html — run npm run build:examples");
  process.exit(1);
}

async function waitLanded(page, isPhone) {
  await page.waitForFunction(
    () => window.__LIVE_DECK__.flightProgress >= 1 && !window.__LIVE_DECK__.flying,
    undefined,
    { timeout: 120000 },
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
      await waitLanded(page, isPhone);
    } else {
      await page.waitForTimeout(isPhone ? 220 : 140);
    }
  }
  const end = await page.evaluate(() => window.__LIVE_DECK__.currentIndex);
  if (end < targetIndex) {
    throw new Error(`ArrowRight did not reach slide ${targetIndex + 1} (stuck at ${end + 1})`);
  }
  await waitLanded(page, isPhone);
}

function pieLabelOk(boxes, vw, vh) {
  const edge = 14;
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

const viewports = [
  { name: "phone-390x844", width: 390, height: 844, dpr: 2 },
  { name: "laptop-1440x900", width: 1440, height: 900, dpr: 1 },
];

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

const failures = [];

for (const vp of viewports) {
  const dir = path.join(artifacts, vp.name);
  fs.mkdirSync(dir, { recursive: true });
  const page = await browser.newPage({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.dpr,
  });
  await page.goto(`file://${html}`, { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 30000 });
  const isPhone = vp.width < 420;
  await waitLanded(page, isPhone);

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
      const minWidth = isPhone ? 0.48 : 0.38;
      if (gates.chartWidthFrac < minWidth) {
        failures.push(
          `${vp.name} slide ${i + 1} (${slide.id}): chart width ${(gates.chartWidthFrac * 100).toFixed(1)}% < ${(minWidth * 100).toFixed(0)}%`,
        );
      }
      if (!gates.terrainOcclusionOk) {
        failures.push(`${vp.name} slide ${i + 1} (${slide.id}): terrain blocks chart`);
      }
    }
    const shot = path.join(
      dir,
      `slide-${String(i + 1).padStart(2, "0")}-${slide.id ?? slide.type}.png`,
    );
    await page.screenshot({ path: shot });
  }

  if (vp.width === 390) {
    const pieIndex = deck.slides.findIndex((s) => s.type === "pie");
    if (pieIndex >= 0) {
      await page.evaluate(() => window.__LIVE_DECK__.goTo(0, 0));
      await waitLanded(page, true);
      await arrowToIndex(page, pieIndex, true);
      const boxes = await page.evaluate(() =>
        [...document.querySelectorAll(".chart-pie-label")].map((el) => {
          const r = el.getBoundingClientRect();
          return { text: (el.textContent ?? "").trim(), ...r.toJSON() };
        }),
      );
      failures.push(...pieLabelOk(boxes, vp.width, vp.height));
    }
  }

  await page.close();
}

await browser.close();

if (failures.length) {
  console.error("Golf real-nav failures:\n" + failures.join("\n"));
  process.exit(1);
}
console.log(`OK — golf-demo real navigation; frames in ${artifacts}`);