import { chromium, devices } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = path.join(root, "examples", "dist", "assembly-demo.html");
const outDir = path.join(root, "artifacts", "assembly-demo-real-nav");
fs.mkdirSync(outDir, { recursive: true });

if (!fs.existsSync(html)) {
  console.error("Missing assembly-demo.html — run npm run build:examples");
  process.exit(1);
}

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
await page.goto(`file://${html}`, { waitUntil: "load", timeout: 120000 });
await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 30000 });

const slideCount = await page.evaluate(() => window.__LIVE_DECK__.totalSlides);
for (let i = 0; i < slideCount - 1; i++) {
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(
    () => window.__LIVE_DECK__.flightProgress >= 1 && !window.__LIVE_DECK__.flying,
    undefined,
    { timeout: 120000 },
  );
  await page.waitForTimeout(900);
}

const videoPath = await page.video().path();
await page.close();
await context.close();
await browser.close();

const dest = path.join(outDir, "assembly-flight-phone-arrow.webm");
if (fs.existsSync(videoPath)) {
  fs.renameSync(videoPath, dest);
  fs.copyFileSync(dest, "/opt/cursor/artifacts/assembly-demo-real-nav/assembly-flight-phone-arrow.webm");
  console.log("Wrote", dest);
} else {
  console.error("No video captured");
  process.exit(1);
}