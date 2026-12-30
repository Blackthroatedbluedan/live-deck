import type { BarLineStackedSlide, PieDonutSlide, WaterfallSlide } from "./types.js";

const PALETTE = [
  "#3b82f6",
  "#22d3ee",
  "#a78bfa",
  "#34d399",
  "#fbbf24",
  "#f87171",
  "#fb923c",
  "#94a3b8",
];

function colorAt(i: number, explicit?: string): string {
  return explicit ?? PALETTE[i % PALETTE.length];
}

function fmtVal(v: number, prefix = "", suffix = ""): string {
  const n = Number.isInteger(v) ? String(v) : v.toFixed(1);
  return `${prefix}${n}${suffix}`;
}

function ns(tag: string, attrs: Record<string, string | number>, parent: SVGSVGElement | SVGGElement): SVGElement {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, val] of Object.entries(attrs)) {
    el.setAttribute(k, String(val));
  }
  parent.appendChild(el);
  return el;
}

function chartMargins(horizontal: boolean, catCount: number, narrow: boolean) {
  const bottom = narrow ? Math.min(72, 28 + catCount * 4) : horizontal ? 48 : Math.min(88, 40 + catCount * 6);
  return { top: 24, right: 16, bottom, left: horizontal ? 96 : 52 };
}

