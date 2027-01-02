import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, "examples", "dist");
const decks = [
  "golf-demo.html",
  "assembly-demo.html",
  "lumen-world-golf.html",
  "lumen-world-assembly.html",
  "lumen-world-office.html",
];

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

const viewports = [
  { name: "phone-portrait", width: 390, height: 844 },
  { name: "phone-landscape", width: 844, height: 390 },
  { name: "laptop", width: 1440, height: 900 },
];

const failures = [];

for (const file of decks) {
  const url = "file://" + path.join(dist, file) + "?test=1";
  if (!fs.existsSync(path.join(dist, file))) {
    failures.push(`Missing ${file}`);
    continue;
  }
  for (const vp of viewports) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    await page.goto(url, { waitUntil: "load", timeout: 120000 });
    await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });
    const phone = vp.width < 420 || vp.height < 420;
    for (let i = 0; i < 3; i++) {
      await page.evaluate((idx) => window.__LIVE_DECK__.goTo(idx, 99), i);
      await page.waitForTimeout(phone ? 900 : 400);
      let stableOk = 0;
      let m = null;
      for (let attempt = 0; attempt < 320; attempt++) {
        const flying = await page.evaluate(() => window.__LIVE_DECK__.flying);
        if (flying) {
          await page.waitForTimeout(50);
          stableOk = 0;
          continue;
        }
        m = await page.evaluate(() => window.__LIVE_DECK__.measureSlide());
        const ok =
          m.overflowOk !== false &&
          m.labelsOk &&
          m.visibilityOk &&
          m.worldVisibleOk &&
          m.chartOk !== false;
        if (ok) {
          stableOk++;
          if (stableOk >= 2) break;
        } else {
          stableOk = 0;
        }
        await page.waitForTimeout(50);
      }
      if (!m) m = await page.evaluate(() => window.__LIVE_DECK__.measureSlide());
      if (!m.visibilityOk || m.overflowOk === false || m.chartOk === false) {
        failures.push(
          `${file} ${vp.name} slide ${i + 1}: visibility=${m.visibilityOk} chart=${m.chartOk}`,
        );
      }
    }
    await page.close();
  }
}

await browser.close();

if (failures.length) {
  console.error("World smoke failed:\n" + failures.join("\n"));
  process.exit(1);
}

console.log("World smoke OK");