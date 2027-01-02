import type { ViewportInfo } from "../../../worlds/types.js";
import type { ChartSlide } from "../../schema/chart-slides.js";

export interface ChartHudLayoutOptions {
  hasSidePanel: boolean;
  barRace: boolean;
  elevationDeg?: number;
  pieChart?: boolean;
  largeLaptopPie?: boolean;
}

export function chartHudLayoutFor(slide: ChartSlide, largeLaptopPie = false): ChartHudLayoutOptions {
  return {
    hasSidePanel: slide.type === "bar" || slide.type === "table" || slide.type === "bar-race",
    barRace: slide.type === "bar-race",
    elevationDeg: slide.type === "pie" ? 28 : undefined,
    pieChart: slide.type === "pie",
    largeLaptopPie,
  };
}

export function largeLaptopPieActive(
  layout: ChartHudLayoutOptions,
  viewport: { width: number; height: number },
): boolean {
  return Boolean(layout.pieChart && layout.largeLaptopPie) && viewport.width >= 1024 && viewport.height >= 600;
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
      top: 0.26,
      right: 0.36,
      bottom: 0.06,
    };
  }

  if (portrait) {
    return {
      left: 0.045,
      top: 0.11,
      right: 0.045,
      bottom: options.hasSidePanel ? 0.24 : 0.08,
    };
  }

  if (options.barRace) {
    return {
      left: 0.02,
      top: portrait ? 0.22 : 0.3,
      right: 0.34,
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