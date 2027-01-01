/** Shared 3D chart label rules — min readable size and non-overlapping layout. */

import { applyLabelTextFit } from "./label-text-fit.js";

export const MIN_CHART_LABEL_PX_PHONE = 13;
export const MIN_CHART_LABEL_PX_LAPTOP = 15;

export const CHART_LABEL_OVERLAP_SEL =
  ".chart-3d-label-value, .chart-3d-label-category, .chart-3d-label-axis, .chart-timeline-event, .chart-timeline-year, .chart-pie-callout";

function minLabelPx(viewportWidth: number): number {
  return viewportWidth < 480 ? MIN_CHART_LABEL_PX_PHONE : MIN_CHART_LABEL_PX_LAPTOP;
}

function applyCategoryWrap(el: HTMLElement): void {
  el.style.whiteSpace = "normal";
  el.style.overflowWrap = "break-word";
  el.style.wordBreak = "normal";
  el.style.display = "-webkit-box";
  el.style.webkitLineClamp = "2";
  el.style.webkitBoxOrient = "vertical";
  el.style.overflow = "hidden";
  el.style.textOverflow = "clip";
}

function rectsOverlap(a: DOMRect, b: DOMRect, gap = 3): boolean {
  return !(
    a.right <= b.left + gap ||
    b.right <= a.left + gap ||
    a.bottom <= b.top + gap ||
    b.bottom <= a.top + gap
  );
}

function usesChartCardLabels(): boolean {
  return document.querySelector(".chart-card-label") !== null;
}

/** Raise sub-min fonts and resolve label collisions (wrap / abbreviate / rotate / drop). */
export function applyChart3dLabelLayout(viewportWidth: number): void {
  const minPx = minLabelPx(viewportWidth);
  const nodes = [
    ...new Set(
      [...document.querySelectorAll<HTMLElement>(".chart-3d-label")],
    ),
  ];

  const cardMode = usesChartCardLabels();

  for (const el of nodes) {
    if (!cardMode) {
      el.style.visibility = "";
      el.style.maxWidth = "";
      el.style.whiteSpace = "";
      el.style.transform = "";
    }
  }

  for (const el of nodes) {
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (!Number.isNaN(fs) && fs > 0 && fs < minPx) {
      el.style.fontSize = `${minPx}px`;
    }
    if (!cardMode && el.classList.contains("chart-3d-label-category")) {
      el.style.maxWidth = viewportWidth < 480 ? "5.75rem" : "8.5rem";
      applyCategoryWrap(el);
    }
    if (!cardMode && el.classList.contains("chart-timeline-event")) {
      el.style.maxWidth = viewportWidth < 480 ? "9.5rem" : "7.5rem";
      applyCategoryWrap(el);
    }
  }

  if (cardMode) {
    for (const el of nodes) {
      if (el.classList.contains("chart-3d-label-value")) continue;
      applyLabelTextFit(el, minPx);
    }
    const sorted = [...nodes].sort(
      (a, b) => Number(b.dataset.layoutPriority ?? "0") - Number(a.dataset.layoutPriority ?? "0"),
    );
    const placed: DOMRect[] = [];
    for (const el of sorted) {
      let rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;
      let collides = placed.some((p) => rectsOverlap(rect, p));
      if (collides && el.classList.contains("chart-timeline-event")) {
        el.style.transform = "rotate(-36deg)";
        el.style.transformOrigin = "center center";
        rect = el.getBoundingClientRect();
        collides = placed.some((p) => rectsOverlap(rect, p));
      }
      if (collides && el.classList.contains("chart-pie-callout")) {
        el.style.transform = "rotate(-18deg)";
        rect = el.getBoundingClientRect();
        collides = placed.some((p) => rectsOverlap(rect, p));
      }
      if (collides && Number(el.dataset.layoutPriority ?? "0") < 11) {
        el.style.visibility = "hidden";
        continue;
      }
      placed.push(rect);
    }
    return;
  }

  const sorted = [...nodes].sort(
    (a, b) => Number(b.dataset.layoutPriority ?? "0") - Number(a.dataset.layoutPriority ?? "0"),
  );

  const placed: DOMRect[] = [];
  for (const el of sorted) {
    let rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;

    let collides = placed.some((p) => rectsOverlap(rect, p));
    if (!collides) {
      placed.push(rect);
      continue;
    }

    if (collides && el.classList.contains("chart-3d-label-category")) {
      applyCategoryWrap(el);
      const wider = viewportWidth < 480 ? "7.25rem" : "9rem";
      el.style.maxWidth = wider;
      rect = el.getBoundingClientRect();
      collides = placed.some((p) => rectsOverlap(rect, p));
    }

    if (collides && el.classList.contains("chart-3d-label-axis")) {
      el.style.transform = "rotate(-48deg)";
      rect = el.getBoundingClientRect();
      collides = placed.some((p) => rectsOverlap(rect, p));
    }

    if (collides && el.classList.contains("chart-timeline-event")) {
      placed.push(rect);
      continue;
    }

    if (collides) {
      el.style.visibility = "hidden";
      continue;
    }

    placed.push(rect);
  }
}

