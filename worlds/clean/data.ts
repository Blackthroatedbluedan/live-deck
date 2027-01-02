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

/** Measures that mean nothing when added together. Checked first, so "average revenue" is never summed. */
const NOT_ADDITIVE =
  /%|‰|\b(per ?cent(age)?s?|pct|pts|bps|basis points?|rates?|ratios?|averages?|avg|mean|median|typical|per|each|shares?|margins?|scores?|scor(ing)|index|indices|indexes|ratings?|grades?|prices?|pricing|yields?|growth|retention|churn|uptime|utili[sz]ation|efficiency|conversion|satisfaction|nps|csat|roi|arpu|ltv|cac|aov|cpc|cpm|ctr|latency|temperature|speed|density|levels?|mix|composition|split|distribution|multiple|x)\b/i;
const CURRENCY =
  /[$€£¥₹₩₽₺₪]|\b(currency|currencies|money|usd|eur|gbp|jpy|cad|aud|chf|cny|rmb|inr|sek|nok|dkk|nzd|sgd|hkd|krw|brl|mxn|zar|dollars?|euros?|pounds?|yen|yuan|rupees?|revenues?|sales|costs?|spend|spending|expenses?|expenditure|budgets?|profits?|income|earnings|ebitda|arr|mrr|gmv|bookings|billings|cash|funding|payroll|capex|opex|turnover|fees)\b/i;
const COUNT =
  /#|\b(counts?|number of|no\. of|qty|quantity|quantities|units|headcount|orders?|customers?|clients?|users?|accounts?|subscribers?|members?|employees?|people|staff|hires|visitors?|visits?|views|impressions|clicks|sessions|sign-?ups|downloads|installs|leads|deals|tickets|incidents|bugs|defects|cases|claims|calls|messages|requests|transactions|shipments|deliveries|items|pieces|parts|products sold|vehicles|stores|locations|projects|tasks|events|hours|days)\b/i;

const additive = (text: string) => !NOT_ADDITIVE.test(text) && (CURRENCY.test(text) || COUNT.test(text));

/** True only when the values are known to be counts or currency, so that their sum means something. */
export function summable(slide: Of<"bar" | "pie" | "bar-race">): boolean {
  if (slide.unit !== undefined) return additive(slide.unit);
  const text = [slide.title, slide.subtitle, slide.caption];
  if (slide.type === "bar") text.push(slide.yLabel, ...slide.series.map((s) => s.name));
  const all = text.filter(Boolean).join(" | ");
  if (!additive(all)) return false;
  if (slide.type === "pie") {
    // Slices that add up to 100 or 1 are most likely percentages or fractions.
    const total = sum(slide.slices.map((s) => s.value));
    if (Math.abs(total - 100) < 1 || Math.abs(total - 1) < 0.01) return false;
  }
  return true;
}

export function headline(slide: ChartSlide): string {
  if (slide.headline !== undefined) return String(slide.headline);
  switch (slide.type) {
    case "bar": {
      const all = slide.series.flatMap((s) => s.values);
      // Adding up side-by-side series (this year plus last year) rarely means anything.
      if (slide.series.length > 1 && slide.variant === "grouped") return "";
      return all.some((v) => v < 0) || !summable(slide) ? "" : formatter(all)(sum(all));
    }
    case "comparison": {
      const all = slide.items.map((i) => i.value);
      return formatter(all)(Math.max(...all));
    }
    case "pie": {
      const all = slide.slices.map((s) => s.value);
      return summable(slide) ? formatter(all)(sum(all)) : "";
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
  /** Closing row, set in bold. */
  total?: string[];
  /** The rows follow a bar race as it plays. */
  live?: boolean;
}

export const verticalRace = (slide: Of<"bar-race">) => slide.orientation !== "horizontal";

/** Every entry of a race in order of first appearance, with its colour. */
export function raceEntries(slide: Of<"bar-race">, p: WorldChartPalette): { name: string; color: number }[] {
  const out = new Map<string, number>();
  for (const fr of slide.frames) for (const e of fr.entries) if (!out.has(e.label)) out.set(e.label, seriesColor(p, out.size, e.color));
  return [...out].map(([name, color]) => ({ name, color }));
}

/** Most columns a vertical race draws. */
export const MAX_RACE_COLUMNS = 8;

/** The entries a vertical race shows: the largest at the end, kept in order of first appearance. */
export function raceColumns(slide: Of<"bar-race">, p: WorldChartPalette) {
  const all = raceEntries(slide, p);
  if (all.length <= MAX_RACE_COLUMNS) return all;
  const peak = new Map<string, number>();
  for (const fr of slide.frames) for (const e of fr.entries) peak.set(e.label, Math.max(peak.get(e.label) ?? -Infinity, e.value));
  const keep = new Set([...all].sort((a, b) => peak.get(b.name)! - peak.get(a.name)!).slice(0, MAX_RACE_COLUMNS));
  return all.filter((e) => keep.has(e));
}

export interface RaceRow {
  name: string;
  value: number;
  /** Change since the first frame. */
  gain: number;
}

/** Text of the running-total table for one moment of a race. */
export function raceTable(slide: Of<"bar-race">) {
  const f = formatter(slide.frames.flatMap((fr) => fr.entries.map((e) => e.value)));
  const signed = (v: number) => (v > 0 ? `+${f(v)}` : f(v));
  const withTotal = summable(slide);
  return (rows: RaceRow[]) => ({
    rows: rows.map((r) => [signed(r.gain), f(r.value)]),
    total: withTotal ? ["Total", signed(sum(rows.map((r) => r.gain))), f(sum(rows.map((r) => r.value)))] : undefined,
  });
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
      if (!summable(slide)) {
        const at = slide.categories.length - 1;
        return list(slide.categories[at]!, "Series", slide.series.map((s) => ({ label: s.name, value: s.values[at] ?? 0, color: s.color })));
      }
      return list("Totals", "Series", slide.series.map((s) => ({ label: s.name, value: sum(s.values), color: s.color })));
    }
    case "bar-race": {
      const cols = raceColumns(slide, p);
      const value = (i: number, name: string) => slide.frames[i]!.entries.find((e) => e.label === name)?.value ?? 0;
      const end = slide.frames.length - 1;
      const t = raceTable(slide)(cols.map((c) => ({ name: c.name, value: value(end, c.name), gain: value(end, c.name) - value(0, c.name) })));
      return {
        title: "Running total",
        headers: ["", `Since ${slide.frames[0]!.time}`, "Total"],
        rows: cols.map((c, i) => ({ cells: [c.name, ...t.rows[i]!], color: c.color })),
        total: t.total,
        live: true,
      };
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
  if (slide.panel === undefined) {
    return slide.type === "bar" || (slide.type === "bar-race" && verticalRace(slide)) ? derivedPanel(slide, p) : null;
  }
  const { title, headers, rows } = slide.panel;
  if (headers && rows) {
    return { title: title ?? "", headers, rows: rows.map((r) => ({ cells: headers.map((_, i) => String(r[i] ?? "")) })) };
  }
  const d = derivedPanel(slide, p);
  if (!d) return null;
  if (title !== undefined) d.title = title;
  if (d.live && headers?.length === d.headers.length) d.headers = headers;
  return d;
}

export function legendFor(slide: ChartSlide, p: WorldChartPalette): { name: string; color: number }[] {
  if ((slide.type === "bar" || slide.type === "line-area") && slide.series.length > 1) {
    return slide.series.map((s, i) => ({ name: s.name, color: seriesColor(p, i, s.color) }));
  }
  return [];
}
