import type { RichText, Slide } from "../../src/schema/deck.js";
import { isChartSlide, type ChartSlide } from "../../src/schema/chart-slides.js";
import type { WorldChartPalette } from "../../src/engine/charts/chart-palette.js";
import type { Rect, View } from "./camera.js";
import { buildChart, type Chart } from "./charts.js";
import { headline, legendFor, numericColumn, panelFor, raceTable, type PanelData } from "./data.js";
import { el, link, plain, rectOf, rich } from "./dom.js";
import { LabelLayer } from "./labels.js";
import { css } from "./solids.js";

export interface RaceUi {
  period: HTMLElement;
  range: HTMLInputElement;
  play: HTMLButtonElement;
}

export interface SlideView {
  root: HTMLElement;
  /** Everything except the chart labels; fades and slides as one. */
  content: HTMLElement;
  labelRoot: HTMLElement;
  chart: Chart | null;
  plot: Rect | null;
  race?: RaceUi;
  bullets: HTMLElement[];
  /** Brings a live side table up to date with its bar race. */
  syncPanel?: () => void;
  sheet?: { toggle: HTMLButtonElement; panel: HTMLElement; set(open: boolean): void };
}

export function slideTitle(slide: Slide): string {
  if ("title" in slide && slide.title) return slide.title;
  if (slide.type === "quote") return plain(slide.quote);
  if (slide.type === "kpi") return `${slide.value}${slide.unit ?? ""}`;
  if (slide.type === "bullets") return plain(slide.bullets[0]);
  return slide.id ?? slide.type;
}

export function metrics(view: View) {
  const short = view.height < 500;
  const narrow = view.width < 700 || view.height > view.width * 1.1;
  const pad = short ? 20 : narrow ? 20 : Math.round(Math.min(64, Math.max(28, view.width * 0.04)));
  const top = short ? 16 : narrow ? 24 : Math.round(Math.min(52, view.height * 0.055));
  const hud = short ? 56 : 68;
  return { short, narrow, pad, top, hud, compact: short || narrow };
}

function header(parent: HTMLElement, o: { big?: string; unit?: string; title?: string; sub?: RichText; caption?: RichText; hero?: boolean }) {
  const h = el("header", `cl-head${o.hero ? " cl-hero" : ""}`, undefined, parent);
  if (o.big) {
    const big = el("div", "cl-big", o.big, h);
    if (o.unit) el("span", "cl-unit", o.unit, big);
    if (o.title) el("h1", "cl-subtitle", o.title, h);
    const cap = [o.sub, o.caption].filter((c): c is RichText => c !== undefined && c !== "");
    for (const c of cap) rich(c, el("p", "cl-caption", undefined, h));
  } else {
    if (o.title) el("h1", "cl-title", o.title, h);
    if (o.sub) rich(o.sub, el("p", "cl-subtitle", undefined, h));
    if (o.caption) rich(o.caption, el("p", "cl-caption", undefined, h));
  }
  return h;
}

const isNum = (s: string) => /^[+\-−]?[$€£¥]?\d[\d,.]*\s?(%|[kKmMbB]|pts|x)?$/.test(s.trim());

function tableCard(parent: HTMLElement, data: PanelData, cls: string): HTMLElement {
  const card = el("aside", `cl-card ${cls}`, undefined, parent);
  card.dataset.panel = "";
  if (data.title) el("h2", "cl-card-title", data.title, card);
  const table = el("table", "cl-table", undefined, card);
  const numeric = data.headers.map((_, c) => c > 0 && data.rows.every((r) => !r.cells[c] || isNum(r.cells[c]!)));
  const tr = el("tr", "", undefined, el("thead", "", undefined, table));
  data.headers.forEach((h, c) => el("th", numeric[c] ? "num" : "", h, tr));
  const body = el("tbody", "", undefined, table);
  for (const r of data.rows) {
    const row = el("tr", "", undefined, body);
    r.cells.forEach((cell, c) => {
      const td = el("td", numeric[c] ? "num" : "", undefined, row);
      if (c === 0 && r.color !== undefined) el("i", "cl-swatch", undefined, td).style.background = css(r.color);
      td.appendChild(document.createTextNode(cell));
    });
  }
  if (data.total) {
    const row = el("tr", "", undefined, el("tfoot", "", undefined, table));
    data.total.forEach((cell, c) => el("td", numeric[c] ? "num" : "", cell, row));
  }
  return card;
}

