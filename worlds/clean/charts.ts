import * as THREE from "three";
import type { ChartSlide } from "../../src/schema/chart-slides.js";
import type { WorldChartPalette } from "../../src/engine/charts/chart-palette.js";
import { applyPose, easeOut, fitPose, REST_DISTANCE, screenBounds, toScreen, type Angles, type Rect, type StudioPose, type View } from "./camera.js";
import { numericColumn, raceColumns, seriesColor, verticalRace, waterfallSteps, type Of, type RaceRow } from "./data.js";
import { el, formatter, overlaps } from "./dom.js";
import { LabelLayer, spread, type Label } from "./labels.js";
import { areaMesh, column, columnGeometry, css, disposeTree, ribbonGeometry, rowGeometry, sectorGeometry, solid, stretchColumn, stretchRow, withShade } from "./solids.js";

const FRONT: Angles = { elev: 15, yaw: 12, level: true };
const FLAT: Angles = { elev: 5, yaw: 0, level: true };

export interface RaceBar {
  label: string;
  top: number;
  bottom?: number;
  left: number;
  right: number;
  name: { left: number; right: number; top?: number; text: string };
  value: { left: number; right: number; bottom?: number; text: string };
}

export interface RaceControl {
  frames: string[];
  /** Position in frames, 0..frames.length-1. */
  at: number;
  seek(at: number): void;
  bars(): RaceBar[];
  /** Current values in table order. */
  rows(): RaceRow[];
}

export interface Chart {
  root: THREE.Group;
  pose: StudioPose;
  /** 0 = flat on the floor, 1 = fully grown. */
  setGrow(t: number): void;
  race?: RaceControl;
  /** False when the layout had to drop or squeeze labels. */
  roomy: boolean;
}

export interface ChartCtx {
  view: View;
  plot: Rect;
  labels: LabelLayer;
  palette: WorldChartPalette;
  compact: boolean;
}

const width = (r: Rect) => r.right - r.left;
const height = (r: Rect) => r.bottom - r.top;
const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);

function boxCorners(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) out.push(V(x, y, z));
  return out;
}

/** Collects geometry authored in design pixels and maps it to the screen once framed. */
class Stage {
  readonly root = new THREE.Group();
  readonly cam = new THREE.PerspectiveCamera();
  readonly bounds: THREE.Vector3[] = [];
  private growers: { order: number; apply: (g: number) => void }[] = [];
  pose!: StudioPose;
  /** World units per design unit, fixed when the chart is framed. */
  private s = 1;

  constructor(readonly ctx: ChartCtx) {}

  add<T extends THREE.Object3D>(o: T, x = 0, y = 0, z = 0): T {
    o.position.set(x, y, z);
    this.root.add(o);
    return o;
  }

  grow(order: number, apply: (g: number) => void) {
    this.growers.push({ order, apply });
  }

  /** Grows an object from its own origin along one axis. */
  growAxis(o: THREE.Object3D, axis: "x" | "y" | "all", order: number) {
    this.grow(order, (g) => {
      o.visible = g > 0.002;
      const k = Math.max(g, 0.002);
      if (axis === "all") o.scale.setScalar(k);
      else o.scale[axis] = k;
    });
  }

  frame(rect: Rect, angles: Angles, alignY = 0.5) {
    const p = fitPose(this.bounds, rect, this.ctx.view, angles, alignY);
    this.s = REST_DISTANCE / p.position.distanceTo(p.target);
    this.root.scale.setScalar(this.s);
    this.pose = { ...p, position: p.position.multiplyScalar(this.s), target: p.target.multiplyScalar(this.s) };
    applyPose(this.cam, this.pose, this.ctx.view);
  }

  px(x: number, y: number, z = 0) {
    return toScreen(V(x, y, z).multiplyScalar(this.s), this.cam, this.ctx.view);
  }

  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Rect {
    return screenBounds(boxCorners(x0, y0, z0, x1, y1, z1).map((p) => p.multiplyScalar(this.s)), this.cam, this.ctx.view);
  }

  setGrow = (t: number) => {
    const stagger = this.growers.length > 1 ? 0.35 : 0;
    for (const g of this.growers) g.apply(t >= 1 ? 1 : easeOut((t - g.order * stagger) / (1 - stagger)));
  };

  done(roomy = true, race?: RaceControl): Chart {
    return { root: this.root, pose: this.pose, setGrow: this.setGrow, roomy, race };
  }
}

function sizes(ctx: ChartCtx) {
  const h = ctx.view.height;
  const w = ctx.view.width;
  if (h < 500) return { value: 17, cat: 13, detail: 12 };
  if (w < 600) return { value: 19, cat: 14, detail: 12 };
  const k = Math.min(1.25, Math.max(0.8, Math.min(w / 1440, h / 900)));
  return { value: Math.round(26 * k), cat: Math.round(17 * k), detail: Math.round(14 * k) };
}

// ---------------------------------------------------------------- columns

interface Seg {
  lo: number;
  hi: number;
  color: number;
  /** Grow downward from `hi`. */
  down?: boolean;
}
interface Stack {
  segs: Seg[];
  value?: string;
  negative?: boolean;
}
interface Cat {
  label: string;
  detail?: string;
  stacks: Stack[];
}
interface ColumnSpec {
  cats: Cat[];
  connectors?: { index: number; at: number; color: number }[];
  xLabel?: string;
  yLabel?: string;
  /** Share of the available height the tallest column may use. */
  fill?: number;
}

function extent(spec: ColumnSpec) {
  let lo = 0;
  let hi = 0;
  for (const c of spec.cats) for (const s of c.stacks) for (const g of s.segs) {
    lo = Math.min(lo, g.lo);
    hi = Math.max(hi, g.hi);
  }
  if (hi - lo <= 0) hi = lo + 1;
  return { lo, hi };
}

/** Keeps charts on tall screens from stretching into needles. */
function capHeight(r: Rect, max: number): Rect {
  if (height(r) <= max) return r;
  const top = r.top + (height(r) - max) * 0.4;
  return { ...r, top, bottom: top + max };
}

function columns(spec: ColumnSpec, ctx: ChartCtx): Chart {
  const n = spec.cats.length;
  const slot = width(ctx.plot) / n;
  if (slot < 54) return rows(spec, ctx);
  const chart = upright(spec, ctx);
  if (chart.roomy) return chart;
  disposeTree(chart.root);
  ctx.labels.clear();
  return rows(spec, ctx);
}

/** Proportions of the columns in one group. The gap between neighbours outruns the side face that perspective shows. */
function columnShape(groupW: number, per: number, W: number, H: number, view: View) {
  if (per === 1) return { barW: groupW, barGap: 0, depth: Math.min(groupW * 1.2, 140) };
  const rough = groupW / per;
  const depth = Math.min(rough * 1.1, 110);
  // How far a back edge shifts sideways on screen, for the column farthest from the camera axis.
  const dist = Math.max(H, (W * view.height) / view.width) * 1.87;
  const lean = (W / 2 + dist * Math.sin((FRONT.yaw * Math.PI) / 180)) / dist;
  const barGap = Math.min(rough * 0.42, depth * lean + Math.max(4, rough * 0.08));
  const barW = (groupW - barGap * (per - 1)) / per;
  return { barW, barGap, depth: Math.min(depth, barW * 1.3) };
}

