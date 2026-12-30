import type { ViewportInfo } from "../../worlds/types.js";

/** CSS pixel size of holo panel — targets ~70% of shorter viewport axis once projected. */
export function getPanelPixelSize(width: number, height: number): { width: number; height: number } {
  const portrait = height >= width;
  const short = Math.min(width, height);

  if (portrait) {
    return {
      width: Math.round(width * 0.76),
      height: Math.round(Math.min(height * 0.58, short * 0.88)),
    };
  }
  return {
    width: Math.round(Math.min(width * 0.56, short * 0.9)),
    height: Math.round(height * 0.84),
  };
}

export function getViewportInfo(width: number, height: number, dpr: number): ViewportInfo {
  return {
    width,
    height,
    devicePixelRatio: dpr,
    panelPx: getPanelPixelSize(width, height),
  };
}

export function adaptivePixelRatio(width: number, dpr: number): number {
  if (width < 420) return Math.min(dpr, 1.25);
  if (width < 900) return Math.min(dpr, 1.5);
  return Math.min(dpr, 2);
}