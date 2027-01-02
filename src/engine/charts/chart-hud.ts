import { Color } from "three";
import type { Slide } from "../../schema/deck.js";
import type { ChartSlide } from "../../schema/chart-slides.js";
import { isChartSlide } from "../../schema/chart-slides.js";
import { formatNumberFromValues } from "./chart-number-format.js";
import type { WorldChartPalette } from "./chart-palette.js";
import { colorAt } from "./theme.js";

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

export function chartHeroValue(slide: ChartSlide): string {
  switch (slide.type) {
    case "bar": {
      const total = slide.series.reduce(
        (a, s) => a + s.values.reduce((x, v) => x + v, 0),
        0,
      );
      return total.toLocaleString();
    }
    case "comparison": {
      const max = Math.max(...slide.items.map((i) => i.value));
      return String(max);
    }
    case "gauge":
      return `${slide.value}${slide.unit ?? ""}`;
    case "bar-race": {
      const last = slide.frames[slide.frames.length - 1];
      const sum = last?.entries.reduce((a, e) => a + e.value, 0) ?? 0;
      return sum.toLocaleString();
    }
    case "pie": {
      const t = slide.slices.reduce((a, s) => a + s.value, 0);
      return t.toLocaleString();
    }
    case "waterfall": {
      let c = 0;
      slide.steps.forEach((s) => {
        if (!s.subtotal) c += s.value;
      });
      return c.toLocaleString();
    }
    case "funnel":
      return slide.stages[0]?.value.toLocaleString() ?? "0";
    default:
      return "";
  }
}

function sidePanelHtml(slide: ChartSlide, accent: number, palette?: WorldChartPalette): string {
  if (slide.type === "bar") {
    const rows = slide.series
      .map((s, i) => {
        const swatch = new Color(colorAt(i, s.color, accent, palette)).getHexString();
        const total = s.values.reduce((a, v) => a + v, 0);
        const formatted = formatNumberFromValues(total, s.values);
        return `<tr><td><span class="chart-swatch" style="background:#${swatch}"></span>${esc(s.name)}</td><td>${formatted}</td></tr>`;
      })
      .join("");
    return `<table class="chart-side-table"><thead><tr><th>Series</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  if (slide.type === "table") {
    const head = slide.headers.map((h) => `<th>${esc(h)}</th>`).join("");
    const body = slide.rows
      .map((r) => `<tr>${r.map((c) => `<td>${esc(String(c))}</td>`).join("")}</tr>`)
      .join("");
    return `<table class="chart-side-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
  }
  if (slide.type === "bar-race") {
    const last = slide.frames[slide.frames.length - 1]!.entries;
    const allRaceValues = slide.frames.flatMap((f) => f.entries.map((e) => e.value));
    const rows = last
      .map((e) => {
        const formatted = formatNumberFromValues(e.value, allRaceValues);
        return `<tr><td>${esc(e.label)}</td><td>${formatted}</td></tr>`;
      })
      .join("");
    return `<table class="chart-side-table"><thead><tr><th>Sector</th><th>Value</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  return "";
}

export interface BarRaceHudState {
  period: string;
  progress: number;
}

export function renderChartHud(
  slide: ChartSlide,
  accent: number,
  palette?: WorldChartPalette,
  race?: BarRaceHudState,
): string {
  if (!isChartSlide(slide)) return "";
  const hero = chartHeroValue(slide);
  const title = slide.title ?? slide.type;
  const sub = slide.subtitle ?? "";
  const side = sidePanelHtml(slide, accent, palette);

  const parts: string[] = [];
  parts.push('<div class="chart-hud-inner">');
  parts.push(`<header class="chart-hero" ${attr("chart-hero", 12)}>`);
  if (hero) parts.push(`<div class="chart-hero-value" ${attr("chart-hero-value", 11)}>${esc(hero)}</div>`);
  parts.push(`<h1 class="chart-hero-title" ${attr("chart-hero-title", 10)}>${esc(title)}</h1>`);
  if (sub) parts.push(`<p class="chart-hero-sub" ${attr("chart-hero-sub", 9)}>${esc(sub)}</p>`);
  parts.push("</header>");

  if (slide.type === "bar-race") {
    const period = race?.period ?? slide.frames[0]!.time;
    const prog = race?.progress ?? 0;
    parts.push(`<div class="chart-race-ui" ${attr("chart-race-ui", 10)}>`);
    parts.push(`<div class="chart-race-period" ${attr("chart-race-period", 11)}>${esc(period)}</div>`);
    parts.push(
      `<div class="chart-race-progress" ${attr("chart-race-progress", 8)}><span style="width:${Math.round(prog * 100)}%"></span></div>`,
    );
    parts.push(
      `<button type="button" class="chart-race-replay" ${attr("chart-race-replay", 7)} aria-label="Replay">↻</button>`,
    );
    parts.push("</div>");
  }

  if (side) {
    parts.push(`<aside class="chart-side-panel" ${attr("chart-side-panel", 8)}>${side}</aside>`);
  }
  parts.push("</div>");
  return parts.join("");
}

export function renderChartHudLayers(
  layers: { index: number; alpha: number }[],
  slides: Slide[],
  accentFor: (index: number) => number,
  palette: WorldChartPalette | undefined,
  raceForIndex: (index: number) => BarRaceHudState | undefined,
): string {
  if (!layers.length) return "";
  const parts: string[] = ['<div class="chart-hud-stack">'];
  for (const layer of layers) {
    const slide = slides[layer.index];
    if (!slide || !isChartSlide(slide)) continue;
    parts.push(
      `<div class="chart-hud-layer" style="opacity:${layer.alpha.toFixed(3)}">`,
    );
    parts.push(renderChartHud(slide, accentFor(layer.index), palette, raceForIndex(layer.index)));
    parts.push("</div>");
  }
  parts.push("</div>");
  return parts.join("");
}