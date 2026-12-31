import type { ChartSlide } from "../../schema/chart-slides.js";
import { isChartSlide } from "../../schema/chart-slides.js";
import { colorAt, colorToCssHex } from "./theme.js";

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

function sidePanelHtml(slide: ChartSlide): string {
  if (slide.type === "bar") {
    const rows = slide.series
      .map((s) => {
        const total = s.values.reduce((a, v) => a + v, 0);
        return `<tr><td>${esc(s.name)}</td><td>${total}</td></tr>`;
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
    const rows = last.map((e) => `<tr><td>${esc(e.label)}</td><td>${e.value}</td></tr>`).join("");
    return `<table class="chart-side-table"><thead><tr><th>Sector</th><th>Value</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  return "";
}

export interface BarRaceHudState {
  period: string;
  progress: number;
}

export interface ChartHudOptions {
  piePortraitLegend?: boolean;
  accent?: number;
}

export function renderChartHud(
  slide: ChartSlide,
  race?: BarRaceHudState,
  options?: ChartHudOptions,
): string {
  if (!isChartSlide(slide)) return "";
  const hero = chartHeroValue(slide);
  const title = slide.title ?? slide.type;
  const sub = slide.subtitle ?? "";
  const side = sidePanelHtml(slide);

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

  if (options?.piePortraitLegend && slide.type === "pie") {
    const accent = options.accent ?? 0x6ee7ff;
    const total = slide.slices.reduce((a, s) => a + s.value, 0);
    const rows = slide.slices
      .map((s, i) => {
        const hex = colorToCssHex(colorAt(i, s.color, accent));
        return `<li><span class="chart-pie-legend-swatch" style="background:${esc(hex)}"></span><span>${esc(s.label)}</span><strong>${esc(((s.value / total) * 100).toFixed(0))}%</strong></li>`;
      })
      .join("");
    parts.push(
      `<ul class="chart-pie-legend" ${attr("chart-pie-legend", 9)}>${rows}</ul>`,
    );
  }

  parts.push("</div>");
  return parts.join("");
}