function upright(spec: ColumnSpec, ctx: ChartCtx): Chart {
  const { plot, labels } = ctx;
  const st = new Stage(ctx);
  const n = spec.cats.length;
  const per = Math.max(...spec.cats.map((c) => c.stacks.length));
  const base = sizes(ctx);
  const slot = width(plot) / n;
  const subSlot = (slot * (per > 1 ? 0.86 : 1)) / per;
  let roomy = true;

  // Category labels: shrink a little before giving up on upright columns.
  let catSize = base.cat;
  let cats: Label[] = [];
  const makeCats = () =>
    spec.cats.map((c) => {
      const l = labels.add("category", c.label, { size: catSize, maxWidth: slot - 8 });
      if (c.detail) {
        const d = el("span", "cl-sub", c.detail, l.el);
        d.style.fontSize = `${base.detail}px`;
        labels.measure(l);
      }
      return l;
    });
  cats = makeCats();
  while (cats.some((l) => labels.spills(l)) && catSize > 12) {
    catSize -= 1;
    labels.clear();
    cats = makeCats();
  }
  if (cats.some((l) => labels.spills(l) || l.h > Math.max(60, height(plot) * 0.34))) roomy = false;

  // Value labels share one size that fits their slot.
  let valSize = per > 1 ? Math.round(base.value * 0.82) : base.value;
  const texts = spec.cats.flatMap((c) => c.stacks.map((s) => s.value ?? ""));
  const longest = texts.reduce((a, b) => (b.length > a.length ? b : a), "");
  const probe = labels.add("value", longest || "0", { size: valSize });
  const limit = (per > 1 ? subSlot : slot) - 6;
  if (probe.w > limit) valSize = Math.floor((valSize * limit) / probe.w);
  if (valSize < 12) {
    roomy = false;
    valSize = 12;
  }
  probe.el.remove();
  labels.items.splice(labels.items.indexOf(probe), 1);
  const vals = spec.cats.map((c) => c.stacks.map((s) => (s.value !== undefined ? labels.add("value", s.value, { size: valSize }) : null)));

  const valH = Math.max(0, ...vals.flat().map((v) => v?.h ?? 0));
  const catH = Math.max(...cats.map((l) => l.h));
  const anyNeg = spec.cats.some((c) => c.stacks.some((s) => s.negative && s.value !== undefined));
  const xAxis = spec.xLabel ? labels.add("axis", spec.xLabel, { maxWidth: width(plot) }) : null;
  const yAxis = spec.yLabel ? labels.add("axis", spec.yLabel, { maxWidth: width(plot) * 0.6 }) : null;
  const gap = ctx.compact ? 5 : 8;
  const topPad = valH + gap + (yAxis ? yAxis.h + 4 : 0);
  const botPad = catH + gap + 2 + (anyNeg ? valH + gap : 0) + (xAxis ? xAxis.h + 6 : 0);

  const full: Rect = { left: plot.left, right: plot.right, top: plot.top + topPad, bottom: Math.max(plot.top + topPad + 30, plot.bottom - botPad) };
  const inner = capHeight(full, Math.min(width(full) * 1.15, height(full) * (spec.fill ?? 1)));
  const W = Math.min(width(inner), n * (per > 1 ? 280 : 190) + 20);
  const H = height(inner) * 0.95;
  const cell = W / n;
  const groupW = Math.min(cell * (per > 1 ? 0.82 : 0.6), per * (ctx.compact ? 80 : 112));
  const { barW, barGap, depth } = columnShape(groupW, per, W, H, ctx.view);
  const { lo, hi } = extent(spec);
  const Y = (v: number) => ((v - lo) / (hi - lo)) * H;
  const minH = 3;
  const x0 = -W / 2;

  st.bounds.push(...boxCorners(x0, 0, -depth / 2, x0 + W, H, depth / 2));
  st.frame(inner, FRONT, 1);

  const taken: Rect[] = [];
  const floorY = Math.max(st.px(x0, 0, depth / 2).y, st.px(x0 + W, 0, depth / 2).y);
  const catTop = floorY + gap + 2 + (anyNeg ? valH + gap : 0);
  const anchors: { l: Label; x: number; y: number; neg: boolean }[] = [];

  spec.cats.forEach((c, i) => {
    const cx = x0 + cell * (i + 0.5);
    const order = n > 1 ? i / (n - 1) : 0;
    c.stacks.forEach((s, j) => {
      const bx = cx - groupW / 2 + barW / 2 + j * (barW + barGap);
      const segs = [...s.segs].sort((a, b) => a.lo - b.lo);
      const sLo = Y(Math.min(...segs.map((g) => g.lo)));
      const sHi = Math.max(sLo + minH, Y(Math.max(...segs.map((g) => g.hi))));
      const down = segs.every((g) => g.down);
      const pivot = st.add(new THREE.Group(), bx, down ? sHi : sLo, 0);
      segs.forEach((g, k) => {
        const a = Y(g.lo);
        const h = Math.max(minH, Y(g.hi) - a);
        const span = sHi - sLo || 1;
        const m = column(barW, h, depth, g.color, {
          flatTop: k < segs.length - 1,
          shade: [(a - sLo) / span, (a - sLo + h) / span],
        });
        m.position.y = a - pivot.position.y;
        pivot.add(m);
      });
      st.growAxis(pivot, "y", order);
      const b = st.box(bx - barW / 2, sLo, -depth / 2, bx + barW / 2, sHi, depth / 2);
      const l = vals[i]![j];
      if (l) {
        const x = st.px(bx, s.negative ? sLo : sHi, 0).x;
        anchors.push({ l, x, y: s.negative ? b.bottom + gap : b.top - gap, neg: !!s.negative });
      }
    });
    const l = cats[i]!;
    labels.place(l, st.px(cx, 0, depth / 2).x, catTop, 0.5, 0);
  });

  if (lo < 0) {
    const zero = st.add(solid(columnGeometry(W, 1.5, 1.5, { flatTop: true, bevel: 0.2 }), 0x8c9bb5, 0.6), 0, Y(0), depth / 2 + 1);
    st.grow(0, (g) => (zero.visible = g > 0));
  }
  for (const k of spec.connectors ?? []) {
    const a = x0 + cell * (k.index + 0.5) + groupW / 2;
    const len = cell - groupW;
    const m = st.add(solid(columnGeometry(len, 1.5, 1.5, { flatTop: true, bevel: 0.2 }), k.color, 0.7), a + len / 2, Math.max(0, Y(k.at) - 0.75), depth / 2);
    st.grow(1, (g) => (m.visible = g > 0.6));
  }

  // Keep category labels apart after perspective has squeezed them.
  const lefts = spread(cats.map((l) => (l.rect.left + l.rect.right) / 2), cats.map((l) => l.w), plot.left, plot.right, 4);
  cats.forEach((l, i) => {
    labels.set(l, { left: Math.round(lefts[i]!), right: Math.round(lefts[i]!) + l.w, top: l.rect.top, bottom: l.rect.bottom });
    taken.push(l.rect);
  });
  if (xAxis) {
    labels.place(xAxis, (plot.left + plot.right) / 2, catTop + catH + 6, 0.5, 0);
    taken.push(xAxis.rect);
  }
  if (yAxis) {
    labels.place(yAxis, plot.left, plot.top, 0, 0);
    taken.push(yAxis.rect);
  }
  for (const a of anchors) {
    const ay = a.neg ? 0 : 1;
    const dir = a.neg ? 1 : -1;
    const ok = labels.tryPlace(
      a.l,
      [
        [a.x, a.y, 0.5, ay],
        [Math.max(plot.left + a.l.w / 2, Math.min(plot.right - a.l.w / 2, a.x)), a.y, 0.5, ay],
        [a.x, a.y + dir * (a.l.h + 2), 0.5, ay],
      ],
      taken,
    );
    if (!ok) roomy = false;
  }
  return st.done(roomy);
}