function place(node: HTMLElement, x: number, y: number, w?: number) {
  node.style.left = `${Math.round(x)}px`;
  node.style.top = `${Math.round(y)}px`;
  if (w !== undefined) node.style.width = `${Math.round(w)}px`;
}

/** Shrinks type inside `node` until `fits` holds. */
function shrinkToFit(node: HTMLElement, fits: () => boolean, min = 0.55): boolean {
  let k = 1;
  node.style.setProperty("--k", "1");
  while (!fits() && k > min) {
    k = Math.max(min, k - 0.06);
    node.style.setProperty("--k", k.toFixed(2));
  }
  return fits();
}

const tooWide = (card: HTMLElement) => {
  const t = card.querySelector("table");
  return !!t && t.getBoundingClientRect().width > card.clientWidth - parseFloat(getComputedStyle(card).paddingLeft) * 2 + 1;
};

function textSlide(slide: Exclude<Slide, ChartSlide>, v: SlideView, view: View) {
  const m = metrics(view);
  const box = el("div", `cl-text cl-text-${slide.type}`, undefined, v.content);
  box.dataset.panel = "";
  const availW = view.width - m.pad * 2;
  const availH = view.height - m.top - m.hud;
  place(box, m.pad, m.top, Math.min(availW, slide.type === "image" || slide.type === "two-column" ? 1200 : 980));

  switch (slide.type) {
    case "title":
      header(box, { title: slide.title, sub: slide.subtitle, caption: slide.caption ?? slide.badge, hero: true });
      break;
    case "section":
      header(box, { title: slide.title, sub: slide.subtitle, caption: slide.caption, hero: true });
      break;
    case "closing":
      header(box, { title: slide.title, sub: slide.subtitle, caption: slide.caption, hero: true });
      if (slide.buttons?.length) {
        const row = el("div", "cl-buttons", undefined, box);
        slide.buttons.forEach((b, i) => link(b.text, b.href, row, i === 0 ? "cl-btn cl-btn-primary" : "cl-btn"));
      }
      break;
    case "kpi": {
      const h = header(box, { big: String(slide.value), unit: slide.unit, title: slide.title, hero: true });
      if (slide.delta) el("p", /^\s*[-−▼↓]/.test(slide.delta) ? "cl-delta cl-down" : "cl-delta", slide.delta, h);
      if (slide.footnote) rich(slide.footnote, el("p", "cl-caption", undefined, h));
      break;
    }
    case "bullets": {
      header(box, { title: slide.title, sub: slide.subtitle, caption: slide.caption });
      const ul = el("ul", "cl-bullets", undefined, box);
      v.bullets = slide.bullets.map((b) => rich(b, el("li", "", undefined, ul)));
      break;
    }
    case "two-column": {
      header(box, { title: slide.title, sub: slide.subtitle, caption: slide.caption });
      const cols = el("div", "cl-cols", undefined, box);
      for (const c of [slide.left, slide.right]) rich(c, el("div", "cl-card cl-col", undefined, cols));
      break;
    }
    case "quote": {
      const h = el("header", "cl-head cl-hero", undefined, box);
      rich(slide.quote, el("blockquote", "cl-quote", undefined, h));
      if (slide.attribution) el("p", "cl-subtitle", slide.attribution, h);
      break;
    }
    case "image": {
      header(box, { title: slide.title });
      const fig = el("figure", "cl-figure", undefined, box);
      const img = el("img", "", undefined, fig);
      img.alt = slide.alt ?? "";
      img.src = slide.src;
      if (slide.caption) el("figcaption", "cl-caption", slide.caption, fig);
      const used = box.getBoundingClientRect().height - img.getBoundingClientRect().height;
      img.style.maxHeight = `${Math.max(60, availH - used - 8)}px`;
      break;
    }
  }
  shrinkToFit(box, () => box.getBoundingClientRect().height <= availH && box.scrollWidth <= box.clientWidth + 1, 0.4);
  if (box.getBoundingClientRect().height > availH) {
    box.style.height = `${availH}px`;
    box.classList.add("cl-scroll");
  }
}

