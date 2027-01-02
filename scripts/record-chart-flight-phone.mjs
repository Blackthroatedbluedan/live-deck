import { chromium, devices } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const galleryHtml = path.join(root, "examples", "dist", "lumen-chart-gallery.html");
const outDir = "/opt/cursor/artifacts/charts-v2-step1";
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

const iphone = devices["iPhone 14"];
const context = await browser.newContext({
  ...iphone,
  recordVideo: { dir: outDir, size: { width: 390, height: 844 } },
});
const page = await context.newPage();
await page.goto("file://" + galleryHtml, { waitUntil: "load", timeout: 120000 });
await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });
await page.waitForTimeout(500);

for (let i = 0; i < 6; i++) {
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(3000);
}
await page.keyboard.press("ArrowLeft");
await page.waitForTimeout(3000);
await page.keyboard.press("ArrowRight");
await page.waitForTimeout(3000);

const videoPath = await page.video().path();
await page.close();
await context.close();
await browser.close();

const dest = path.join(outDir, "chart-flight-phone-keyseq.webm");
if (fs.existsSync(videoPath)) {
  fs.renameSync(videoPath, dest);
  console.log("Wrote", dest);
} else {
  console.error("No video captured");
  process.exit(1);
}