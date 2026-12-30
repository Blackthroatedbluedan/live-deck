import type { Slide } from "../../schema/deck.js";
import { isChartSlide } from "../../schema/chart-slides.js";
import type { LabelPlacement } from "./types.js";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function attr(id: string, priority: number): string {
  return `data-layout-id="${id}" data-layout-priority="${priority}"`;
}

/** Nudge overlapping label anchors apart in normalized stage space. */
export function deoverlapLabels(labels: LabelPlacement[]): LabelPlacement[] {
  const out = labels.map((l) => ({ ...l }));
  out.sort((a, b) => a.y - b.y || a.x - b.x);
  const minDy = 0.072;
  const minDx = 0.18;
  for (let i = 1; i < out.length; i++) {
    const prev = out[i - 1]!;
    const cur = out[i]!;
    if (cur.y - prev.y < minDy && Math.abs(cur.x - prev.x) < minDx) {
      cur.y = Math.min(0.94, prev.y + minDy);
    }
    if (cur.y > 0.94) cur.y = 0.94;
  }
  return out;
}

/** HTML label layer rendered in holo panel; placements come from 3D layout sync. */
export function renderChartSlideShell(
  slide: Slide,
  placements: LabelPlacement[],
): string {
  if (!isChartSlide(slide)) return "";
  placements = deoverlapLabels(placements);
  const parts: string[] = [];
  parts.push(`<div class="slide slide-chart slide-chart-${esc(slide.type)}">`);
  if (slide.title) parts.push(`<h2 class="chart-title" ${attr("chart-title", 12)}>${esc(slide.title)}</h2>`);
  if (slide.subtitle) {
    parts.push(`<p class="chart-subtitle" ${attr("chart-subtitle", 11)}>${esc(slide.subtitle)}</p>`);
  }
  parts.push(`<div class="chart-label-stage" ${attr("chart-stage", 5)}>`);
  for (const p of placements) {
    const pctLeft = (p.x * 100).toFixed(2);
    const pctTop = (p.y * 100).toFixed(2);
    parts.push(
      `<div class="chart-label chart-label-${p.role}" style="left:${pctLeft}%;top:${pctTop}%" ${attr(p.id, p.priority)}>${esc(p.text)}</div>`,
    );
  }
  parts.push("</div></div>");
  return parts.join("");
}

export function emptyPlacements(): LabelPlacement[] {
  return [];
}

function rectsOverlap(a: DOMRect, b: DOMRect, gap = 2): boolean {
  return !(
    a.right + gap <= b.left ||
    b.right + gap <= a.left ||
    a.bottom + gap <= b.top ||
    b.bottom + gap <= a.top
  );
}

function insideStage(r: DOMRect, stage: DOMRect, pad = 1): boolean {
  return (
    r.left >= stage.left - pad &&
    r.top >= stage.top - pad &&
    r.right <= stage.right + pad &&
    r.bottom <= stage.bottom + pad
  );
}

/** Resolve overlaps by nudging labels; hide lowest-priority labels that cannot fit. */
export function layoutChartLabelsInStage(stage: HTMLElement | null): {
  overlaps: boolean;
  overflow: boolean;
} {
  if (!stage) return { overlaps: false, overflow: false };
  const labels = [...stage.querySelectorAll<HTMLElement>(".chart-label")];
  const stageBox = stage.getBoundingClientRect();

  labels.forEach((el) => {
    el.style.visibility = "visible";
    el.style.transform = "translate(-50%, -50%)";
  });

  labels.sort(
    (a, b) =>
      Number(b.dataset.layoutPriority ?? "0") - Number(a.dataset.layoutPriority ?? "0"),
  );

  const kept: DOMRect[] = [];
  let overlaps = false;

  for (const el of labels) {
    let nudgeX = 0;
    let nudgeY = 0;
    let ok = false;
    for (let attempt = 0; attempt < 48; attempt++) {
      el.style.transform = `translate(calc(-50% + ${nudgeX}px), calc(-50% + ${nudgeY}px))`;
      const r = el.getBoundingClientRect();
      let hit = false;
      for (const k of kept) {
        if (rectsOverlap(r, k)) {
          hit = true;
          break;
        }
      }
      if (!hit && insideStage(r, stageBox)) {
        kept.push(r);
        ok = true;
        break;
      }
      nudgeY += 5;
      if (attempt % 12 === 11) {
        nudgeY = 0;
        nudgeX += nudgeX >= 0 ? 8 : -8;
        if (attempt % 24 === 23) nudgeX = -Math.abs(nudgeX) - 8;
      }
    }
    if (!ok) el.style.visibility = "hidden";
  }

  for (const el of labels) {
    if (el.style.visibility === "hidden") continue;
    if (!insideStage(el.getBoundingClientRect(), stageBox, 1)) {
      el.style.visibility = "hidden";
    }
  }

  for (let i = 0; i < kept.length; i++) {
    for (let j = i + 1; j < kept.length; j++) {
      if (rectsOverlap(kept[i]!, kept[j]!)) overlaps = true;
    }
  }

  return { overlaps, overflow: false };
}