/** Horizontal fallback for crowded categories. */
function rows(spec: ColumnSpec, ctx: ChartCtx): Chart {
  const { plot, labels } = ctx;
  const st = new Stage(ctx);
  const base = sizes(ctx);
  const n = spec.cats.length;
  const per = Math.max(...spec.cats.map((c) => c.stacks.length));
  const pitch = Math.min(height(plot) / n, per > 1 ? 40 * per + 16 : 64);
  const catSize = Math.max(11, Math.min(base.cat, Math.floor(pitch * 0.5)));
  const valSize = Math.max(11, Math.min(base.value * 0.8, Math.floor((pitch / per) * 0.8)));
  const nameW = width(plot) * (ctx.compact ? 0.36 : 0.28);
  const cats = spec.cats.map((c) => {
    const l = labels.add("category", c.label, { size: catSize, maxWidth: nameW, cls: "cl-left" });
    if (c.detail && pitch > 44) {
      const d = el("span", "cl-sub", c.detail, l.el);
      d.style.fontSize = `${Math.min(base.detail, catSize)}px`;
      labels.measure(l);
    }
    return l;
  });
  const vals = spec.cats.map((c) => c.stacks.map((s) => (s.value !== undefined ? labels.add("value", s.value, { size: Math.round(valSize) }) : null)));
  const colW = Math.max(...cats.map((l) => l.w)) + 12;
  const valW = Math.max(0, ...vals.flat().map((v) => v?.w ?? 0)) + 10;
  const totalH = pitch * n;
  const top = plot.top + (height(plot) - totalH) / 2;
  const inner: Rect = { left: plot.left + colW, right: Math.max(plot.left + colW + 40, plot.right - valW), top, bottom: top + totalH };
  const W = width(inner);
  const { lo, hi } = extent(spec);
  const X = (v: number) => ((v - lo) / (hi - lo)) * W;
  const groupH = pitch * 0.7;
  const barH = groupH / per;
  const depth = Math.min(barH, 30) * 0.6;
  st.bounds.push(...boxCorners(0, 0, -depth / 2, W, totalH, depth / 2));
  st.frame(inner, FLAT);
  const taken: Rect[] = [];
  spec.cats.forEach((c, i) => {
    const cy = totalH - pitch * (i + 0.5);
    const order = n > 1 ? i / (n - 1) : 0;
    labels.place(cats[i]!, plot.left, st.px(0, cy).y, 0, 0.5);
    taken.push(cats[i]!.rect);
    c.stacks.forEach((s, j) => {
      const by = cy + groupH / 2 - barH * (j + 0.5);
      const sLo = X(Math.min(...s.segs.map((g) => g.lo)));
      const sHi = Math.max(sLo + 3, X(Math.max(...s.segs.map((g) => g.hi))));
      const pivot = st.add(new THREE.Group(), sLo, by, 0);
      for (const g of s.segs) {
        const m = solid(rowGeometry(Math.max(3, X(g.hi) - X(g.lo)), barH * 0.92, depth), g.color);
        m.position.x = X(g.lo) - sLo;
        pivot.add(m);
      }
      st.growAxis(pivot, "x", order);
      const l = vals[i]![j];
      if (l) {
        const p = st.px(sHi, by);
        labels.tryPlace(l, [[p.x + 8, p.y, 0, 0.5]], taken, 0);
      }
    });
  });
  return st.done(true);
}

function barSpec(slide: Of<"bar">, p: WorldChartPalette): ColumnSpec {
  const f = formatter(slide.series.flatMap((s) => s.values));
  const colors = slide.series.map((s, i) => seriesColor(p, i, s.color));
  const cats = slide.categories.map((label, i): Cat => {
    const vs = slide.series.map((s) => s.values[i] ?? 0);
    if (slide.variant === "stacked" && vs.length > 1) {
      let up = 0;
      let dn = 0;
      const segs = vs.map((v, k): Seg => {
        if (v >= 0) return { lo: up, hi: (up += v), color: colors[k]! };
        const hi = dn;
        dn += v;
        return { lo: dn, hi, color: colors[k]! };
      });
      return { label, stacks: [{ segs, value: f(up + dn), negative: up === 0 && dn < 0 }] };
    }
    return {
      label,
      stacks: vs.map((v, k) => ({
        segs: [{ lo: Math.min(0, v), hi: Math.max(0, v), color: colors[k]!, down: v < 0 }],
        value: f(v),
        negative: v < 0,
      })),
    };
  });
  return { cats, xLabel: slide.xLabel, yLabel: slide.yLabel };
}

function waterfallSpec(slide: Of<"waterfall">, p: WorldChartPalette): ColumnSpec {
  const wf = p.waterfall!;
  const f = formatter(slide.steps.map((s) => s.value));
  const steps = waterfallSteps(slide);
  const color = { total: wf.subtotal, close: wf.close ?? wf.subtotal, up: wf.up, down: wf.down };
  return {
    cats: steps.map((s) => ({
      label: s.label,
      stacks: [
        {
          segs: [{ lo: Math.min(s.from, s.to), hi: Math.max(s.from, s.to), color: color[s.kind], down: s.to < s.from }],
          value: s.kind === "up" && s.value > 0 ? `+${f(s.value)}` : f(s.value),
        },
      ],
    })),
    connectors: steps.slice(0, -1).map((s, i) => ({ index: i, at: s.to, color: wf.connector ?? 0x8c9bb5 })),
  };
}

function listSpec(items: { label: string; value: number; detail?: string }[], p: WorldChartPalette, oneColor = false): ColumnSpec {
  const f = formatter(items.map((i) => i.value));
  return {
    cats: items.map((it, i) => ({
      label: it.label,
      detail: it.detail,
      stacks: [
        {
          segs: [{ lo: Math.min(0, it.value), hi: Math.max(0, it.value), color: seriesColor(p, oneColor ? 0 : i), down: it.value < 0 }],
          value: f(it.value),
          negative: it.value < 0,
        },
      ],
    })),
  };
}

function stepSpec(items: { label: string; value: string; detail?: string }[], p: WorldChartPalette, rising: boolean): ColumnSpec {
  return {
    fill: rising ? 0.7 : 0.5,
    cats: items.map((it, i) => ({
      label: it.label,
      detail: it.detail,
      stacks: [{ segs: [{ lo: 0, hi: rising ? 0.45 + (0.55 * i) / Math.max(1, items.length - 1) : 0.7, color: seriesColor(p, i) }], value: it.value || undefined }],
    })),
  };
}

// ---------------------------------------------------------------- line / area

function niceDomain(values: number[]): [number, number] {
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (!values.length) return [0, 1];
  if (hi === lo) return [lo >= 0 ? 0 : lo * 1.2, hi === 0 ? 1 : hi > 0 ? hi * 1.2 : 0];
  // Start at zero unless the series sits far above it.
  if (lo >= 0 && lo < hi * 0.5) lo = 0;
  else lo -= (hi - lo) * 0.35;
  if (hi < 0 && hi > lo * 0.5) hi = 0;
  return [lo, hi];
}

