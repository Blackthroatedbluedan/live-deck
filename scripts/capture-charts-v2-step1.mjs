/**
 * Step 1 artifacts: gallery HTML copy, slides 1–6 final frames (before/after dirs),
 * and transition webm per viewport (4 nav beats incl. back + double forward).
 */
import { chromium, devices } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = process.env.CAPTURE_ROOT || path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const artifactRoot =
  process.env.CHARTS_V2_ARTIFACTS || "/opt/cursor/artifacts/charts-v2-step1";
const deckHtml =
  process.env.DECK_HTML || path.join(root, "examples", "dist", "lumen-chart-gallery.html");
const deckUrl = "file://" + deckHtml;

const SLIDES_1_6 = [0, 1, 2, 3, 4, 5];

const viewports = [
  {
    tag: "phone-390x844@2x",
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
  },
  { tag: "laptop-1440x900", width: 1440, height: 900, deviceScaleFactor: 1 },
];

async function captureFinalFrames(subdir) {
  const out = path.join(artifactRoot, subdir);
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader"],
  });
  for (const vp of viewports) {
    const page = await browser.newPage({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: vp.deviceScaleFactor,
    });
    await page.goto(deckUrl, { waitUntil: "load", timeout: 120000 });
    await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });
    for (const idx of SLIDES_1_6) {
      await page.evaluate((i) => window.__LIVE_DECK__.goTo(i, 99), idx);
      await waitSettled(page);
      const id = await page.evaluate(() => window.__LIVE_DECK__.measureSlide().slideId);
      const file = path.join(
        out,
        `slide-${String(idx + 1).padStart(2, "0")}-${id}-${vp.tag}.png`,
      );
      await page.screenshot({ path: file });
    }
    await page.close();
  }
  await browser.close();
  console.log("Final frames:", out);
}

async function waitSettled(page) {
  for (let i = 0; i < 120; i++) {
    const flying = await page.evaluate(() => window.__LIVE_DECK__.flying);
    if (!flying) break;
    await page.waitForTimeout(50);
  }
  await page.waitForTimeout(600);
}

async function recordTransitions() {
  const videoDir = path.join(artifactRoot, "videos");
  fs.mkdirSync(videoDir, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader"],
  });
  for (const vp of viewports) {
    const page = await browser.newPage({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: vp.deviceScaleFactor,
      recordVideo: {
        dir: videoDir,
        size: { width: vp.width, height: vp.height },
      },
    });
    await page.goto(deckUrl, { waitUntil: "load", timeout: 120000 });
    await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });
    await page.evaluate(() => window.__LIVE_DECK__.goTo(0, 99));
    await waitSettled(page);

    // Forward chain slides 1→4 (indices 0→3)
    for (const idx of [1, 2, 3]) {
      await page.evaluate((i) => window.__LIVE_DECK__.goTo(i, 99), idx);
      await waitSettled(page);
    }
    // Backward 4→3
    await page.evaluate(() => window.__LIVE_DECK__.prev());
    await waitSettled(page);
    // Rapid double forward (next twice without full wait)
    await page.evaluate(() => window.__LIVE_DECK__.next());
    await page.waitForTimeout(80);
    await page.evaluate(() => window.__LIVE_DECK__.next());
    await waitSettled(page);

    const v = await page.video();
    await page.close();
    if (v) {
      const dest = path.join(videoDir, `transitions-${vp.tag}.webm`);
      await v.saveAs(dest);
      console.log("Wrote", dest);
    }
  }
  await browser.close();
}

if (!fs.existsSync(deckHtml)) {
  console.error("Missing", deckHtml, "— run npm run build:examples");
  process.exit(1);
}

fs.mkdirSync(artifactRoot, { recursive: true });
fs.copyFileSync(deckHtml, path.join(artifactRoot, "lumen-chart-gallery.html"));

const mode = process.argv[2] || "after";
if (mode === "before" || mode === "after") {
  await captureFinalFrames(mode);
} else if (mode === "video") {
  await recordTransitions();
} else if (mode === "all") {
  await captureFinalFrames("after");
  await recordTransitions();
}

console.log("Artifacts root:", artifactRoot);