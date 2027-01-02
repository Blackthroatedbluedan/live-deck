/**
 * Short phone flythrough of the assembly demo as an MP4:
 *   node scripts/record-assembly-flight-phone.mjs [output.mp4] [slides]
 * The deck runs its normal loop on a clock this script steps one video frame at a time,
 * so slow software rendering does not drop frames. Needs ffmpeg on PATH.
 */
import { chromium } from "playwright";
import { spawn } from "child_process";
import { once } from "events";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const FPS = 24;
const DWELL_MS = 900;
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const deckName = "assembly-demo";
const html = path.join(root, "examples", "dist", `${deckName}.html`);
const dest = path.resolve(
  process.argv[2] ?? path.join(root, "artifacts", "assembly-demo-real-nav", "assembly-flight-phone.mp4"),
);
fs.mkdirSync(path.dirname(dest), { recursive: true });

if (!fs.existsSync(html)) {
  console.error(`Missing ${deckName}.html — run npm run build:examples`);
  process.exit(1);
}

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
});
const page = await context.newPage();
page.setDefaultTimeout(180000);
await page.addInitScript(() => {
  const realRaf = window.requestAnimationFrame.bind(window);
  let now = 0;
  let stepped = false;
  let queue = new Map();
  let id = 0;
  performance.now = () => now;
  const run = () => {
    const due = queue;
    queue = new Map();
    for (const cb of due.values()) cb(now);
  };
  window.requestAnimationFrame = (cb) => {
    queue.set(++id, cb);
    if (!stepped) realRaf(run);
    return id;
  };
  window.cancelAnimationFrame = (handle) => queue.delete(handle);
  window.__stepFrame = (ms) => {
    stepped = true;
    now += ms;
    run();
  };
});
await page.goto(`file://${html}?quality=high`, { waitUntil: "load", timeout: 120000 });
await page.waitForFunction(() => window.__LIVE_DECK__);

const ffmpeg = spawn(
  "ffmpeg",
  ["-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(FPS), "-i", "-",
    "-c:v", "libx264", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", dest],
  { stdio: ["pipe", "inherit", "inherit"] },
);

async function frame() {
  await page.evaluate((ms) => window.__stepFrame(ms), 1000 / FPS);
  const shot = await page.screenshot({ type: "jpeg", quality: 92, timeout: 180000 });
  if (!ffmpeg.stdin.write(shot)) await once(ffmpeg.stdin, "drain");
}

async function dwell() {
  for (let t = 0; t < DWELL_MS; t += 1000 / FPS) await frame();
}

await dwell();
const total = await page.evaluate(() => window.__LIVE_DECK__.totalSlides);
const slideCount = Math.min(total, Number(process.argv[3] ?? total));
for (let i = 1; i < slideCount; i++) {
  while ((await page.evaluate(() => window.__LIVE_DECK__.currentIndex)) < i) {
    await page.keyboard.press("ArrowRight");
  }
  do await frame();
  while (await page.evaluate(() => window.__LIVE_DECK__.flying));
  await dwell();
}

ffmpeg.stdin.end();
const [code] = await once(ffmpeg, "close");
await browser.close();
if (code !== 0) process.exit(code ?? 1);
console.log("Wrote", dest, `${Math.round(fs.statSync(dest).size / 1024)} KB`);
