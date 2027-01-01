import type { ViewportInfo } from "../../worlds/types.js";

/** Max CSS width for holo panel (content height is measured). */
export function isShortWideViewport(width: number, height: number): boolean {
  return height < 460 && width > height * 1.05;
}

export function getPanelWidthMax(width: number, height: number): number {
  const short = Math.min(width, height);
  if (isShortWideViewport(width, height)) {
    return Math.round(Math.min(width * 0.48, short * 0.66));
  }
  return Math.round(Math.min(width * 0.62, short * 0.72));
}

/** Clamp for fit-content panel height before projection. */
export function getPanelHeightLimits(width: number, height: number): { min: number; max: number } {
  const short = Math.min(width, height);
  if (isShortWideViewport(width, height)) {
    return {
      min: Math.round(short * 0.16),
      max: Math.round(height * 0.42),
    };
  }
  return {
    min: Math.round(short * 0.22),
    max: Math.round(Math.min(height * 0.52, short * 0.56)),
  };
}

export function getViewportInfo(width: number, height: number, dpr: number): ViewportInfo {
  const w = getPanelWidthMax(width, height);
  const { min, max } = getPanelHeightLimits(width, height);
  return {
    width,
    height,
    devicePixelRatio: dpr,
    panelPx: { width: w, height: Math.round((min + max) / 2) },
  };
}

export function adaptivePixelRatio(width: number, dpr: number): number {
  if (width < 420) return Math.min(dpr, 1.25);
  if (width < 900) return Math.min(dpr, 1.5);
  return Math.min(dpr, 2);
}