export function renderBarLineStacked(
  slide: BarLineStackedSlide,
  narrow: boolean,
): { svg: SVGSVGElement; legend: HTMLElement | null; fragmentCount: number } {
  const horizontal = slide.horizontal ?? false;
  const categories = slide.categories;
  const series = slide.series;
  const prefix = slide.valuePrefix ?? "";
  const suffix = slide.valueSuffix ?? "";
  const fragmentSeries = slide.fragment !== false && series.length > 1;
  const fragmentCount = fragmentSeries ? series.length : 0;

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", slide.title ?? "Chart");
  const w = 800;
  const h = narrow ? 320 : 400;
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);

  const m = chartMargins(horizontal, categories.length, narrow);
  const plotW = w - m.left - m.right;
  const plotH = h - m.top - m.bottom;

  const allVals =
    slide.type === "stacked"
      ? categories.map((_, ci) => series.reduce((s, ser) => s + (ser.values[ci] ?? 0), 0))
      : series.flatMap((s) => s.values);
  const maxV = Math.max(...allVals, 1) * 1.08;

  const gPlot = ns("g", { transform: `translate(${m.left},${m.top})` }, svg) as SVGGElement;

  const gridLines = 4;
  for (let i = 0; i <= gridLines; i++) {
    const t = i / gridLines;
    if (horizontal) {
      const x = t * plotW;
      ns("line", { class: "grid-line", x1: x, y1: 0, x2: x, y2: plotH }, gPlot);
    } else {
      const y = plotH - t * plotH;
      ns("line", { class: "grid-line", x1: 0, y1: y, x2: plotW, y2: y }, gPlot);
    }
  }

  const barGap = 0.15;
  const groupW = plotW / categories.length;

  series.forEach((ser, si) => {
    const gSer = ns("g", { class: `series-group${fragmentSeries ? " fragment" : ""}`, "data-fragment": String(si) }, gPlot) as SVGGElement;
    if (fragmentSeries && si > 0) gSer.classList.add("fragment");
    if (!fragmentSeries || si === 0) gSer.classList.add("visible");

    const color = colorAt(si, ser.color);

    if (slide.type === "line") {
      const pts: string[] = [];
      categories.forEach((_, ci) => {
        const v = ser.values[ci] ?? 0;
        const x = (ci + 0.5) * groupW;
        const y = plotH - (v / maxV) * plotH;
        pts.push(`${x},${y}`);
      });
      ns("polyline", {
        class: "line-path",
        fill: "none",
        stroke: color,
        "stroke-width": 3,
        points: pts.join(" "),
      }, gSer);
      categories.forEach((_, ci) => {
        const v = ser.values[ci] ?? 0;
        const x = (ci + 0.5) * groupW;
        const y = plotH - (v / maxV) * plotH;
        const dot = ns("circle", {
          cx: x,
          cy: y,
          r: 5,
          fill: color,
          class: "chart-hit",
          "data-label": `${ser.name}: ${fmtVal(v, prefix, suffix)}`,
        }, gSer);
        dot.style.cursor = "pointer";
      });
    } else if (slide.type === "stacked") {
      categories.forEach((_, ci) => {
        const v = ser.values[ci] ?? 0;
        let below = 0;
        for (let k = 0; k < si; k++) below += series[k].values[ci] ?? 0;
        const bh = (v / maxV) * plotH;
        const x = ci * groupW + groupW * barGap * 0.5;
        const bw = groupW * (1 - barGap);
        const y = plotH - ((below + v) / maxV) * plotH;
        const rect = ns("rect", {
          class: `bar-rect${fragmentSeries ? " fragment" : ""}`,
          x,
          y,
          width: bw,
          height: Math.max(bh, 0.5),
          fill: color,
          rx: 2,
          "data-label": `${ser.name}: ${fmtVal(v, prefix, suffix)}`,
        }, gSer) as SVGRectElement;
        rect.style.cursor = "pointer";
        if (bh > 14 && series.length <= 4) {
          ns("text", {
            class: "bar-label",
            x: x + bw / 2,
            y: y + bh / 2 + 4,
            "text-anchor": "middle",
          }, gSer).textContent = fmtVal(v, prefix, suffix);
        }
      });
    } else {
      const seriesCount = series.length;
      const innerW = groupW * (1 - barGap);
      const barW = innerW / seriesCount;
      categories.forEach((_, ci) => {
        const v = ser.values[ci] ?? 0;
        const x = ci * groupW + groupW * barGap * 0.5 + si * barW;
        const bh = (v / maxV) * plotH;
        const y = plotH - bh;
        const rect = ns("rect", {
          class: `bar-rect${fragmentSeries ? " fragment" : ""}`,
          x,
          y,
          width: barW * 0.92,
          height: Math.max(bh, 0.5),
          fill: color,
          rx: 2,
          "data-label": `${ser.name}: ${fmtVal(v, prefix, suffix)}`,
        }, gSer) as SVGRectElement;
        rect.style.cursor = "pointer";
        if (bh > 16 && seriesCount <= 3) {
          ns("text", {
            class: "bar-label",
            x: x + (barW * 0.92) / 2,
            y: y + bh / 2 + 4,
            "text-anchor": "middle",
          }, gSer).textContent = fmtVal(v, prefix, suffix);
        }
      });
    }
  });

  categories.forEach((cat, ci) => {
    const groupWLocal = plotW / categories.length;
    const cx = m.left + (ci + 0.5) * groupWLocal;
    const cy = m.top + plotH + 14;
    const label = ns("text", {
      class: "axis-label category-label",
      x: horizontal ? m.left - 8 : cx,
      y: horizontal ? m.top + (ci + 0.5) * (plotH / categories.length) : cy,
      "text-anchor": horizontal ? "end" : "middle",
    }, svg);
    if (narrow && cat.length > 8 && !horizontal) {
      label.setAttribute("transform", `rotate(-35, ${cx}, ${cy})`);
      label.setAttribute("y", String(cy + 4));
      label.setAttribute("text-anchor", "end");
    }
    label.textContent = cat;
  });

  let legend: HTMLElement | null = null;
  if (series.length > 1) {
    const legendEl = document.createElement("div");
    legendEl.className = "chart-legend";
    series.forEach((ser, si) => {
      const item = document.createElement("div");
      item.className = `legend-item${fragmentSeries ? " fragment" : ""}`;
      item.dataset.fragment = String(si);
      if (!fragmentSeries || si === 0) item.classList.add("visible");
      const sw = document.createElement("span");
      sw.className = "swatch";
      sw.style.background = colorAt(si, ser.color);
      item.appendChild(sw);
      item.appendChild(document.createTextNode(ser.name));
      legendEl.appendChild(item);
    });
    legend = legendEl;
  }

  attachChartHits(svg);
  return { svg, legend, fragmentCount };
}

