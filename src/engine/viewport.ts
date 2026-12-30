import type { ViewportInfo } from "../../worlds/types.js";

export function getPanelPixelSize(width: number, height: number): { width: number; height: number } {
  const portrait = height >= width;
  if (portrait) {
    return {
      width: Math.min(Math.round(width * 0.88), 380),
      height: Math.min(Math.round(height * 0.42), 360),
    };
  }
  if (width < 700) {
    return {
      width: Math.min(Math.round(width * 0.52), 400),
      height: Math.min(Math.round(height * 0.72), 300),
    };
  }
  return {
    width: Math.min(Math.round(width * 0.38), 520),
    height: Math.min(Math.round(height * 0.62), 400),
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