function lineChart(slide: Of<"line-area">, ctx: ChartCtx): Chart {
  const { plot, labels, palette } = ctx;
  const st = new Stage(ctx);
  const base = sizes(ctx);
  const all = slide.series.flatMap((s) => s.values);
  const f = formatter(all);
  const n = slide.labels.length;
  const [lo, hi] = niceDomain(all);
  const multi = slide.series.length > 1;
  const valSize = Math.round(base.value * (multi ? 0.7 : 0.85));

  const cats = slide.labels.map((t) => labels.add("category", t, { size: base.cat }));
  const widest = Math.max(...cats.map((c) => c.w));
  const vals = slide.series.map((s) => s.values.slice(0, n).map((v) => labels.add("value", f(v), { size: valSize })));
  const valW = Math.max(0, ...vals.flat().map((v) => v.w));
  const valH = Math.max(16, ...vals.flat().map((v) => v.h));
  const catH = Math.max(...cats.map((c) => c.h));
  const side = Math.min(width(plot) * 0.15, Math.max(widest, valW) / 2 + 4);
  const inner = capHeight({ left: plot.left + side, right: plot.right - side, top: plot.top + valH + 18, bottom: plot.bottom - catH - 16 - (multi ? valH : 0) }, (width(plot) - 2 * side) * 1.05);
  const W = width(inner);
  const H = Math.max(40, height(inner));
  const X = (i: number) => -W / 2 + (W * i) / (n - 1);
  const Y = (v: number) => ((v - lo) / (hi - lo)) * H;
  const t = ctx.compact ? 4 : 6;
  const r = ctx.compact ? 5.5 : 8;
  st.bounds.push(...boxCorners(-W / 2, 0, -r, W / 2, H, r));
  st.frame(inner, { elev: 7, yaw: 0, level: true }, 1);

  const floor = st.add(solid(columnGeometry(W, 1.5, 2, { flatTop: true, bevel: 0.2 }), 0x8c9bb5, 0.45));
  st.grow(0, (g) => (floor.visible = g > 0));

  const pts = slide.series.map((s, k) => {
    const color = seriesColor(palette, k, s.color);
    const line = s.values.slice(0, n).map((v, i) => new THREE.Vector2(X(i), Math.max(r, Y(v))));
    const g = st.add(new THREE.Group(), 0, 0, -k * 6);
    if (line.length > 1) {
      if (slide.fill) g.add(areaMesh(line, 0, color));
      g.add(solid(ribbonGeometry(line, t, t), color));
    }
    const dot = withShade(new THREE.SphereGeometry(r, 16, 12), 1);
    line.forEach((p) => {
      const m = solid(dot, color);
      m.position.set(p.x, p.y, 0);
      g.add(m);
    });
    st.growAxis(g, "y", k / Math.max(1, slide.series.length));
    return line.map((p) => st.px(p.x, p.y, -k * 6));
  });

  const taken: Rect[] = [];
  const catTop = Math.max(st.px(-W / 2, 0).y, st.px(W / 2, 0).y) + 12 + (multi ? valH : 0);
  const spacing = W / (n - 1);
  const every = Math.max(1, Math.ceil((widest + 12) / spacing));
  cats.forEach((c, i) => {
    const last = i === n - 1;
    const keep = last || (i % every === 0 && (n - 1 - i) * spacing >= widest + 12) || every === 1;
    if (!keep) return labels.hide(c);
    const rr = labels.rectAt(c, st.px(X(i), 0).x, catTop, 0.5, 0);
    if (labels.free(rr, taken, 6)) {
      labels.set(c, rr);
      taken.push(rr);
    } else labels.hide(c);
  });

  // Obstacles along each line so values do not sit on another series.
  const marks: Rect[] = pts.flat().map((p) => ({ left: p.x - r, right: p.x + r, top: p.y - r, bottom: p.y + r }));
  const order: [number, number][] = [];
  for (let k = 0; k < pts.length; k++) {
    const m = pts[k]!.length;
    for (const i of [m - 1, 0, ...Array.from({ length: Math.max(0, m - 2) }, (_, q) => q + 1)]) if (i >= 0) order.push([k, i]);
  }
  const seen = new Set<string>();
  const blockers = [...taken, ...marks];
  for (const line of pts) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i]!;
      const b = line[i + 1]!;
      const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 6);
      for (let q = 1; q < steps; q++) {
        const x = a.x + ((b.x - a.x) * q) / steps;
        const y = a.y + ((b.y - a.y) * q) / steps;
        blockers.push({ left: x - 2, right: x + 2, top: y - 2, bottom: y + 2 });
      }
    }
  }
  for (const [k, i] of order) {
    if (seen.has(`${k}:${i}`)) continue;
    seen.add(`${k}:${i}`);
    const p = pts[k]![i]!;
    const l = vals[k]![i]!;
    const x = Math.max(plot.left + l.w / 2 + 1, Math.min(plot.right - l.w / 2 - 1, p.x));
    type C = [number, number, number, number];
    const up = p.y - r - 5;
    const dn = p.y + r + 5;
    const above: C[] = [[x, up, 0.5, 1], [p.x + 2, up + 4, 1, 1], [p.x - 2, up + 4, 0, 1], [x, up - 12, 0.5, 1], [p.x - r - 4, p.y, 1, 0.5], [x, up - 24, 0.5, 1]];
    const below: C[] = [[x, dn, 0.5, 0], [p.x - 2, dn - 4, 0, 0], [p.x + 2, dn - 4, 1, 0], [p.x + r + 4, p.y, 0, 0.5]];
    const highest = pts.every((o, q) => q === k || !o[i] || o[i]!.y >= p.y);
    const edge = i === 0 || i === pts[k]!.length - 1;
    if (!labels.tryPlace(l, highest ? [...above, ...below] : [...below, ...above], blockers, edge ? 2 : 6) && edge) {
      labels.show(l);
      labels.tryPlace(l, above, [...taken, ...marks], 2);
    }
  }
  return st.done(true);
}

// ---------------------------------------------------------------- pie

