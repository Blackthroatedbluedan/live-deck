/** Fixed design-space chart card (PowerPoint-style), one layout per orientation. */

export const CARD_LANDSCAPE = { w: 1600, h: 900 } as const;
export const CARD_PORTRAIT = { w: 900, h: 1500 } as const;

export const FONT_U = {
  value: 36,
  category: 32,
  axis: 26,
  headline: 96,
} as const;

/** World-space width of the card (height follows card aspect). */
export const CARD_WORLD_W_LANDSCAPE = 9;
export const CARD_TILT_DEG = 10;

export type CardSpec = { w: number; h: number; portrait: boolean };

export function cardSpecForViewport(vw: number, vh: number): CardSpec {
  const portrait = vw / Math.max(vh, 1) < 0.8;
  const spec = portrait ? CARD_PORTRAIT : CARD_LANDSCAPE;
  return { ...spec, portrait };
}

export function cardWorldSize(spec: CardSpec): { w: number; h: number } {
  const w = spec.portrait
    ? CARD_WORLD_W_LANDSCAPE * (CARD_PORTRAIT.w / CARD_LANDSCAPE.w)
    : CARD_WORLD_W_LANDSCAPE;
  const h = w * (spec.h / spec.w);
  return { w, h };
}

/** Design units → world metres on the card. */
export function unitsPerWorld(spec: CardSpec): number {
  const { w } = cardWorldSize(spec);
  return spec.w / w;
}

/** Plot area inside the card (design units), below HUD hero band. */
export function cardPlotRect(spec: CardSpec): {
  left: number;
  top: number;
  right: number;
  bottom: number;
} {
  if (spec.portrait) {
    return { left: 48, top: 220, right: spec.w - 48, bottom: spec.h - 120 };
  }
  return { left: 64, top: 160, right: spec.w - 64, bottom: spec.h - 72 };
}

export function plotSizeU(spec: CardSpec): { w: number; h: number } {
  const p = cardPlotRect(spec);
  return { w: p.right - p.left, h: p.bottom - p.top };
}

/** Target px per design unit once the card is contain-fit on screen. */
export function pxPerDesignUnit(spec: CardSpec, viewport: { width: number; height: number }): number {
  const { w: worldW, h: worldH } = cardWorldSize(spec);
  const margin = 0.06;
  const availW = viewport.width * (1 - 2 * margin);
  const availH = viewport.height * (1 - 2 * margin);
  const cardAspect = spec.w / spec.h;
  const viewAspect = viewport.width / viewport.height;
  let screenW: number;
  let screenH: number;
  if (cardAspect > viewAspect) {
    screenW = availW;
    screenH = availW / cardAspect;
  } else {
    screenH = availH;
    screenW = availH * cardAspect;
  }
  const fill = spec.portrait ? screenW / viewport.width : screenH / viewport.height;
  void fill;
  return screenW / spec.w;
}

export function labelFontPx(
  role: keyof typeof FONT_U,
  spec: CardSpec,
  viewport: { width: number; height: number },
): number {
  return FONT_U[role] * pxPerDesignUnit(spec, viewport);
}