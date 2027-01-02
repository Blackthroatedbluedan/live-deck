import type { ChartSlide } from "../../src/schema/chart-slides.js";
import type { WorldChartPalette } from "../../src/engine/charts/chart-palette.js";
import { formatter } from "./dom.js";

export type Of<T extends ChartSlide["type"]> = Extract<ChartSlide, { type: T }>;

export function seriesColor(p: WorldChartPalette, i: number, override?: string): number {
  if (override) {
    const m = /^(?:#|0x)([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(override.trim());
    if (m) {
      const h = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join("") : m[1]!;
      return parseInt(h, 16);
    }
  }
  return p.series[i % p.series.length]!;
}

export interface WaterfallStep {
  label: string;
  from: number;
  to: number;
  kind: "total" | "close" | "up" | "down";
  value: number;
}

/** Same reading as the other worlds: the first subtotal opens, the last one closes on the running total. */
export function waterfallSteps(slide: Of<"waterfall">): WaterfallStep[] {
  let run = 0;
  const n = slide.steps.length;
  return slide.steps.map((s, i) => {
    if (i === 0 && s.subtotal) {
      run = s.value;
      return { label: s.label, from: 0, to: run, kind: "total", value: run };
    }
    if (s.subtotal && (i === n - 1 || s.value === 0)) {
      return { label: s.label, from: 0, to: run, kind: i === n - 1 ? "close" : "total", value: run };
    }
    const from = run;
    run = Math.round((run + s.value) * 1e6) / 1e6;
    return { label: s.label, from, to: run, kind: s.value < 0 ? "down" : "up", value: s.value };
  });
}

export function numericColumn(slide: Of<"table">): number {
  return slide.headers.findIndex((_, c) => c > 0 && slide.rows.every((r) => typeof r[c] === "number"));
}

const sum = (v: number[]) => Math.round(v.reduce((a, b) => a + b, 0) * 1e6) / 1e6;

export function headline(slide: ChartSlide): string {
  if (slide.headline !== undefined) return String(slide.headline);
  switch (slide.type) {
    case "bar": {
      const all = slide.series.flatMap((s) => s.values);
      // Adding up side-by-side series (this year plus last year) rarely means anything.
      if (slide.series.length > 1 && slide.variant === "grouped") return "";
      return all.some((v) => v < 0) ? "" : formatter(all)(sum(all));
    }
    case "comparison": {
      const all = slide.items.map((i) => i.value);
      return formatter(all)(Math.max(...all));
    }
    case "pie": {
      const all = slide.slices.map((s) => s.value);
      const total = sum(all);
      // Slices already given as percentages or fractions add up to nothing worth headlining.
      if (Math.abs(total - 100) < 1 || Math.abs(total - 1) < 0.01) return "";
      return formatter(all)(total);
    }
    case "waterfall": {
      const steps = waterfallSteps(slide);
      return formatter(slide.steps.map((s) => s.value))(steps[steps.length - 1]!.to);
    }
    case "line-area": {
      const s = slide.series[0]!;
      return s.values.length ? formatter(s.values)(s.values[s.values.length - 1]!) : "";
    }
    case "funnel":
      return formatter(slide.stages.map((s) => s.value))(slide.stages[0]!.value);
    default:
      return "";
  }
}

export interface PanelData {
  title: string;
  headers: string[];
  rows: { cells: string[]; color?: number }[];
}

function derivedPanel(slide: ChartSlide, p: WorldChartPalette): PanelData | null {
  const list = (title: string, head: string, items: { label: string; value: number; color?: string }[]): PanelData => {
    const f = formatter(items.map((i) => i.value));
    return {
      title,
      headers: [head, "Value"],
      rows: items.map((it, i) => ({ cells: [it.label, f(it.value)], color: seriesColor(p, i, it.color) })),
    };
  };
  switch (slide.type) {
    case "bar": {
      const f = formatter(slide.series.flatMap((s) => s.values));
      const head = slide.xLabel ?? "";
      if (slide.series.length === 1) {
        const s = slide.series[0]!;
        return { title: s.name, headers: [head, slide.yLabel ?? "Value"], rows: slide.categories.map((c, i) => ({ cells: [c, f(s.values[i] ?? 0)] })) };
      }
      if (slide.series.length <= 3) {
        return {
          title: "Breakdown",
          headers: [head, ...slide.series.map((s) => s.name)],
          rows: slide.categories.map((c, i) => ({ cells: [c, ...slide.series.map((s) => f(s.values[i] ?? 0))] })),
        };
      }
      return list("Totals", "Series", slide.series.map((s) => ({ label: s.name, value: sum(s.values), color: s.color })));
    }
    case "line-area": {
      const f = formatter(slide.series.flatMap((s) => s.values));
      return {
        title: "Breakdown",
        headers: ["", ...slide.series.map((s) => s.name)],
        rows: slide.labels.map((l, i) => ({ cells: [l, ...slide.series.map((s) => f(s.values[i] ?? 0))] })),
      };
    }
    case "comparison":
      return list("Comparison", "", slide.items);
    case "pie":
      return list("Share", "", slide.slices);
    case "funnel":
      return list("Stages", "Stage", slide.stages);
    case "waterfall": {
      const f = formatter(slide.steps.map((s) => s.value));
      return {
        title: "Bridge",
        headers: ["", "Change", "Total"],
        rows: waterfallSteps(slide).map((s) => ({
          cells: [s.label, s.kind === "up" ? `+${f(s.value)}` : s.kind === "down" ? f(s.value) : "", f(s.to)],
        })),
      };
    }
    default:
      return null;
  }
}

export function panelFor(slide: ChartSlide, p: WorldChartPalette): PanelData | null {
  if (slide.panel === false || slide.type === "table") return null;
  if (slide.panel === undefined) return slide.type === "bar" ? derivedPanel(slide, p) : null;
  const { title, headers, rows } = slide.panel;
  if (headers && rows) {
    return { title: title ?? "", headers, rows: rows.map((r) => ({ cells: headers.map((_, i) => String(r[i] ?? "")) })) };
  }
  const d = derivedPanel(slide, p);
  return d && title !== undefined ? { ...d, title } : d;
}

export function legendFor(slide: ChartSlide, p: WorldChartPalette): { name: string; color: number }[] {
  if ((slide.type === "bar" || slide.type === "line-area") && slide.series.length > 1) {
    return slide.series.map((s, i) => ({ name: s.name, color: seriesColor(p, i, s.color) }));
  }
  return [];
}