function pieChart(slide: Of<"pie">, ctx: ChartCtx): Chart {
  const { plot, labels, palette } = ctx;
  const base = sizes(ctx);
  const total = slide.slices.reduce((a, s) => a + Math.max(0, s.value), 0) || 1;
  let acc = 0;
  const slices = slide.slices.map((s, i) => {
    const share = Math.max(0, s.value) / total;
    const a0 = acc * Math.PI * 2;
    acc += share;
    const pct = share * 100;
    return { ...s, a0, a1: acc * Math.PI * 2, mid: a0 + share * Math.PI, pct: `${pct < 10 && pct % 1 ? pct.toFixed(1) : Math.round(pct)}%`, hex: seriesColor(palette, i, s.color) };
  });
  const R = 200;
  const H = 40;
  const r0 = slide.donut ? R * 0.58 : 0;
  const angles = { elev: 34, yaw: 0 };

  const build = (rect: Rect) => {
    const st = new Stage(ctx);
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      st.bounds.push(V(Math.sin(a) * R, 0, -Math.cos(a) * R), V(Math.sin(a) * R, H, -Math.cos(a) * R));
    }
    st.frame(rect, angles);
    const gapA = 0.012;
    slices.forEach((s) => {
      if (s.a1 - s.a0 <= 0) return;
      const g = Math.min(gapA, (s.a1 - s.a0) / 4);
      const m = st.add(solid(sectorGeometry(r0, R, s.a0 + g, s.a1 - g, H, 4), s.hex, 1, 0.35));
      st.growAxis(m, "y", 0);
    });
    return st;
  };

  const make = (s: (typeof slices)[number], maxWidth: number, cls: string) => {
    const l = labels.add("category", "", { size: base.cat, maxWidth, cls: `cl-pie ${cls}` });
    const v = el("span", "cl-pie-value", s.pct, l.el);
    v.style.fontSize = `${Math.round(base.value * 0.9)}px`;
    const name = el("span", "cl-pie-name", "", l.el);
    el("i", "cl-swatch", undefined, name).style.background = css(s.hex);
    name.appendChild(document.createTextNode(s.label));
    labels.measure(l);
    return l;
  };

  const wide = width(plot) > height(plot) * 1.25;
  if (wide) {
    const colW = Math.min(220, width(plot) * 0.24);
    const ls = slices.map((s) => make(s, colW, Math.sin(s.mid) >= 0 ? "cl-left" : "cl-right"));
    const lw = Math.max(...ls.map((l) => l.w));
    const sides = [true, false].map((right) => slices.map((s, i) => ({ s, l: ls[i]!, right })).filter((o) => Math.sin(o.s.mid) >= 0 === right));
    const fits = sides.every((side) => side.reduce((a, o) => a + o.l.h + 8, 0) <= height(plot)) && !ls.some((l) => labels.spills(l));
    if (fits) {
      const maxW = Math.min(width(plot) - 2 * (lw + 46), ctx.view.width * 0.46);
      const cx = (plot.left + plot.right) / 2;
      const st = build({ left: cx - maxW / 2, right: cx + maxW / 2, top: plot.top + 8, bottom: plot.bottom - 8 });
      const svg = leaderLayer(labels);
      const c = st.px(0, H, 0);
      const edge = st.px(R, H, 0).x - c.x;
      for (const side of sides) {
        const items = side
          .map((o) => ({ ...o, p: st.px(Math.sin(o.s.mid) * R * 0.82, H, -Math.cos(o.s.mid) * R * 0.82) }))
          .sort((a, b) => a.p.y - b.p.y);
        const tops = spread(items.map((o) => o.p.y), items.map((o) => o.l.h), plot.top, plot.bottom, 8);
        items.forEach((o, i) => {
          const dir = o.right ? 1 : -1;
          const x = c.x + dir * (edge + 44);
          labels.place(o.l, x, tops[i]!, o.right ? 0 : 1, 0);
          const ly = tops[i]! + o.l.h / 2;
          const ex = o.right ? o.l.rect.left - 18 : o.l.rect.right + 18;
          leader(svg, [o.p, { x: ex - dir * 14, y: ly }, { x: ex, y: ly }]);
        });
      }
      return st.done(true);
    }
    labels.clear();
  }

  // Narrow or crowded: the pie on top and a legend grid beneath it.
  const cols = width(plot) >= 300 ? 2 : 1;
  const cellW = Math.min(240, width(plot) / cols);
  const ls = slices.map((s) => make(s, cellW - 12, "cl-left"));
  const rowHs: number[] = [];
  ls.forEach((l, i) => (rowHs[Math.floor(i / cols)] = Math.max(rowHs[Math.floor(i / cols)] ?? 0, l.h)));
  const legendH = rowHs.reduce((a, h) => a + h + 10, 0);
  const pieRect = { left: plot.left + 8, right: plot.right - 8, top: plot.top + 8, bottom: Math.max(plot.top + 80, plot.bottom - legendH - 20) };
  const st = build(pieRect);
  const bottom = st.px(0, 0, R).y;
  const used = Math.max(...ls.map((l) => l.w));
  const cw = Math.min(cellW, used + 28);
  const left = (plot.left + plot.right) / 2 - (cw * cols) / 2;
  let y = Math.min(bottom + 24, plot.bottom - legendH);
  ls.forEach((l, i) => {
    const row = Math.floor(i / cols);
    if (i > 0 && i % cols === 0) y += rowHs[row - 1]! + 10;
    labels.place(l, left + (i % cols) * cw, y, 0, 0);
  });
  return st.done(true);
}

function leaderLayer(labels: LabelLayer): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "cl-leaders");
  labels.root.prepend(svg);
  return svg;
}

function leader(svg: SVGSVGElement, pts: { x: number; y: number }[]) {
  const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  line.setAttribute("points", pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" "));
  const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  dot.setAttribute("cx", pts[0]!.x.toFixed(1));
  dot.setAttribute("cy", pts[0]!.y.toFixed(1));
  dot.setAttribute("r", "3");
  svg.append(line, dot);
}

// ---------------------------------------------------------------- funnel

function funnelChart(slide: Of<"funnel">, ctx: ChartCtx): Chart {
  const { plot, labels, palette } = ctx;
  const st = new Stage(ctx);
  const base = sizes(ctx);
  const n = slide.stages.length;
  const f = formatter(slide.stages.map((s) => s.value));
  const max = Math.max(...slide.stages.map((s) => s.value), 1e-9);
  const pitch = Math.min(height(plot) / n, 96);
  const sideBySide = width(plot) > 560;
  const textW = sideBySide ? width(plot) * 0.34 : width(plot);
  const ls = slide.stages.map((s) => {
    const l = labels.add("category", "", { size: base.cat, maxWidth: textW, cls: "cl-left cl-inline" });
    const v = el("span", "cl-pie-value", f(s.value), l.el);
    v.style.fontSize = `${Math.round(Math.min(base.value * 0.85, pitch * 0.4))}px`;
    el("span", "", s.label, l.el);
    labels.measure(l);
    return l;
  });
  const lw = Math.max(...ls.map((l) => l.w));
  const lh = Math.max(...ls.map((l) => l.h));
  const totalH = pitch * n;
  const top = plot.top + (height(plot) - totalH) / 2;
  const span = Math.min(width(plot) - lw - 24, 760);
  const start = plot.left + (width(plot) - span - lw - 24) / 2;
  const inner: Rect = sideBySide
    ? { left: start, right: start + span, top, bottom: top + totalH }
    : { left: plot.left, right: plot.right, top, bottom: top + totalH };
  const W = width(inner);
  const barH = sideBySide ? pitch * 0.78 : Math.max(6, pitch - lh - 12);
  const depth = Math.min(barH, 40) * 0.7;
  st.bounds.push(...boxCorners(-W / 2, 0, -depth / 2, W / 2, totalH, depth / 2));
  st.frame(inner, FLAT);
  slide.stages.forEach((s, i) => {
    const w = Math.max(8, (Math.max(0, s.value) / max) * W);
    const y0 = totalH - pitch * (i + 1) + (sideBySide ? (pitch - barH) / 2 : 4);
    const m = st.add(solid(columnGeometry(w, barH, depth, { bevel: Math.min(4, barH * 0.15) }), seriesColor(palette, i, s.color)), 0, y0, 0);
    st.growAxis(m, "x", i / n);
    if (sideBySide) labels.place(ls[i]!, st.px(W / 2, 0).x + 20, st.px(0, y0 + barH / 2).y, 0, 0.5);
    else labels.place(ls[i]!, st.px(0, 0).x, st.px(0, y0 + barH, -depth / 2).y - 4, 0.5, 1);
  });
  return st.done(true);
}

// ---------------------------------------------------------------- gauge

