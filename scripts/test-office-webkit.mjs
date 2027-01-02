/** The office deck must draw its first frame in WebKit on an iPhone profile: no page errors,
 * no black canvas, and the title panel painted where the layout puts it. */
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
const panel = await page.evaluate(() => {
  const { left, top, width, height } = document.querySelector(".holo-panel-outer").getBoundingClientRect();
  return { left: left / innerWidth, top: top / innerHeight, width: width / innerWidth, height: height / innerHeight };
});

/** Share of near-black pixels, number of distinct colours and share of dark panel pixels, decoded in a plain page. */
const reader = await context.newPage();
const { dark, colours, panelDark } = await reader.evaluate(async ({ data, panel }) => {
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
  const inside = ctx.getImageData(panel.left * 195, panel.top * 332, panel.width * 195, panel.height * 332).data;
  let navy = 0;
  for (let i = 0; i < inside.length; i += 4) if (inside[i] + inside[i + 1] + inside[i + 2] < 150) navy++;
  return { panelDark: navy / (inside.length / 4), dark: black / (pixels.length / 4), colours: seen.size };
}, { data: png.toString("base64"), panel });
await browser.close();

if (dark > 0.35) errors.push(`${Math.round(dark * 100)}% of the first frame is black`);
if (colours < 60) errors.push(`first frame has only ${colours} colours`);
if (panelDark < 0.6) errors.push(`the title panel is missing or misplaced (${Math.round(panelDark * 100)}% of its area is panel)`);
if (errors.length) {
  console.error("WebKit failures:\n" + errors.join("\n"));
  process.exit(1);
}
console.log(`OK — WebKit iPhone 13 first frame (${Math.round(dark * 100)}% near-black, ${colours} colours, panel ${Math.round(panelDark * 100)}% painted)`);
