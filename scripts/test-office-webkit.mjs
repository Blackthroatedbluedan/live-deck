/** The office deck must draw its first frame in WebKit on an iPhone profile: no page errors and no black canvas. */
import { devices, webkit } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = path.join(root, "examples", "dist", "office-demo.html");
const shot = path.join(root, "artifacts", "office-demo-real-nav", "webkit-iphone13-first-frame.png");
fs.mkdirSync(path.dirname(shot), { recursive: true });

const browser = await webkit.launch();
const context = await browser.newContext(devices["iPhone 13"]);
const page = await context.newPage();
page.setDefaultTimeout(300000);
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text());
});
await page.goto(`file://${html}`);
await page.waitForFunction(() => window.__LIVE_DECK__);
await page.waitForTimeout(2500);
const png = await page.screenshot({ path: shot });

/** Share of near-black pixels and number of distinct colours, decoded in a plain page. */
const reader = await context.newPage();
const { dark, colours } = await reader.evaluate(async (data) => {
  const image = new Image();
  image.src = `data:image/png;base64,${data}`;
  await image.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width: 195, height: 332 });
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0, 195, 332);
  const pixels = ctx.getImageData(0, 0, 195, 332).data;
  const seen = new Set();
  let black = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i] + pixels[i + 1] + pixels[i + 2] < 24) black++;
    seen.add(((pixels[i] >> 4) << 8) | ((pixels[i + 1] >> 4) << 4) | (pixels[i + 2] >> 4));
  }
  return { dark: black / (pixels.length / 4), colours: seen.size };
}, png.toString("base64"));
await browser.close();

if (dark > 0.35) errors.push(`${Math.round(dark * 100)}% of the first frame is black`);
if (colours < 60) errors.push(`first frame has only ${colours} colours`);
if (errors.length) {
  console.error("WebKit failures:\n" + errors.join("\n"));
  process.exit(1);
}
console.log(`OK — WebKit iPhone 13 first frame (${Math.round(dark * 100)}% near-black, ${colours} colours)`);