function gaugeChart(slide: Of<"gauge">, ctx: ChartCtx): Chart {
  const { plot, labels, palette } = ctx;
  const st = new Stage(ctx);
  const base = sizes(ctx);
  const R = 220;
  const r0 = 150;
  const D = 50;
  const frac = Math.max(0, Math.min(1, (slide.value - slide.min) / (slide.max - slide.min || 1)));
  const unit = slide.unit ?? "";
  const lo = labels.add("category", `${slide.min}${unit}`, { size: base.cat });
  const hi = labels.add("category", `${slide.max}${unit}`, { size: base.cat });
  const mid = slide.label ? labels.add("category", slide.label, { size: base.cat + 2, maxWidth: width(plot) * 0.8 }) : null;
  const val = labels.add("value", `${slide.value}${unit}`, { size: Math.round(base.value * 1.5) });
  const below = lo.h + 10 + (mid ? mid.h + 10 : 0);
  st.bounds.push(...boxCorners(-R, 0, -D / 2, R, R, D / 2));
  const half = Math.min(width(plot) / 2 - 10, 420);
  const cx = (plot.left + plot.right) / 2;
  st.frame({ left: cx - half, right: cx + half, top: plot.top + 10, bottom: plot.bottom - below }, { elev: 6, yaw: 0, level: true });

  const arc = (a: number, b: number, color: number, d: number) => {
    const g = sectorGeometry(r0, R, a, b, d, 4);
    // Stand the sector up so it faces the camera.
    g.rotateX(Math.PI / 2).translate(0, 0, -d / 2);
    g.computeBoundingBox();
    return solid(g, color);
  };
  const start = -Math.PI / 2;
  const track = st.add(arc(start, Math.PI / 2, 0x2a3448, D * 0.8));
  st.grow(0, (g) => (track.visible = g > 0));
  const steps = 24;
  const segs: THREE.Mesh[] = [];
  for (let i = 0; i < steps && frac > 0; i++) {
    const a = start + (Math.PI * frac * i) / steps;
    const b = start + (Math.PI * frac * (i + 1)) / steps;
    segs.push(st.add(arc(a, b + (i < steps - 1 ? 0.004 : 0), seriesColor(palette, 0), D)));
  }
  st.grow(0, (g) => segs.forEach((m, i) => (m.visible = g > 0 && i / steps < g)));

  const c = st.px(0, 0, D / 2);
  labels.place(val, c.x, c.y - 6, 0.5, 1);
  const y = Math.max(c.y, st.px(R, 0, D / 2).y) + 10;
  labels.place(lo, st.px(-(R + r0) / 2, 0).x, y, 0.5, 0);
  labels.place(hi, st.px((R + r0) / 2, 0).x, y, 0.5, 0);
  if (mid) labels.place(mid, c.x, y + lo.h + 10, 0.5, 0);
  return st.done(true);
}

// ---------------------------------------------------------------- scatter

function scatterChart(slide: Of<"scatter">, ctx: ChartCtx): Chart {
  const { plot, labels, palette } = ctx;
  const st = new Stage(ctx);
  const base = sizes(ctx);
  const dom = (vs: number[]) => {
    const a = Math.min(...vs);
    const b = Math.max(...vs);
    const pad = (b - a || 1) * 0.08;
    return [a - pad, b + pad] as const;
  };
  const [x0, x1] = dom(slide.points.map((p) => p.x));
  const [y0, y1] = dom(slide.points.map((p) => p.y));
  const hasZ = slide.points.some((p) => p.z !== undefined);
  const [z0, z1] = dom(slide.points.map((p) => p.z ?? 0));
  const fx = formatter(slide.points.map((p) => p.x));
  const fy = formatter(slide.points.map((p) => p.y));
  const xs = slide.points.map((p) => p.x);
  const ys = slide.points.map((p) => p.y);
  const tick = (t: string) => labels.add("axis", t);
  const xt = [Math.min(...xs), Math.max(...xs)].map((v) => ({ v, l: tick(fx(v)) }));
  const yt = [Math.min(...ys), Math.max(...ys)].map((v) => ({ v, l: tick(fy(v)) }));
  const xl = slide.xLabel ? labels.add("category", slide.xLabel, { size: base.detail + 1 }) : null;
  const yl = slide.yLabel ? labels.add("category", slide.yLabel, { size: base.detail + 1 }) : null;
  const left = Math.max(...yt.map((t) => t.l.w)) + 12;
  const inner: Rect = {
    left: plot.left + left,
    right: plot.right - 16,
    top: plot.top + (yl ? yl.h + 12 : 12),
    bottom: plot.bottom - xt[0]!.l.h - 12 - (xl ? xl.h + 8 : 0),
  };
  const W = width(inner);
  Object.assign(inner, capHeight(inner, width(inner) * 1.2));
  const H = height(inner);
  const X = (v: number) => ((v - x0) / (x1 - x0)) * W - W / 2;
  const Y = (v: number) => ((v - y0) / (y1 - y0)) * H;
  st.bounds.push(...boxCorners(-W / 2, 0, 0, W / 2, H, 0));
  st.frame(inner, FLAT);
  const axis = (w: number, h: number, x: number, y: number) => {
    const m = st.add(solid(columnGeometry(w, h, 2, { flatTop: true, bevel: 0.2 }), 0x8c9bb5, 0.5), x, y, 0);
    st.grow(0, (g) => (m.visible = g > 0));
  };
  axis(W, 2, 0, 0);
  axis(2, H, -W / 2, 0);
  const r0 = ctx.compact ? 7 : 10;
  const geo = withShade(new THREE.SphereGeometry(1, 20, 14), 0.9);
  const taken: Rect[] = [];
  const put = (l: Label, x: number, y: number, ax: number, ay: number) => {
    labels.place(l, x, y, ax, ay);
    taken.push(l.rect);
  };
  const floor = st.px(0, 0).y;
  xt.forEach((t) => put(t.l, st.px(X(t.v), 0).x, st.px(X(t.v), 0).y + 8, 0.5, 0));
  yt.forEach((t) => put(t.l, st.px(-W / 2, Y(t.v)).x - 10, st.px(-W / 2, Y(t.v)).y, 1, 0.5));
  if (xl) put(xl, st.px(0, 0).x, Math.max(floor, ...xt.map((t) => t.l.rect.bottom)) + 6, 0.5, 0);
  if (yl) put(yl, plot.left, plot.top, 0, 0);
  const pts = slide.points.map((p, i) => {
    // Depth reads poorly on a flat chart, so z sets the bubble size.
    const r = hasZ ? r0 * (0.7 + (0.9 * ((p.z ?? z0) - z0)) / (z1 - z0)) : r0;
    const y = Math.max(r, Y(p.y));
    const m = st.add(solid(geo, seriesColor(palette, 0)), X(p.x), y, 0);
    m.scale.setScalar(r);
    st.grow(i / slide.points.length, (g) => {
      m.visible = g > 0.01;
      m.position.y = r + (y - r) * g;
    });
    const s = st.px(X(p.x), y, 0);
    taken.push({ left: s.x - r, right: s.x + r, top: s.y - r, bottom: s.y + r });
    return { p, s, r };
  });
  for (const { p, s, r } of pts) {
    if (!p.label) continue;
    const l = labels.add("value", p.label, { size: Math.round(base.value * 0.7) });
    labels.tryPlace(l, [[s.x + r + 6, s.y, 0, 0.5], [s.x - r - 6, s.y, 1, 0.5], [s.x, s.y - r - 4, 0.5, 1], [s.x, s.y + r + 4, 0.5, 0]], taken);
  }
  return st.done(true);
}

// ---------------------------------------------------------------- bar race

