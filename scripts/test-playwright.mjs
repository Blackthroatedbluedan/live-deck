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

const decks = fs.readdirSync(examplesDir).filter((f) => f.endsWith(".html"));
if (!decks.length) {
  console.error("No built decks in examples/dist — run npm run build:examples");
  process.exit(1);
}

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

const networkUrls = [];
const consoleErrors = [];
const results = [];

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
    await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 30000 });

    const total = await page.evaluate(() => window.__LIVE_DECK__.totalSlides);

    for (let i = 0; i < total; i++) {
      await page.evaluate((idx) => window.__LIVE_DECK__.goTo(idx, 99), i);
      await page.waitForTimeout(vp.name === "mobile-portrait" ? 900 : 400);
      let settled = false;
      for (let attempt = 0; attempt < 320; attempt++) {
        const flying = await page.evaluate(() => window.__LIVE_DECK__.flying);
        if (flying) {
          await page.waitForTimeout(50);
          continue;
        }
        const m = await page.evaluate(() => window.__LIVE_DECK__.measureSlide());
        if (
          m.overflowOk &&
          m.labelsOk &&
          m.visibilityOk &&
          m.worldVisibleOk &&
          m.chartOk !== false
        ) {
          settled = true;
          break;
        }
        await page.waitForTimeout(50);
      }
      if (!settled) {
        const m = await page.evaluate(() => window.__LIVE_DECK__.measureSlide());
        throw new Error(
          `Slide ${i + 1} (${m.slideId}) did not settle: labels=${m.labelsOk} vis=${m.visibilityOk} chart=${m.chartOk}`,
        );
      }
      const measure = await page.evaluate(() => window.__LIVE_DECK__.measureSlide());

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
      await page.screenshot({ path: shot, fullPage: false });
    }

    // Navigation smoke test
    const navPage = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    await navPage.goto(indexUrl, { waitUntil: "load", timeout: 120000 });
    await navPage.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 30000 });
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

    await page.close();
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