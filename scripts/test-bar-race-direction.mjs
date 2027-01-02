/**
 * Bar race reading direction on every world: bars share a left edge and grow right, the name sits at
 * the left end and the value at the right end. Also checks that the rows land mid-screen: framing the race
 * before its bars reach their rows leaves it too high on phones.
 */
import { chromium } from "playwright";
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import yaml from "js-yaml";

/** Perspective alone spreads the edges by up to 1.3%; a mirrored race spreads them by over 15%. */
const LEFT_EDGE_TOLERANCE = 0.02;
const VALUE_TO_BAR_END_MAX = 0.05;
/** Where the middle of the rows may sit, as a share of the viewport height. */
const MID_ROW_RANGE = [0.44, 0.56];
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const gallery = yaml.load(fs.readFileSync(path.join(root, "examples", "lumen-chart-gallery.yaml"), "utf8"));
const race = gallery.slides.find((s) => s.type === "bar-race");
const worlds = ["dark-space", "golf", "clean", "assembly", "office"];
const viewports = [
  { name: "phone", width: 390, height: 844 },
  { name: "laptop", width: 1440, height: 900 },
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "live-deck-race-"));
const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});
const failures = [];

for (const world of worlds) {
  const source = path.join(tmp, `${world}.yaml`);
  const html = path.join(tmp, `${world}.html`);
  // The clean world draws vertical columns by default (covered in test-clean-demo-real-nav.mjs); this checks its horizontal option.
  const subject = world === "clean" ? { ...race, orientation: "horizontal" } : race;
  const slides = [{ type: "title", id: "intro", title: "Race" }, subject, { type: "closing", id: "end", title: "End" }];
  fs.writeFileSync(source, yaml.dump({ meta: { title: "Race check", world }, slides }));
  execFileSync(process.execPath, [path.join(root, "bin", "live-deck.mjs"), "build", source, "-o", html]);

  for (const vp of viewports) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    page.setDefaultTimeout(180000);
    await page.goto(`file://${html}`, { waitUntil: "load", timeout: 120000 });
    await page.waitForFunction(() => window.__LIVE_DECK__);
    const bars = await page.evaluate(() => {
      const live = window.__LIVE_DECK__;
      live.setFlightScrubPaused(true);
      live.goTo(1, 0);
      live.scrubFlight(1);
      return live.measureRaceBars();
    });
    await page.close();

    const where = `${world} ${vp.name}`;
    if (bars.length < 4) {
      failures.push(`${where}: expected at least 4 bars, got ${bars.length}`);
      continue;
    }
    const lefts = bars.map((b) => b.left);
    const spread = (Math.max(...lefts) - Math.min(...lefts)) / vp.width;
    if (spread > LEFT_EDGE_TOLERANCE) {
      failures.push(`${where}: left edges differ by ${(spread * 100).toFixed(1)}% of the width`);
    }
    bars.forEach((b, i) => {
      const next = bars[i + 1];
      if (next && (b.right <= next.right || Number(b.value.text) < Number(next.value.text))) {
        failures.push(`${where}: ${b.label} should reach further right than ${next.label}`);
      }
      if (b.name.left < b.left || b.name.right >= b.value.left) {
        failures.push(`${where}: ${b.label} name is not at the left end, before its value`);
      }
      const gap = Math.min(Math.abs(b.value.left - b.right), Math.abs(b.value.right - b.right)) / vp.width;
      if (gap > VALUE_TO_BAR_END_MAX) {
        failures.push(`${where}: ${b.label} value is ${(gap * 100).toFixed(1)}% of the width from its bar end`);
      }
    });
    const midRow = (bars[0].top + bars.at(-1).top) / 2 / vp.height;
    if (midRow < MID_ROW_RANGE[0] || midRow > MID_ROW_RANGE[1]) {
      failures.push(`${where}: rows centred at ${(midRow * 100).toFixed(1)}% of the height`);
    }
    const width = (Math.max(...bars.map((b) => b.right)) - Math.min(...lefts)) / vp.width;
    console.log(`${where}: bars ${(width * 100).toFixed(1)}% wide, left edges within ${(spread * 100).toFixed(2)}%, rows centred at ${(midRow * 100).toFixed(1)}% height`);
  }
}

await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
if (failures.length) {
  console.error("Bar race failures:\n" + failures.join("\n"));
  process.exit(1);
}
console.log("OK — race bars grow left to right on every world");
