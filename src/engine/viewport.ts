import type { ViewportInfo } from "../../worlds/types.js";

export function getTextPanelFraction(width: number, height: number): number {
  const portrait = height >= width;
  return portrait ? 0.42 : 0.36;
}

export function getViewportInfo(width: number, height: number, dpr: number): ViewportInfo {
  return {
    width,
    height,
    textPanelFraction: getTextPanelFraction(width, height),
    devicePixelRatio: dpr,
  };
}

export function applyTextPanelLayout(panel: HTMLElement, width: number, height: number): void {
  const portrait = height >= width;
  const fraction = getTextPanelFraction(width, height);
  panel.style.position = "absolute";
  panel.style.boxSizing = "border-box";
  panel.style.overflow = "auto";
  (panel.style as CSSStyleDeclaration & { webkitOverflowScrolling?: string }).webkitOverflowScrolling =
    "touch";

  if (portrait) {
    panel.style.left = "0";
    panel.style.right = "0";
    panel.style.bottom = "0";
    panel.style.top = "auto";
    panel.style.width = "100%";
    panel.style.height = `${fraction * 100}%`;
    panel.style.maxHeight = `${fraction * 100}%`;
  } else {
    panel.style.top = "0";
    panel.style.right = "0";
    panel.style.bottom = "0";
    panel.style.left = "auto";
    panel.style.width = `${fraction * 100}%`;
    panel.style.height = "100%";
  }
}