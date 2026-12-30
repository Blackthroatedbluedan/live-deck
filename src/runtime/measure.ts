import type { MeasureResult } from "./types.js";

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function rect(el: Element): Rect {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

function overlaps(a: Rect, b: Rect, pad = 2): boolean {
  return !(
    a.right + pad < b.left ||
    a.left - pad > b.right ||
    a.bottom + pad < b.top ||
    a.top - pad > b.bottom
  );
}

export function measureActiveSlide(active: HTMLElement | null): MeasureResult {
  if (!active) {
    return { slideId: "", hasChart: false, labelsOk: true, overflowOk: true };
  }
  const slideId = active.dataset.slideId ?? "";
  const hasChart = !!active.querySelector(".chart-wrap svg");
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 4;

  const labelSel = ".bar-label, .slice-label, .category-label, .axis-label, .legend-item";
  const labels = [...active.querySelectorAll(labelSel)].filter(
    (n) => (n as HTMLElement).offsetParent !== null && getComputedStyle(n).opacity !== "0",
  );

  let labelFail: string | undefined;
  for (let i = 0; i < labels.length; i++) {
    const ri = rect(labels[i]);
    if (ri.left < margin || ri.top < margin || ri.right > vw - margin || ri.bottom > vh - margin) {
      labelFail = "label-outside-viewport";
      break;
    }
    for (let j = i + 1; j < labels.length; j++) {
      if (overlaps(ri, rect(labels[j]))) {
        labelFail = "label-overlap";
        break;
      }
    }
    if (labelFail) break;
  }

  const deck = document.getElementById("deck");
  let overflowOk = true;
  if (deck) {
    const dr = deck.getBoundingClientRect();
    const content = active.querySelector(".chart-wrap, .kpi-block, .slide-title, .table-scroll");
    if (content) {
      const cr = content.getBoundingClientRect();
      if (cr.bottom > dr.bottom + 8 || cr.right > dr.right + 8) {
        overflowOk = false;
      }
    }
  }

  return {
    slideId,
    hasChart,
    labelsOk: !labelFail,
    labelFail,
    overflowOk,
  };
}