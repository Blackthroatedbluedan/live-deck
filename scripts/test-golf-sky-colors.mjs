/**
 * Coastal golf sky must stay clear blue (no pink / golden-hour gradients).
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const spec = JSON.parse(
  fs.readFileSync(path.join(root, "worlds", "golf", "coastal-sky.json"), "utf8"),
);

function hexToRgb(hex) {
  const h = hex.replace("#", "");
  return [
    Number.parseInt(h.slice(0, 2), 16),
    Number.parseInt(h.slice(2, 4), 16),
    Number.parseInt(h.slice(4, 6), 16),
  ];
}

function sampleGradient(t) {
  const stops = spec.gradientStops;
  const clamped = Math.max(0, Math.min(1, t));
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (clamped >= a.t && clamped <= b.t) {
      const u = (clamped - a.t) / (b.t - a.t || 1);
      const ca = hexToRgb(a.hex);
      const cb = hexToRgb(b.hex);
      return [
        Math.round(ca[0] + (cb[0] - ca[0]) * u),
        Math.round(ca[1] + (cb[1] - ca[1]) * u),
        Math.round(ca[2] + (cb[2] - ca[2]) * u),
      ];
    }
  }
  return hexToRgb(stops[stops.length - 1].hex);
}

function blueDominant([r, g, b]) {
  return b > r && b > g;
}

const zenith = sampleGradient(0);
const horizon = sampleGradient(1);
const fails = [];

if (!blueDominant(zenith)) {
  fails.push(`zenith rgb(${zenith.join(",")}) is not blue-dominant (need b>r and b>g)`);
}
if (!blueDominant(horizon)) {
  fails.push(`horizon rgb(${horizon.join(",")}) is not blue-dominant (need b>r and b>g)`);
}

if (fails.length) {
  console.error("Golf sky colour test failed:\n" + fails.join("\n"));
  process.exit(1);
}
console.log("OK — coastal sky zenith and horizon are blue-dominant");