export function renderPieDonut(
  slide: PieDonutSlide,
  _narrow: boolean,
): { svg: SVGSVGElement; legend: HTMLElement | null; fragmentCount: number } {
  const slices = slide.slices;
  const suffix = slide.valueSuffix ?? "";
  const fragment = slide.fragment !== false && slices.length > 3;
  const total = slices.reduce((s, sl) => s + sl.value, 0) || 1;

  const w = 400;
  const h = 400;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  const cx = w / 2;
  const cy = h / 2;
  const r = slide.type === "donut" ? 120 : 140;
  const inner = slide.type === "donut" ? 70 : 0;

  let angle = -Math.PI / 2;
  slices.forEach((sl, i) => {
    const frac = sl.value / total;
    const sweep = frac * Math.PI * 2;
    const g = ns("g", { class: fragment ? "series-group fragment" : "" }, svg) as SVGGElement;
    g.dataset.fragment = String(i);
    if (!fragment || i === 0) g.classList.add("visible");

    const x1 = cx + r * Math.cos(angle);
    const y1 = cy + r * Math.sin(angle);
    const x2 = cx + r * Math.cos(angle + sweep);
    const y2 = cy + r * Math.sin(angle + sweep);
    const large = sweep > Math.PI ? 1 : 0;
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    const fill = colorAt(i, sl.color);
    if (inner > 0) {
      const ix1 = cx + inner * Math.cos(angle);
      const iy1 = cy + inner * Math.sin(angle);
      const ix2 = cx + inner * Math.cos(angle + sweep);
      const iy2 = cy + inner * Math.sin(angle + sweep);
      path.setAttribute(
        "d",
        `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} L ${ix2} ${iy2} A ${inner} ${inner} 0 ${large} 0 ${ix1} ${iy1} Z`,
      );
    } else {
      path.setAttribute(
        "d",
        `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`,
      );
    }
    path.setAttribute("fill", fill);
    path.setAttribute("class", "chart-hit");
    path.dataset.label = `${sl.label}: ${fmtVal(sl.value, "", suffix)} (${Math.round(frac * 100)}%)`;
    path.style.cursor = "pointer";
    g.appendChild(path);

    const mid = angle + sweep / 2;
    const lr = r * 0.65;
    const lx = cx + lr * Math.cos(mid);
    const ly = cy + lr * Math.sin(mid);
    if (frac > 0.06) {
      const t = ns("text", {
        class: "slice-label",
        x: lx,
        y: ly,
        "text-anchor": "middle",
        "dominant-baseline": "middle",
      }, g);
      t.textContent = sl.label;
    }
    angle += sweep;
  });

  const legend = document.createElement("div");
  legend.className = "chart-legend";
  slices.forEach((sl, i) => {
    const item = document.createElement("div");
    item.className = `legend-item${fragment ? " fragment" : ""}`;
    item.dataset.fragment = String(i);
    if (!fragment || i === 0) item.classList.add("visible");
    const sw = document.createElement("span");
    sw.className = "swatch";
    sw.style.background = colorAt(i, sl.color);
    item.appendChild(sw);
    item.appendChild(document.createTextNode(`${sl.label} (${fmtVal(sl.value, "", suffix)})`));
    legend.appendChild(item);
  });

  attachChartHits(svg);
  return { svg, legend, fragmentCount: fragment ? slices.length : 0 };
}

