import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, "examples", "dist");
const decks = ["lumen-world-golf.html", "lumen-world-assembly.html", "lumen-world-office.html"];

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

const viewports = [
  { name: "phone", width: 390, height: 844 },
  { name: "laptop", width: 1440, height: 900 },
];

const failures = [];

for (const file of decks) {
  const url = "file://" + path.join(dist, file);
  if (!fs.existsSync(path.join(dist, file))) {
    failures.push(`Missing ${file}`);
    continue;
  }
  for (const vp of viewports) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    await page.goto(url, { waitUntil: "load", timeout: 120000 });
    await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 30000 });
    for (let i = 0; i < 3; i++) {
      await page.evaluate((idx) => window.__LIVE_DECK__.goTo(idx, 99), i);
      let settled = false;
      for (let attempt = 0; attempt < 120; attempt++) {
        await page.waitForTimeout(50);
        const flying = await page.evaluate(() => window.__LIVE_DECK__.flying);
        if (!flying) {
          settled = true;
          break;
        }
      }
      if (!settled) {
        failures.push(`${file} ${vp.name} slide ${i + 1}: flight did not settle`);
        continue;
      }
      await page.waitForTimeout(400);
      const m = await page.evaluate(() => window.__LIVE_DECK__.measureSlide());
      if (!m.visibilityOk || m.overflowOk === false) {
        failures.push(`${file} ${vp.name} slide ${i + 1}: visibility=${m.visibilityOk}`);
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