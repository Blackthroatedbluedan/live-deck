import type { ViewportInfo } from "../../../worlds/types.js";

export interface ChartHudLayoutOptions {
  hasSidePanel: boolean;
  barRace: boolean;
}

/** Normalised viewport margins (0–1) reserved for DOM HUD — chart camera fits the remainder. */
export function chartHudMargins(
  viewport: ViewportInfo,
  options: ChartHudLayoutOptions,
): { left: number; top: number; right: number; bottom: number } {
  const portrait = viewport.width / Math.max(viewport.height, 1) < 0.85;

  if (portrait) {
    return {
      left: 0.02,
      top: 0.11,
      right: 0.02,
      bottom: options.hasSidePanel ? 0.24 : 0.08,
    };
  }

  if (options.barRace) {
    return {
      left: 0.02,
      top: 0.13,
      right: 0.34,
      bottom: 0.07,
    };
  }

  if (options.hasSidePanel) {
    return {
      left: 0.02,
      top: 0.12,
      right: 0.3,
      bottom: 0.07,
    };
  }

  return {
    left: 0.02,
    top: 0.12,
    right: 0.05,
    bottom: 0.07,
  };
}