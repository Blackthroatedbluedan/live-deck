/**
 * Gallery screenshots like a user: plain HTML, ArrowRight navigation, no ?test=1.
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import yaml from "js-yaml";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const galleryHtml = path.join(root, "examples", "dist", "lumen-chart-gallery.html");
const deck = yaml.load(
  fs.readFileSync(path.join(root, "examples", "lumen-chart-gallery.yaml"), "utf8"),
);
const outRoot = process.argv[2] || "/opt/cursor/artifacts/charts-v2-real-nav";
const tag = process.argv[3] || "baseline";
const onlySlides = (process.argv[4] ?? "")
  .split(",")
  .map((s) => Number.parseInt(s.trim(), 10))
  .filter((n) => Number.isFinite(n) && n >= 1);

if (!fs.existsSync(galleryHtml)) {
  console.error("Missing built gallery");
  process.exit(1);
}

async function waitLanded(page) {
  await page.waitForFunction(
    () => window.__LIVE_DECK__.flightProgress >= 1 && !window.__LIVE_DECK__.flying,
    undefined,
    { timeout: 120000 },
  );
  await page.waitForTimeout(350);
}

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

for (const vp of [
  { label: "phone-390x844@2x", width: 390, height: 844, dpr: 2 },
  { label: "laptop-1440x900", width: 1440, height: 900, dpr: 1 },
]) {
  const page = await browser.newPage({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.dpr,
  });
  const url = "file://" + galleryHtml;
  await page.goto(url, { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });
  await waitLanded(page);

  const dir = path.join(outRoot, tag, vp.label);
  fs.mkdirSync(dir, { recursive: true });

  for (let i = 0; i < deck.slides.length; i++) {
    if (i > 0) {
      await page.keyboard.press("ArrowRight");
      await waitLanded(page);
    }
    const slideNum = i + 1;
    if (onlySlides.length && !onlySlides.includes(slideNum)) continue;
    const slide = deck.slides[i];
    const file = path.join(dir, `slide-${String(slideNum).padStart(2, "0")}-${slide.id ?? slide.type}.png`);
    await page.screenshot({ path: file });
    console.log(file);
  }
  await page.close();
}

await browser.close();
fs.copyFileSync(galleryHtml, path.join(outRoot, tag, "lumen-chart-gallery.html"));
console.log("done", tag);