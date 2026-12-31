import type { ViewportInfo } from "../../../worlds/types.js";
import type { ChartSlide } from "../../schema/chart-slides.js";

export interface ChartHudLayoutOptions {
  hasSidePanel: boolean;
  barRace: boolean;
  pie?: boolean;
  timeline?: boolean;
  elevationDeg?: number;
  /** Higher → camera fills more of the HUD window (zoom in). */
  cameraFill?: number;
}

export function chartHudLayoutFor(
  slide: ChartSlide,
  viewport?: Pick<ViewportInfo, "width" | "height">,
): ChartHudLayoutOptions {
  const portrait = viewport
    ? viewport.width / Math.max(viewport.height, 1) < 0.85
    : false;
  const shortWide = viewport
    ? viewport.height < 460 && viewport.width > viewport.height * 1.05
    : false;
  const baseFill =
    slide.type === "pie"
      ? 0.78
      : slide.type === "bar-race"
        ? 0.72
        : slide.type === "scatter"
          ? 0.62
          : slide.type === "timeline"
            ? 0.58
            : slide.type === "bar" || slide.type === "comparison"
              ? 0.64
              : undefined;
  let cameraFill = portrait && baseFill !== undefined ? Math.min(0.9, baseFill * 1.14) : baseFill;
  if (shortWide) {
    cameraFill = Math.min(0.94, (cameraFill ?? 0.66) * 1.36);
  }

  return {
    hasSidePanel: slide.type === "bar" || slide.type === "table" || slide.type === "bar-race",
    barRace: slide.type === "bar-race",
    pie: slide.type === "pie",
    timeline: slide.type === "timeline",
    elevationDeg: slide.type === "pie" ? (portrait ? 38 : 42) : undefined,
    cameraFill,
  };
}

/** Normalised viewport margins (0–1) reserved for DOM HUD — chart camera fits the remainder. */
export function chartHudMargins(
  viewport: ViewportInfo,
  options: ChartHudLayoutOptions,
): { left: number; top: number; right: number; bottom: number } {
  const portrait = viewport.width / Math.max(viewport.height, 1) < 0.85;
  const shortWide = viewport.height < 460 && viewport.width > viewport.height * 1.05;

  if (options.barRace && shortWide) {
    return {
      left: 0.04,
      top: 0.4,
      right: 0.36,
      bottom: 0.06,
    };
  }

  if (shortWide) {
    return {
      left: 0.04,
      top: 0.1,
      right: 0.04,
      bottom: 0.05,
    };
  }

  if (portrait) {
    return {
      left: options.timeline ? 0.1 : 0.045,
      top: 0.11,
      right: options.timeline ? 0.1 : 0.045,
      bottom: options.hasSidePanel ? 0.32 : options.pie ? 0.22 : 0.08,
    };
  }

  if (options.barRace) {
    return {
      left: 0.02,
      top: portrait ? 0.22 : 0.28,
      right: 0.28,
      bottom: 0.08,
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