function raceChart(slide: Of<"bar-race">, ctx: ChartCtx): Chart {
  const { plot, labels, palette, view } = ctx;
  const st = new Stage(ctx);
  const base = sizes(ctx);
  const frames = slide.frames;
  const names: string[] = [];
  const colors = new Map<string, number>();
  for (const fr of frames) for (const e of fr.entries) {
    if (!colors.has(e.label)) {
      colors.set(e.label, seriesColor(palette, names.length, e.color));
      names.push(e.label);
    }
  }
  const all = frames.flatMap((fr) => fr.entries.map((e) => e.value));
  const f = formatter(all);
  const count = Math.min(Math.max(...frames.map((fr) => fr.entries.length)), Math.max(2, Math.min(8, Math.floor(height(plot) / 34))));
  const maps = frames.map((fr) => new Map(fr.entries.map((e) => [e.label, e.value])));
  const maxes = frames.map((fr) => Math.max(1e-9, ...fr.entries.map((e) => e.value)));
  const globalMax = Math.max(...maxes);

  const pitch = Math.min(height(plot) / count, ctx.compact ? 76 : 104);
  const totalH = pitch * count;

  // Names sit above their bars when rows are tall enough, which keeps them legible on any colour.
  const stacked = pitch >= 50;
  const valSize = Math.round(Math.min(base.value, pitch * (stacked ? 0.36 : 0.5)));
  const catSize = Math.round(Math.min(base.cat + 1, pitch * (stacked ? 0.28 : 0.42)));
  const maxBarW = Math.min(width(plot), 1100);
  const left = plot.left + (width(plot) - maxBarW) / 2;

  const probe = labels.add("value", all.map(f).reduce((a, b) => (b.length > a.length ? b : a), "0"), { size: valSize });
  const valW = probe.w + 14;
  const valH = probe.h;
  probe.el.remove();
  labels.items.length = 0;

  const items = names.map((name) => {
    const cat = labels.add("category", name, { size: catSize, cls: stacked ? "cl-left" : "cl-onbar" });
    const room = maxBarW * (stacked ? 0.95 : 0.6);
    if (cat.w > room) {
      cat.el.style.fontSize = `${Math.max(9, Math.floor((catSize * room) / cat.w))}px`;
      labels.measure(cat);
    }
    const val = labels.add("value", "0", { size: valSize });
    return { name, cat, val, mesh: null as THREE.Mesh | null, len: 0, y: 0, value: 0, rank: 0, on: false, crossing: false };
  });
  const catH = Math.max(...items.map((i) => i.cat.h));
  const barH = stacked ? Math.max(8, Math.min(pitch - catH - 18, 52)) : Math.min(pitch * 0.74, 60);
  const foot = stacked ? Math.max(8, (valH - barH) / 2 + 4) : (pitch - barH) / 2;
  // Centre the rows near the middle of the screen when there is room.
  const midOffset = pitch - foot - barH + ((count - 1) * pitch) / 2;
  const top = Math.max(plot.top, Math.min(plot.bottom - totalH, view.height / 2 - midOffset));
  const W = maxBarW - valW - 4;
  const depth = Math.min(barH, 40) * 0.5;
  st.bounds.push(...boxCorners(0, 0, -depth / 2, W, totalH, depth / 2));
  st.frame({ left, right: left + W, top, bottom: top + totalH }, FLAT);

  // One shared scale unless values grow so much that early frames would vanish.
  const rescale = Math.min(...maxes) < globalMax * 0.35;
  const lenOf = (v: number, max: number) => Math.max(12, (Math.max(0, v) / max) * W);
  const rowY = (rank: number) => totalH - pitch * (rank + 1) + foot + barH / 2;
  for (const it of items) {
    it.mesh = st.add(solid(rowGeometry(40, barH, depth, Math.min(3, barH * 0.1)), colors.get(it.name)!));
    it.mesh.userData.race = it.name;
  }
  let grow = 1;

  const rankAt = (vals: Map<string, number>) =>
    [...vals.entries()].sort((a, b) => b[1] - a[1] || names.indexOf(a[0]) - names.indexOf(b[0])).slice(0, count).map(([k]) => k);
  const ranks = maps.map(rankAt);

  const draw = () => {
    for (const it of items) {
      const m = it.mesh!;
      m.visible = it.on && grow > 0.002;
      if (!it.on) {
        labels.hide(it.cat);
        labels.hide(it.val);
        continue;
      }
      m.position.set(0, it.y, 0);
      stretchRow(m.geometry, 40, Math.max(12, it.len * grow));
      const a = st.px(0, it.y, depth / 2);
      const b = st.px(it.len, it.y, depth / 2);
      const text = f(it.value);
      if (it.val.el.textContent !== text) {
        it.val.el.textContent = text;
        labels.show(it.val);
        labels.measure(it.val);
      }
      labels.show(it.val);
      labels.show(it.cat);
      if (stacked) {
        const t = st.px(0, it.y + barH / 2, -depth / 2).y;
        labels.place(it.cat, a.x + 1, t - 4, 0, 1);
        labels.place(it.val, b.x + 8, a.y, 0, 0.5);
      } else {
        labels.place(it.cat, a.x + 14, a.y, 0, 0.5);
        labels.place(it.val, Math.max(b.x, it.cat.rect.right) + 10, a.y, 0, 0.5);
      }
    }
    // While rows trade places, a label steps aside only for as long as it would touch another.
    const moving = items.filter((it) => it.on && it.crossing);
    if (!moving.length) return;
    const taken = items.filter((it) => it.on && !it.crossing).flatMap((it) => [it.cat.rect, it.val.rect]);
    for (const it of moving.sort((a, b) => b.value - a.value)) {
      for (const l of [it.cat, it.val]) {
        if (taken.some((r) => overlaps(l.rect, r, 2))) labels.hide(l);
        else taken.push(l.rect);
      }
    }
  };

  const ctl: RaceControl = {
    frames: frames.map((fr) => fr.time),
    at: 0,
    seek(at) {
      ctl.at = Math.max(0, Math.min(frames.length - 1, at));
      const i = Math.min(frames.length - 2, Math.floor(ctl.at));
      const t = ctl.at - i;
      const A = maps[i]!;
      const B = maps[i + 1]!;
      const ra = ranks[i]!;
      const rb = ranks[i + 1]!;
      const max = rescale ? maxes[i]! + (maxes[i + 1]! - maxes[i]!) * t : globalMax;
      // Rows swap in a short window so labels rarely cross.
      const sw = Math.max(0, Math.min(1, (t - 0.35) / 0.3));
      const e = sw * sw * (3 - 2 * sw);
      for (const it of items) {
        const ka = ra.indexOf(it.name);
        const kb = rb.indexOf(it.name);
        const va = A.get(it.name) ?? B.get(it.name) ?? 0;
        const vb = B.get(it.name) ?? va;
        it.value = va + (vb - va) * t;
        it.len = lenOf(it.value, max);
        it.on = (ka >= 0 && kb >= 0) || (ka >= 0 && sw < 0.5) || (kb >= 0 && sw >= 0.5);
        const from = ka >= 0 ? ka : kb;
        const to = kb >= 0 ? kb : ka;
        it.rank = from + (to - from) * e;
        it.y = rowY(it.rank);
        it.crossing = ka !== kb && sw > 0 && sw < 1;
      }
      draw();
    },
    rows() {
      return raceColumns(slide, palette).map(({ name }) => {
        const it = items.find((i) => i.name === name)!;
        return { name, value: it.value, gain: it.value - (maps[0]!.get(name) ?? it.value) };
      });
    },
    bars() {
      return items
        .filter((it) => it.on)
        .sort((a, b) => a.rank - b.rank)
        .map((it) => {
          const b = st.box(0, it.y - barH / 2, -depth / 2, it.len, it.y + barH / 2, depth / 2);
          return {
            label: it.name,
            top: b.top,
            left: b.left,
            right: b.right,
            name: { left: it.cat.rect.left, right: it.cat.rect.right, text: it.name },
            value: { left: it.val.rect.left, right: it.val.rect.right, text: it.val.el.textContent ?? "" },
          };
        });
    },
  };
  st.grow(0, (g) => {
    grow = g;
    draw();
  });
  ctl.seek(0);
  return st.done(true, ctl);
}

