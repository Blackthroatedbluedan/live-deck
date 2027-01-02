import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const examplesDir = path.join(root, "examples", "dist");
const outDir = path.join(root, "artifacts", "screenshots");
fs.mkdirSync(outDir, { recursive: true });

const VIEWPORTS = [
  { name: "laptop", width: 1440, height: 900 },
  { name: "mobile-portrait", width: 390, height: 844 },
  { name: "mobile-landscape", width: 844, height: 390 },
];

const allDecks = fs.readdirSync(examplesDir).filter((f) => f.endsWith(".html")).sort();
if (!allDecks.length) {
  console.error("No built decks in examples/dist — run npm run build:examples");
  process.exit(1);
}
const shardArg = process.argv[2] ?? "1/1";
const [shard, shards] = shardArg.split("/").map(Number);
if (!(shard >= 1 && shard <= shards)) {
  console.error(`Usage: node scripts/test-playwright.mjs [shard/shards], got ${shardArg}`);
  process.exit(1);
}
const decks = allDecks.filter((_, i) => i % shards === shard - 1);
console.log(`Decks: ${decks.join(", ")}`);

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

const networkUrls = [];
const consoleErrors = [];
const results = [];

/** Run a few rAF ticks so holo/chart layout matches what users see after navigation. */
async function pumpLayout(page, frames = 5) {
  await page.evaluate(async (n) => {
    for (let i = 0; i < n; i++) {
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      window.__LIVE_DECK__.measureSlide();
    }
  }, frames);
}

async function waitForSlideSettle(page, vp, slideIndex) {
  const portrait = vp.name === "mobile-portrait";
  const landscape = vp.name === "mobile-landscape";
  const initialWait = portrait || landscape ? 1200 : 400;
  for (let round = 0; round < 2; round++) {
    await page.evaluate((idx) => window.__LIVE_DECK__.goTo(idx, 99), slideIndex);
    await page.waitForTimeout(initialWait);
    await pumpLayout(page);
    let stableOk = 0;
    const maxAttempts = portrait || landscape ? 500 : 400;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const flying = await page.evaluate(() => window.__LIVE_DECK__.flying);
      if (flying) {
        await page.waitForTimeout(50);
        stableOk = 0;
        continue;
      }
      const m = await page.evaluate(() => window.__LIVE_DECK__.measureSlide());
      const ok =
        m.overflowOk &&
        m.labelsOk &&
        m.visibilityOk &&
        m.worldVisibleOk &&
        m.chartOk !== false;
      if (ok) {
        stableOk++;
        const needStable = landscape ? 1 : 2;
        if (stableOk >= needStable) return m;
      } else {
        stableOk = 0;
      }
      await page.waitForTimeout(50);
    }
    if (round === 0) await page.waitForTimeout(portrait ? 400 : 200);
  }
  return page.evaluate(() => window.__LIVE_DECK__.measureSlide());
}

for (const deckFile of decks) {
  const indexUrl = "file://" + path.join(examplesDir, deckFile) + "?test=1";

  for (const vp of VIEWPORTS) {
    const sub = path.join(outDir, deckFile.replace(".html", ""), vp.name);
    fs.mkdirSync(sub, { recursive: true });

    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    page.on("request", (req) => {
      const u = req.url();
      if (!u.startsWith("file://") && !u.startsWith("data:") && u !== "about:blank") {
        networkUrls.push(u);
      }
    });
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(`[${deckFile}/${vp.name}] ${msg.text()}`);
    });
    page.on("pageerror", (err) => consoleErrors.push(`[${deckFile}/${vp.name}] ${String(err)}`));

    await page.goto(indexUrl, { waitUntil: "load", timeout: 120000 });
    await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });

    const total = await page.evaluate(() => window.__LIVE_DECK__.totalSlides);

    for (let i = 0; i < total; i++) {
      const measure = await waitForSlideSettle(page, vp, i);
      if (
        !measure.overflowOk ||
        !measure.labelsOk ||
        !measure.visibilityOk ||
        !measure.worldVisibleOk ||
        measure.chartOk === false
      ) {
        throw new Error(
          `Slide ${i + 1} (${measure.slideId}) in ${deckFile} [${vp.name}] did not settle: labels=${measure.labelsOk} vis=${measure.visibilityOk} world=${measure.worldVisibleOk} overflow=${measure.overflowOk} chart=${measure.chartOk}`,
        );
      }

      const row = {
        deck: deckFile,
        viewport: vp.name,
        slide: i + 1,
        slideId: measure.slideId,
        labelsOk: measure.labelsOk,
        overflowOk: measure.overflowOk,
        visibilityOk: measure.visibilityOk,
        worldVisibleOk: measure.worldVisibleOk,
        chartOk: measure.chartOk !== false,
        panelWidthFrac: Math.round(measure.panelWidthFrac * 100) / 100,
        panelAreaFrac: Math.round(measure.panelAreaFrac * 100) / 100,
        chartAreaFrac: Math.round((measure.chartAreaFrac ?? 0) * 100) / 100,
        minFontPx: measure.minFontPx,
        pass:
          measure.labelsOk &&
          measure.overflowOk &&
          measure.visibilityOk &&
          measure.worldVisibleOk &&
          measure.chartOk !== false,
      };
      results.push(row);

      const shot = path.join(sub, `slide-${String(i + 1).padStart(2, "0")}-${measure.slideId}.png`);
      await page.screenshot({ path: shot, fullPage: false, timeout: 180000 });
    }

    // Navigation smoke test (close slide page first — golf WebGL is heavy)
    await page.close();
    const navPage = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    await navPage.goto(indexUrl, { waitUntil: "load", timeout: 120000 });
    await navPage.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });
    await navPage.evaluate(() => window.__LIVE_DECK__.goTo(0, 0));
    await navPage.keyboard.press("ArrowRight");
    const idx1 = await navPage.evaluate(() => window.__LIVE_DECK__.currentIndex);
    await navPage.keyboard.press("ArrowLeft");
    const idx0 = await navPage.evaluate(() => window.__LIVE_DECK__.currentIndex);
    results.push({
      deck: deckFile,
      viewport: vp.name,
      slide: "nav",
      slideId: `${idx0}->${idx1}->${idx0}`,
      labelsOk: idx1 === 1 || total === 1,
      overflowOk: idx0 === 0,
      pass: (idx1 === 1 || total === 1) && idx0 === 0,
    });
    await navPage.close();
  }
}

await browser.close();

console.log("\nPlaywright results:\n");
console.table(results);

const failed = results.filter((r) => !r.pass);
if (failed.length) {
  console.error(`\n${failed.length} failure(s)`);
  for (const f of failed) {
    console.error(`  ${f.deck} ${f.viewport} slide ${f.slide} (${f.slideId})`);
  }
}
if (networkUrls.length) {
  console.error("Unexpected network:", [...new Set(networkUrls)]);
  process.exit(1);
}
if (consoleErrors.length) {
  console.error("Console errors:", consoleErrors);
  process.exit(1);
}
if (failed.length) process.exit(1);
console.log(`\nOK — ${results.length} checks; screenshots in ${outDir}`);