/**
 * Clean studio demo: real ArrowRight navigation (no ?test=1), layout gates + screenshots.
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import yaml from "js-yaml";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = path.join(root, "examples", "dist", "clean-demo.html");
const deck = yaml.load(fs.readFileSync(path.join(root, "examples", "clean-demo.yaml"), "utf8"));
const artifacts = path.join(root, "artifacts", "clean-demo-real-nav");

if (!fs.existsSync(html)) {
  console.error("Missing clean-demo.html — run npm run build:examples");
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
  await page.waitForTimeout(isPhone(page) ? 900 : 500);
}

function isPhone(page) {
  return page.viewportSize().width < 420;
}

async function arrowToIndex(page, targetIndex) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const cur = await page.evaluate(() => window.__LIVE_DECK__.currentIndex);
    if (cur >= targetIndex) break;
    await page.keyboard.press("ArrowRight");
    if (await page.evaluate(() => window.__LIVE_DECK__.flying)) {
      await waitLanded(page);
    } else {
      await page.waitForTimeout(isPhone(page) ? 220 : 140);
    }
  }
  const end = await page.evaluate(() => window.__LIVE_DECK__.currentIndex);
  if (end < targetIndex) {
    throw new Error(`ArrowRight did not reach slide ${targetIndex + 1} (stuck at ${end + 1})`);
  }
  await waitLanded(page);
}

function rectsOverlap(a, b, pad = 4) {
  return !(
    a.right <= b.left + pad ||
    b.right <= a.left + pad ||
    a.bottom <= b.top + pad ||
    b.bottom <= a.top + pad
  );
}

async function hudOverlapFailures(page) {
  const nav = await page.$(".deck-nav-clean");
  const fsBtn = await page.$(".deck-nav-fullscreen");
  if (!nav || !fsBtn) return ["missing clean nav controls"];
  const navBox = (await nav.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  const fsBox = (await fsBtn.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  const vw = page.viewportSize().width;
  const vh = page.viewportSize().height;
  const navRect = {
    left: navBox.x,
    top: navBox.y,
    right: navBox.x + navBox.width,
    bottom: navBox.y + navBox.height,
  };
  const fsRect = {
    left: fsBox.x,
    top: fsBox.y,
    right: fsBox.x + fsBox.width,
    bottom: fsBox.y + fsBox.height,
  };
  const fails = [];
  const selectors =
    ".chart-hero, .chart-side-panel, .chart-race-ui, .holo-panel-outer, .chart-3d-label";
  for (const sel of selectors.split(", ")) {
    const els = await page.$$(sel);
    for (const el of els) {
      const vis = await el.isVisible();
      if (!vis) continue;
      const box = await el.boundingBox();
      if (!box || box.width < 2 || box.height < 2) continue;
      const r = {
        left: box.x,
        top: box.y,
        right: box.x + box.width,
        bottom: box.y + box.height,
      };
      if (sel !== ".holo-panel-outer" && rectsOverlap(r, navRect, 6)) {
        fails.push(`HUD nav overlaps ${sel}`);
      }
      if (rectsOverlap(r, fsRect, 6)) {
        fails.push(`fullscreen btn overlaps ${sel}`);
      }
    }
  }
  if (navRect.bottom > vh + 2 || navRect.right > vw + 2) {
    fails.push("nav clipped off screen");
  }
  return fails;
}

const viewports = [
  { name: "phone-390x844", width: 390, height: 844, dpr: 2, mobile: true },
  { name: "phone-844x390", width: 844, height: 390, dpr: 2, mobile: true },
  { name: "laptop-1440x900", width: 1440, height: 900, dpr: 1, mobile: false },
];

const chartTypes = new Set([
  "bar",
  "pie",
  "waterfall",
  "bar-race",
  "line-area",
  "table",
]);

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
  await waitLanded(page);

  for (let i = 0; i < deck.slides.length; i++) {
    if (i > 0) await arrowToIndex(page, i);
    const m = await page.evaluate(() => window.__LIVE_DECK__.measureSlide());
    const where = `${vp.name} slide ${i + 1} (${m.slideId})`;
    if (
      !m.labelsOk ||
      m.overflowOk === false ||
      !m.visibilityOk ||
      !m.worldVisibleOk ||
      m.chartOk === false
    ) {
      failures.push(
        `${where}: labels=${m.labelsOk} overflow=${m.overflowOk} vis=${m.visibilityOk} chart=${m.chartOk}`,
      );
    }
    failures.push(...(await hudOverlapFailures(page)).map((f) => `${where}: ${f}`));

    const slide = deck.slides[i];
    if (chartTypes.has(slide.type)) {
      const ground = await page.evaluate(() =>
        window.__LIVE_DECK__.measureStudioChartGroundClearance(),
      );
      if (!ground.ok) {
        failures.push(
          `${where}: chart below grid (minY ${ground.minMeshWorldY.toFixed(3)} < floor ${ground.referenceY.toFixed(3)})`,
        );
      }
      const overlaps = await page.evaluate(() =>
        window.__LIVE_DECK__.measureChartLabelOverlaps(
          ".chart-3d-label-value, .chart-3d-label-category",
        ),
      );
      const cap = vp.height < 480 ? 10 : 4;
      if (overlaps > cap) {
        failures.push(`${where}: ${overlaps} overlapping chart labels (max ${cap})`);
      }
    }

    const shot = path.join(
      dir,
      `slide-${String(i + 1).padStart(2, "0")}-${slide.id ?? slide.type}.png`,
    );
    await page.screenshot({ path: shot, timeout: 180000 });
  }

  await context.close();
}

await browser.close();

if (failures.length) {
  console.error("Clean demo real-nav failures:\n" + failures.join("\n"));
  process.exit(1);
}
console.log(`OK — clean-demo real navigation; frames in ${artifacts}`);