/** Vertical race: every column keeps its place and grows on one shared scale. */
function columnRace(slide: Of<"bar-race">, ctx: ChartCtx): Chart {
  const { plot, labels, palette } = ctx;
  const st = new Stage(ctx);
  const base = sizes(ctx);
  const frames = slide.frames;
  const cols = raceColumns(slide, palette);
  const n = cols.length;
  const maps = frames.map((fr) => new Map(fr.entries.map((e) => [e.label, e.value])));
  const all = frames.flatMap((fr) => fr.entries.map((e) => e.value));
  const f = formatter(all);
  const max = Math.max(1e-9, ...all);
  const slot = width(plot) / n;

  let catSize = base.cat;
  const makeCats = () => cols.map((c) => labels.add("category", c.name, { size: catSize, maxWidth: slot - 6 }));
  let cats = makeCats();
  while (cats.some((l) => labels.spills(l)) && catSize > 10) {
    catSize -= 1;
    labels.clear();
    cats = makeCats();
  }
  const longest = all.map(f).reduce((a, b) => (b.length > a.length ? b : a), "0");
  let valSize = base.value;
  const probe = labels.add("value", longest, { size: valSize });
  if (probe.w > slot - 6) valSize = Math.max(10, Math.floor((valSize * (slot - 6)) / probe.w));
  probe.el.style.fontSize = `${valSize}px`;
  labels.measure(probe);
  const valH = probe.h;
  probe.el.remove();
  labels.items.pop();
  const catH = Math.max(...cats.map((l) => l.h));
  const gap = ctx.compact ? 5 : 8;

  const full: Rect = { left: plot.left, right: plot.right, top: plot.top + valH + gap + 2, bottom: Math.max(plot.top + valH + 40, plot.bottom - catH - gap - 2) };
  const inner = capHeight(full, width(full) * 1.15);
  const W = Math.min(width(inner), n * 190 + 20);
  const H = height(inner) * 0.95;
  const cell = W / n;
  const { barW, depth } = columnShape(Math.min(cell * 0.6, ctx.compact ? 80 : 112), 1, W, H, ctx.view);
  const x0 = -W / 2;
  st.bounds.push(...boxCorners(x0, 0, -depth / 2, x0 + W, H, depth / 2));
  st.frame(inner, FRONT, 1);
  const catTop = Math.max(st.px(x0, 0, depth / 2).y, st.px(x0 + W, 0, depth / 2).y) + gap + 2;
  const BASE = 40;

  const items = cols.map((c, i) => {
    const x = x0 + cell * (i + 0.5);
    const mesh = st.add(column(barW, BASE, depth, c.color), x, 0, 0);
    mesh.frustumCulled = false;
    labels.place(cats[i]!, st.px(x, 0, depth / 2).x, catTop, 0.5, 0);
    const val = labels.add("value", "0", { size: valSize });
    return { name: c.name, x, mesh, cat: cats[i]!, val, value: 0, gain: 0, h: 3, order: n > 1 ? i / (n - 1) : 0 };
  });
  const lefts = spread(cats.map((l) => (l.rect.left + l.rect.right) / 2), cats.map((l) => l.w), plot.left, plot.right, 4);
  cats.forEach((l, i) => labels.set(l, { left: Math.round(lefts[i]!), right: Math.round(lefts[i]!) + l.w, top: l.rect.top, bottom: l.rect.bottom }));

  const grown = items.map(() => 1);
  const topOf = (it: (typeof items)[number]) => st.box(it.x - barW / 2, 0, -depth / 2, it.x + barW / 2, it.h, depth / 2);
  const draw = () => {
    items.forEach((it, i) => {
      const g = grown[i]!;
      it.mesh.visible = g > 0.002;
      stretchColumn(it.mesh.geometry, BASE, Math.max(3, it.h * g));
      const text = f(it.value);
      if (it.val.el.textContent !== text) {
        it.val.el.textContent = text;
        labels.measure(it.val);
      }
      labels.place(it.val, st.px(it.x, it.h, 0).x, topOf(it).top - gap, 0.5, 1);
    });
  };

  const at = (i: number, name: string) => maps[i]!.get(name) ?? 0;
  const ctl: RaceControl = {
    frames: frames.map((fr) => fr.time),
    at: 0,
    seek(t0) {
      ctl.at = Math.max(0, Math.min(frames.length - 1, t0));
      const i = Math.min(frames.length - 2, Math.floor(ctl.at));
      const t = ctl.at - i;
      for (const it of items) {
        const a = at(i, it.name);
        it.value = a + (at(i + 1, it.name) - a) * t;
        it.gain = it.value - at(0, it.name);
        it.h = Math.max(3, (Math.max(0, it.value) / max) * H);
      }
      draw();
    },
    rows: () => items.map((it) => ({ name: it.name, value: it.value, gain: it.gain })),
    bars: () =>
      items.map((it) => {
        const b = topOf(it);
        return {
          label: it.name,
          top: b.top,
          bottom: b.bottom,
          left: b.left,
          right: b.right,
          name: { left: it.cat.rect.left, right: it.cat.rect.right, top: it.cat.rect.top, text: it.name },
          value: { left: it.val.rect.left, right: it.val.rect.right, bottom: it.val.rect.bottom, text: it.val.el.textContent ?? "" },
        };
      }),
  };
  items.forEach((it, i) =>
    st.grow(it.order, (g) => {
      grown[i] = g;
      if (i === n - 1) draw();
    }),
  );
  ctl.seek(0);
  return st.done(true, ctl);
}

// ---------------------------------------------------------------- entry

export function buildChart(slide: ChartSlide, ctx: ChartCtx): Chart | null {
  const p = ctx.palette;
  let chart: Chart;
  switch (slide.type) {
    case "bar":
      chart = columns(barSpec(slide, p), ctx);
      break;
    case "comparison":
      chart = columns(listSpec(slide.items.map((i) => ({ label: i.label, value: i.value, detail: i.note })), p), ctx);
      break;
    case "waterfall":
      chart = columns(waterfallSpec(slide, p), ctx);
      break;
    case "table": {
      const c = numericColumn(slide);
      if (c < 0) return null;
      chart = columns(listSpec(slide.rows.map((r) => ({ label: String(r[0]), value: r[c] as number })), p, true), ctx);
      break;
    }
    case "timeline":
      chart = columns(stepSpec(slide.events.map((e) => ({ label: e.label, value: e.year === undefined ? "" : String(e.year), detail: e.detail })), p, true), ctx);
      break;
    case "process":
      chart = columns(stepSpec(slide.steps.map((s, i) => ({ label: s.title, value: String(i + 1), detail: s.detail })), p, false), ctx);
      break;
    case "line-area":
      chart = lineChart(slide, ctx);
      break;
    case "pie":
      chart = pieChart(slide, ctx);
      break;
    case "funnel":
      chart = funnelChart(slide, ctx);
      break;
    case "gauge":
      chart = gaugeChart(slide, ctx);
      break;
    case "scatter":
      chart = scatterChart(slide, ctx);
      break;
    case "bar-race":
      return verticalRace(slide) ? columnRace(slide, ctx) : raceChart(slide, ctx);
  }
  ctx.labels.enforce();
  return chart;
}
