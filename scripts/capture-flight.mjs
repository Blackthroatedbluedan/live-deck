import { chromium } from "playwright";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const deck = path.join(root, "examples", "dist", "lumen-arc-overview.html");
const outDir = path.join(root, "docs", "images");

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: { dir: outDir, size: { width: 1440, height: 900 } },
});
const page = await context.newPage();
await page.goto("file://" + deck, { waitUntil: "load", timeout: 120000 });
await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 30000 });

for (let i = 0; i < 5; i++) {
  await page.evaluate((idx) => window.__LIVE_DECK__.goTo(idx, 99), i);
  await page.waitForTimeout(1800);
}

await context.close();
await browser.close();
console.log("Flight recording saved under docs/images (webm from Playwright)");