export function minChartLabelFontPx(): number {
  let minPx = 999;
  document.querySelectorAll<HTMLElement>(CHART_LABEL_OVERLAP_SEL).forEach((el) => {
    if (getComputedStyle(el).visibility === "hidden") return;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (!Number.isNaN(fs)) minPx = Math.min(minPx, fs);
  });
  return minPx > 200 ? 0 : minPx;
}

export function chartLabelEdgeClipCount(
  cardScreen: { left: number; top: number; right: number; bottom: number } | null,
  padPx = 16,
): number {
  if (!cardScreen) return 0;
  let n = 0;
  for (const el of document.querySelectorAll<HTMLElement>(CHART_LABEL_OVERLAP_SEL)) {
    if (getComputedStyle(el).visibility === "hidden") continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (
      r.left < cardScreen.left + padPx ||
      r.right > cardScreen.right - padPx ||
      r.top < cardScreen.top + padPx ||
      r.bottom > cardScreen.bottom - padPx
    ) {
      n++;
    }
  }
  return n;
}

export type ScreenRect = { left: number; top: number; right: number; bottom: number };

function rectPairOverlap(a: ScreenRect, b: ScreenRect, gap = 2): boolean {
  return rectsOverlap(a as DOMRect, b as DOMRect, gap);
}

export function chartLabelOverlapCount(extraObstacles: ScreenRect[] = []): number {
  let count = 0;
  const els = [...document.querySelectorAll<HTMLElement>(CHART_LABEL_OVERLAP_SEL)].filter(
    (el) => getComputedStyle(el).visibility !== "hidden" && el.getClientRects().length > 0,
  );
  const labelRects: ScreenRect[] = [];
  for (let i = 0; i < els.length; i++) {
    const a = els[i]!.getBoundingClientRect();
    if (a.width < 2) continue;
    labelRects.push(a);
    for (let j = i + 1; j < els.length; j++) {
      const b = els[j]!.getBoundingClientRect();
      if (b.width < 2) continue;
      if (!rectsOverlap(a, b, 2)) continue;
      const iw = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const ih = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (iw > 0 && ih > 0) count++;
    }
  }
  for (const obs of extraObstacles) {
    if (obs.right - obs.left < 2 || obs.bottom - obs.top < 2) continue;
    for (const lr of labelRects) {
      if (rectPairOverlap(lr, obs, 1)) count++;
    }
  }
  return count;
}

export function chartLabelsLegible(viewportWidth: number): boolean {
  const minPx = minLabelPx(viewportWidth);
  const m = minChartLabelFontPx();
  return m >= minPx - 0.5 && chartLabelOverlapCount() === 0;
}