export function renderWaterfall(
  slide: WaterfallSlide,
  narrow: boolean,
): { svg: SVGSVGElement; legend: null; fragmentCount: number } {
  const items = slide.items;
  const prefix = slide.valuePrefix ?? "";
  const fragment = slide.fragment !== false && items.length > 4;
  let running = 0;
  const parsed = items.map((it) => {
    const kind = it.kind ?? "delta";
    let start = running;
    if (kind === "total" || kind === "subtotal") {
      start = 0;
      running = it.value;
    } else {
      running += it.value;
    }
    const end = kind === "delta" ? start + it.value : it.value;
    return { ...it, kind, start, end };
  });
  const maxV = Math.max(...parsed.map((p) => Math.max(p.start, p.end)), 1) * 1.1;
  const minV = Math.min(...parsed.map((p) => Math.min(p.start, p.end)), 0);
  const range = maxV - minV || 1;

  const w = 800;
  const h = narrow ? 300 : 380;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  const m = { top: 20, right: 16, bottom: narrow ? 64 : 56, left: 48 };
  const plotW = w - m.left - m.right;
  const plotH = h - m.top - m.bottom;
  const gPlot = ns("g", { transform: `translate(${m.left},${m.top})` }, svg) as SVGGElement;
  const stepW = plotW / items.length;

  parsed.forEach((it, i) => {
    const g = ns("g", { class: fragment ? "series-group fragment" : "" }, gPlot) as SVGGElement;
    g.dataset.fragment = String(i);
    if (!fragment || i === 0) g.classList.add("visible");

    const topV = Math.max(it.start, it.end);
    const botV = Math.min(it.start, it.end);
    const yTop = plotH - ((topV - minV) / range) * plotH;
    const yBot = plotH - ((botV - minV) / range) * plotH;
    const x = i * stepW + stepW * 0.15;
    const bw = stepW * 0.7;
    const up = it.end >= it.start;
    const fill =
      it.kind === "total" || it.kind === "subtotal"
        ? "#64748b"
        : up
          ? "#34d399"
          : "#f87171";
    ns("rect", {
      class: "bar-rect chart-hit",
      x,
      y: yTop,
      width: bw,
      height: Math.max(yBot - yTop, 1),
      fill,
      rx: 2,
      "data-label": `${it.label}: ${fmtVal(it.value, prefix, "")}`,
    }, g);
    const t = ns("text", {
      class: "axis-label category-label",
      x: x + bw / 2,
      y: plotH + 14,
      "text-anchor": "middle",
    }, svg);
    if (narrow && it.label.length > 10) {
      t.setAttribute("transform", `rotate(-30, ${m.left + x + bw / 2}, ${m.top + plotH + 14})`);
      t.setAttribute("text-anchor", "end");
    }
    t.textContent = it.label;
    if (yBot - yTop > 14) {
      ns("text", {
        class: "bar-label",
        x: x + bw / 2,
        y: yTop + (yBot - yTop) / 2 + 4,
        "text-anchor": "middle",
      }, g).textContent = fmtVal(it.value, prefix, "");
    }
  });

  attachChartHits(svg);
  return { svg, legend: null, fragmentCount: fragment ? items.length : 0 };
}

let tooltipEl: HTMLDivElement | null = null;

function ensureTooltip(): HTMLDivElement {
  if (!tooltipEl) {
    tooltipEl = document.createElement("div");
    tooltipEl.className = "chart-tooltip";
    document.body.appendChild(tooltipEl);
  }
  return tooltipEl;
}

function attachChartHits(svg: SVGSVGElement): void {
  svg.querySelectorAll(".chart-hit").forEach((node) => {
    const el = node as SVGElement;
    const show = (ev: Event) => {
      const label = el.dataset.label;
      if (!label) return;
      const tip = ensureTooltip();
      tip.textContent = label;
      tip.classList.add("on");
      const e = ev as PointerEvent;
      tip.style.left = `${e.clientX + 12}px`;
      tip.style.top = `${e.clientY + 12}px`;
    };
    const hide = () => ensureTooltip().classList.remove("on");
    el.addEventListener("pointerenter", show);
    el.addEventListener("pointermove", show);
    el.addEventListener("pointerleave", hide);
    el.addEventListener("click", show);
  });
}