function chartSlide(slide: ChartSlide, v: SlideView, view: View, palette: WorldChartPalette) {
  const m = metrics(view);
  const area: Rect = { left: m.pad, right: view.width - m.pad, top: m.top, bottom: view.height - m.hud };
  const areaW = area.right - area.left;
  const areaH = area.bottom - area.top;
  const gap = m.compact ? 14 : 28;

  let data = panelFor(slide, palette);
  let tableOnly = false;
  if (slide.type === "table") {
    const c = numericColumn(slide);
    tableOnly = c < 0 || slide.rows.length > 8 || (m.narrow && areaH < 560) || (m.short && slide.headers.length > 4);
    data = {
      title: "",
      headers: slide.headers,
      rows: slide.rows.map((r) => ({ cells: slide.headers.map((_, i) => String(r[i] ?? "")) })),
    };
  }

  let sideW = data ? Math.round(Math.min(slide.type === "table" ? 560 : 400, Math.max(240, areaW * (slide.type === "table" ? 0.42 : 0.28)))) : 0;
  const beside = !!data && !m.narrow && !tableOnly;
  const isRace = slide.type === "bar-race";
  const raceW = isRace ? (m.narrow ? areaW : Math.min(320, areaW * 0.32)) : 0;

  const raceBeside = isRace && beside;
  if (raceBeside) sideW = Math.max(sideW, Math.round(raceW));
  const headW = isRace && !m.narrow ? areaW - Math.max(raceW, sideW) - gap : beside && m.short ? areaW - sideW - gap : Math.min(areaW, 900);
  const head = header(v.content, { big: headline(slide), title: slide.title, sub: slide.subtitle, caption: slide.caption });
  head.classList.add("cl-abs");
  const legend = legendFor(slide, palette);
  if (legend.length) {
    const lg = el("div", "cl-legend", undefined, head);
    for (const item of legend) {
      const it = el("span", "", undefined, lg);
      el("i", "cl-swatch", undefined, it).style.background = css(item.color);
      it.appendChild(document.createTextNode(item.name));
    }
  }
  place(head, area.left, area.top, headW);
  const headMax = areaH * (m.short ? 0.3 : 0.34);
  shrinkToFit(head, () => head.getBoundingClientRect().height <= headMax && head.scrollWidth <= head.clientWidth + 1, 0.5);
  let top = rectOf(head).bottom + (m.compact ? 12 : 20);

  let raceBottom = area.top;
  if (slide.type === "bar-race") {
    const ui = el("div", "cl-race cl-abs", undefined, v.content);
    ui.dataset.panel = "";
    const row = el("div", "cl-race-row", undefined, ui);
    const period = el("div", "cl-race-period", "", row);
    const play = el("button", "cl-race-play", undefined, row);
    play.type = "button";
    const range = el("input", "cl-range", undefined, ui);
    range.type = "range";
    range.min = "0";
    range.max = String(slide.frames.length - 1);
    range.step = "any";
    range.setAttribute("aria-label", "Time");
    const ends = el("div", "cl-race-ends", undefined, ui);
    el("span", "", slide.frames[0]!.time, ends);
    el("span", "", slide.frames[slide.frames.length - 1]!.time, ends);
    period.textContent = slide.frames.reduce((a, f) => (f.time.length > a.length ? f.time : a), "");
    if (m.narrow) {
      place(ui, area.left, top, raceW);
      top = rectOf(ui).bottom + 12;
    } else {
      const w = raceBeside ? sideW : raceW;
      place(ui, area.right - w, area.top, w);
      raceBottom = rectOf(ui).bottom + (m.compact ? 10 : 24);
      top = raceBeside ? rectOf(head).bottom + (m.compact ? 12 : 20) : Math.max(top, rectOf(ui).bottom + 12);
    }
    v.race = { period, range, play };
  }

  const plot: Rect = { left: area.left, right: area.right, top, bottom: area.bottom };

  if (data && tableOnly) {
    const card = tableCard(v.content, data, "cl-abs cl-table-main");
    place(card, area.left, top, areaW);
    fitCard(card, area.bottom - top);
    return;
  }

  if (data) {
    const card = tableCard(v.content, data, `cl-abs cl-side${slide.type === "table" ? " cl-table-side" : ""}${data.live ? " cl-live" : ""}`);
    if (data.live && slide.type === "bar-race") {
      const text = raceTable(slide);
      const cells = [...card.querySelectorAll("tbody tr, tfoot tr")].map((r) => [...r.children].slice(1));
      v.syncPanel = () => {
        const race = v.chart?.race;
        if (!race) return;
        const t = text(race.rows());
        const rows = t.total ? [...t.rows, t.total.slice(1)] : t.rows;
        rows.forEach((r, i) => r.forEach((s, c) => {
          const td = cells[i]?.[c];
          if (td && td.textContent !== s) td.textContent = s;
        }));
      };
    }
    if (beside) {
      const y = raceBeside ? Math.max(raceBottom, m.short ? 0 : top) : m.short ? area.top : top;
      place(card, area.right - sideW, y, sideW);
      // Wide tables or wide system fonts get more room before the type shrinks.
      const widest = Math.min(areaW * 0.45, Math.max(sideW, 480));
      if (tooWide(card) && widest > sideW) {
        const t = card.querySelector("table")!;
        sideW = Math.min(widest, Math.ceil(sideW + t.getBoundingClientRect().width - (card.clientWidth - parseFloat(getComputedStyle(card).paddingLeft) * 2)) + 2);
        place(card, area.right - sideW, y, sideW);
        if (raceBeside) place(v.content.querySelector<HTMLElement>(".cl-race")!, area.right - sideW, area.top, sideW);
        if ((m.short && !isRace) || raceBeside) {
          head.style.width = `${Math.round(areaW - sideW - gap)}px`;
          shrinkToFit(head, () => head.getBoundingClientRect().height <= headMax && head.scrollWidth <= head.clientWidth + 1, 0.5);
          plot.top = rectOf(head).bottom + (m.compact ? 12 : 20);
        }
      }
      fitCard(card, area.bottom - y);
      plot.right = area.right - sideW - gap * 1.5;
    } else {
      place(card, area.left, top, areaW);
      const room = (area.bottom - top) * (slide.type === "table" ? 0.45 : isRace ? 0.5 : 0.36);
      const h = card.getBoundingClientRect().height;
      if (h <= room && !tooWide(card)) {
        place(card, area.left, area.bottom - h, areaW);
        plot.bottom = area.bottom - h - 14;
      } else {
        makeSheet(v, card, data.title || "Details", area);
        plot.bottom = area.bottom - 48;
      }
    }
  }

  v.plot = plot;
  const labels = new LabelLayer(v.labelRoot, plot);
  v.chart = buildChart(slide, { view, plot, labels, palette, compact: m.compact });
}

