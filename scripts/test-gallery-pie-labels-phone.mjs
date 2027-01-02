/**
 * Phone pie (real nav): four labels in viewport, pairwise non-overlapping boxes.
 */
import { chromium } from "playwright";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const galleryHtml = path.join(root, "examples", "dist", "lumen-chart-gallery.html");
const EDGE = 16;
const PIE_RING_MIN = 0.45;
const PIE_RING_MAX = 0.5;
const PIE_SLIDE_INDEX = 8;

function rectsOverlap(a, b, gap = 4) {
  return !(
    a.right <= b.left + gap ||
    b.right <= a.left + gap ||
    a.bottom <= b.top + gap ||
    b.bottom <= a.top + gap
  );
}

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});

const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
});
await page.goto(`file://${galleryHtml}`);
await page.waitForFunction(() => window.__LIVE_DECK__, undefined, { timeout: 180000 });
for (let i = 0; i <= PIE_SLIDE_INDEX; i++) {
  if (i) await page.keyboard.press("ArrowRight");
  await page.waitForFunction(
    () => window.__LIVE_DECK__.flightProgress >= 1 && !window.__LIVE_DECK__.flying,
    undefined,
    { timeout: 120000 },
  );
  await page.waitForTimeout(300);
}

const result = await page.evaluate(
  ({ edge }) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const els = [...document.querySelectorAll(".chart-pie-label")];
    const boxes = els.map((el) => {
      const r = el.getBoundingClientRect();
      return {
        text: (el.textContent ?? "").trim(),
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      };
    });
    const fails = [];
    if (boxes.length < 4) fails.push(`expected 4 pie labels, got ${boxes.length}`);
    for (const b of boxes) {
      if (b.width < 8 || b.height < 8) fails.push(`tiny label: ${b.text}`);
      if (b.left < edge - 1) fails.push(`left clip: ${b.text} @ ${b.left.toFixed(1)}`);
      if (b.right > vw - edge + 1) fails.push(`right clip: ${b.text} @ ${b.right.toFixed(1)}`);
      if (b.top < edge - 1) fails.push(`top clip: ${b.text}`);
      if (b.bottom > vh - edge + 1) fails.push(`bottom clip: ${b.text}`);
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        if (
          !(
            a.right <= b.left + 4 ||
            b.right <= a.left + 4 ||
            a.bottom <= b.top + 4 ||
            b.bottom <= a.top + 4
          )
        ) {
          fails.push(`overlap: ${a.text} vs ${b.text}`);
        }
      }
    }
    return { fails, boxes };
  },
  { edge: EDGE },
);

const ringFrac = await page.evaluate(() => window.__LIVE_DECK__.measurePieRingWidthFrac());
if (ringFrac < PIE_RING_MIN || ringFrac > PIE_RING_MAX + 0.01) {
  result.fails.push(
    `pie ring width ${(ringFrac * 100).toFixed(1)}% (want ${PIE_RING_MIN * 100}–${PIE_RING_MAX * 100}%)`,
  );
}

if (!(await page.evaluate(() => window.__LIVE_DECK__.measurePieLeadersOnSlices()))) {
  result.fails.push("a pie label points at the wrong slice");
}

await browser.close();

if (result.fails.length) {
  console.error(result.fails.join("\n"));
  console.error(JSON.stringify(result.boxes, null, 2));
  process.exit(1);
}
console.log("OK — phone pie labels in viewport, no overlap");