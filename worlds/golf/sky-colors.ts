import skySpec from "./coastal-sky.json";

export type Rgb255 = [number, number, number];

export function hexToRgb255(hex: string): Rgb255 {
  const h = hex.replace("#", "");
  return [
    Number.parseInt(h.slice(0, 2), 16),
    Number.parseInt(h.slice(2, 4), 16),
    Number.parseInt(h.slice(4, 6), 16),
  ];
}

export function sampleCoastalSkyGradient(t: number): Rgb255 {
  const stops = skySpec.gradientStops;
  const clamped = Math.max(0, Math.min(1, t));
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    if (clamped >= a.t && clamped <= b.t) {
      const u = (clamped - a.t) / (b.t - a.t || 1);
      const ca = hexToRgb255(a.hex);
      const cb = hexToRgb255(b.hex);
      return [
        Math.round(ca[0] + (cb[0] - ca[0]) * u),
        Math.round(ca[1] + (cb[1] - ca[1]) * u),
        Math.round(ca[2] + (cb[2] - ca[2]) * u),
      ];
    }
  }
  return hexToRgb255(stops[stops.length - 1]!.hex);
}

export function isBlueDominantRgb(rgb: Rgb255): boolean {
  const [r, g, b] = rgb;
  return b > r && b > g;
}

export function coastalSkyFogHex(): number {
  return Number.parseInt(skySpec.fogHex.replace("#", ""), 16);
}

export function coastalSkyColorSamples(): { zenith: Rgb255; horizon: Rgb255 } {
  return {
    zenith: sampleCoastalSkyGradient(0),
    horizon: sampleCoastalSkyGradient(1),
  };
}

export function drawCoastalSkyGradient(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  for (const stop of skySpec.gradientStops) {
    g.addColorStop(stop.t, stop.hex);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}