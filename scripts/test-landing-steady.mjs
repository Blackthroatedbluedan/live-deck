/**
 * Landing check: a flight must end on the slide's final camera pose. Nothing may refit, resize or
 * nudge the view after touchdown.
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const MAX_LANDING_MOVE = 0.01;
const MAX_LANDING_TURN = 0.002;
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const decks = ["golf-demo", "office-demo", "lumen-chart-gallery"];
const viewports = [
  { name: "phone", width: 390, height: 844 },
  { name: "laptop", width: 1440, height: 900 },
];

function poseChange(a, b) {
  const move = Math.hypot(...a.position.map((v, i) => v - b.position[i]));
  const dot = Math.abs(a.quaternion.reduce((sum, v, i) => sum + v * b.quaternion[i], 0));
  return { move, turn: 2 * Math.acos(Math.min(1, dot)), fov: Math.abs(a.fov - b.fov) };
}

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});
const failures = [];

for (const deck of decks) {
  const html = path.join(root, "examples", "dist", `${deck}.html`);
  if (!fs.existsSync(html)) {
    console.error(`Missing ${html} — run npm run build:examples`);
    process.exit(1);
  }
  for (const vp of viewports) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    page.setDefaultTimeout(180000);
    // One fixed step per frame, so slow software rendering does not read as camera movement.
    await page.addInitScript(() => {
      const realRaf = window.requestAnimationFrame.bind(window);
      let now = 0;
      let lastFrame = -1;
      performance.now = () => now;
      window.requestAnimationFrame = (cb) =>
        realRaf((time) => {
          if (time !== lastFrame) now += 1000 / 60;
          lastFrame = time;
          cb(now);
        });
    });
    await page.goto(`file://${html}`, { waitUntil: "load", timeout: 120000 });
    await page.waitForFunction(() => window.__LIVE_DECK__);
    const total = await page.evaluate(() => window.__LIVE_DECK__.totalSlides);
    for (let i = 1; i < total; i++) {
      const { before, after } = await page.evaluate(async (index) => {
        const live = window.__LIVE_DECK__;
        live.setFlightScrubPaused(true);
        live.goTo(index, 0);
        live.scrubFlight(0.99999);
        const before = live.cameraPose();
        live.scrubFlight(1);
        const after = [live.cameraPose()];
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        after.push(live.cameraPose());
        return { before, after };
      }, i);
      for (const pose of after) {
        const c = poseChange(before, pose);
        if (c.move > MAX_LANDING_MOVE || c.turn > MAX_LANDING_TURN || c.fov > 0.01) {
          failures.push(
            `${deck} ${vp.name} slide ${i + 1}: camera jumped on landing (moved ${c.move.toFixed(3)}, turned ${c.turn.toFixed(4)} rad, fov ${c.fov.toFixed(3)})`,
          );
          break;
        }
      }
    }
    await page.close();
  }
}

await browser.close();
if (failures.length) {
  console.error("Landing failures:\n" + failures.join("\n"));
  process.exit(1);
}
console.log("OK — flights land on the final camera pose");