function fitCard(card: HTMLElement, maxH: number) {
  const ok = shrinkToFit(card, () => card.getBoundingClientRect().height <= maxH && !tooWide(card), 0.8);
  if (!ok) {
    card.style.maxHeight = `${Math.floor(maxH)}px`;
    card.classList.add("cl-scroll");
  }
}

function makeSheet(v: SlideView, card: HTMLElement, title: string, area: Rect) {
  card.classList.add("cl-sheet");
  card.hidden = true;
  card.style.top = "";
  card.style.bottom = `${Math.round(window.innerHeight - area.bottom)}px`;
  card.style.maxHeight = `${Math.round((area.bottom - area.top) * 0.7)}px`;
  const close = el("button", "cl-sheet-close", "Close");
  close.type = "button";
  card.prepend(close);
  const body = el("div", "cl-sheet-body");
  body.appendChild(card.querySelector("table")!);
  card.appendChild(body);
  const toggle = el("button", "cl-sheet-toggle cl-abs", `${title} ▴`, v.content);
  toggle.type = "button";
  toggle.setAttribute("aria-expanded", "false");
  place(toggle, area.left, area.bottom - 36);
  const set = (open: boolean) => {
    card.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.style.visibility = open ? "hidden" : "";
  };
  toggle.addEventListener("click", () => set(true));
  close.addEventListener("click", () => set(false));
  v.sheet = { toggle, panel: card, set };
}

export function buildSlide(slide: Slide, host: HTMLElement, view: View, palette: WorldChartPalette): SlideView {
  const root = el("section", "cl-slide", undefined, host);
  root.dataset.type = slide.type;
  const labelRoot = el("div", "cl-labels", undefined, root);
  const content = el("div", "cl-content", undefined, root);
  const v: SlideView = { root, content, labelRoot, chart: null, plot: null, bullets: [] };
  if (isChartSlide(slide)) chartSlide(slide, v, view, palette);
  else textSlide(slide as Exclude<Slide, ChartSlide>, v, view);
  return v;
}
