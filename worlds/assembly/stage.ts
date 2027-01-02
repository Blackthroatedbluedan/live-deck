import * as THREE from "three";
import type { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { CameraPose, StagedChart, WorldStage } from "../types.js";
import { isChartSlide, type ChartSlide } from "../../src/schema/chart-slides.js";
import { projectPointsBounds } from "../../src/engine/chart-screen-bounds.js";
import { chartHudLayoutFor, chartHudMargins } from "../../src/engine/charts/chart-hud-layout.js";
import { getViewportInfo } from "../../src/engine/viewport.js";
import { colorAt } from "../../src/engine/charts/theme.js";
import { ASSEMBLY_LINE_CHART_PALETTE } from "../../src/engine/charts/chart-palette.js";
import { chartPoints, labelsOf, prepareChart, SERIES } from "./charts.js";
import { StationDisplay, Turntable } from "./display.js";
import { chartLabels, chips, collisions, hudBlocks, offscreen, overflow, pairs, touches, union, type Named, type Rect } from "./inspect.js";
import { HALL_END, screenOf, type Screen } from "./layout.js";

const PANEL_DEPTH = 4;
const UP = new THREE.Vector3(0, 1, 0);

const w = (r: Rect) => r.right - r.left;
const h = (r: Rect) => r.bottom - r.top;
const cx = (r: Rect) => (r.left + r.right) / 2;
const cy = (r: Rect) => (r.top + r.bottom) / 2;

function chipBand(height: number) {
  let top = 0;
  let bottom = height;
  for (const { rect } of chips()) {
    if (rect.top < height / 2) top = Math.max(top, rect.bottom);
    else bottom = Math.min(bottom, rect.top);
  }
  return { top, bottom };
}

function panelScale(fov: number, height: number): number {
  return (2 * PANEL_DEPTH * Math.tan(THREE.MathUtils.degToRad(fov / 2))) / height;
}

function panelLimits(width: number, height: number) {
  const short = Math.min(width, height);
  const phone = short < 420;
  const min = Math.round(short * (phone ? 0.22 : 0.28));
  switch (screenOf(width, height)) {
    case "portrait":
      return { width: Math.round(Math.min(width - 40, 480)), min: Math.max(min, Math.round(height * 0.13)), max: Math.round(height * 0.6) };
    case "landscape":
      return { width: Math.round(Math.max(width * 0.4, 300)), min, max: Math.round(Math.min(height - 60, short * 0.74)) };
    case "laptop":
      return { width: Math.round(Math.max(width * 0.37, 360)), min, max: Math.round(short * 0.64) };
  }
}

const _r = new THREE.Vector3();
const _u = new THREE.Vector3();
const _b = new THREE.Vector3();
const _cam = new THREE.PerspectiveCamera();

function placePanel(panel: THREE.Object3D, camera: THREE.PerspectiveCamera, landing: CameraPose | null, size: { width: number; height: number }) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  let view = camera;
  if (landing) {
    _cam.position.copy(landing.position);
    _cam.fov = landing.fov;
    _cam.lookAt(landing.target);
    view = _cam;
  }
  const screen = screenOf(W, H);
  const band = chipBand(H);
  const margin = screen === "laptop" ? Math.round(W * 0.04) : 18;
  const x = screen === "portrait" ? W / 2 : Math.max(margin + size.width / 2, W * 0.2);
  const low = Math.min(band.bottom - (screen === "laptop" ? 20 : 28) - size.height / 2, H * 0.85);
  const high = Math.max(band.top + 10 + size.height / 2, H * 0.15);
  const y = Math.max(high, screen === "landscape" ? Math.min(low, (band.top + band.bottom) / 2 + 10) : low);
  const s = panelScale(view.fov, H);
  view.updateMatrixWorld();
  view.matrixWorld.extractBasis(_r, _u, _b);
  panel.position.copy(view.position).addScaledVector(_b, -PANEL_DEPTH).addScaledVector(_r, (x - W / 2) * s).addScaledVector(_u, (H / 2 - y) * s);
  panel.quaternion.copy(view.quaternion);
  panel.scale.setScalar(s);
}

interface Fit {
  maxW: number;
  maxH: number;
  stretch: [number, number];
  /** Where in the free area the chart sits, 0..1. */
  ax: number;
  ay: number;
}

function fitFor(type: string, screen: Screen): Fit {
  const round = type === "gauge";
  const stretch: [number, number] = round ? [1, 1] : type === "bar-race" ? [0.6, 2.6] : type === "timeline" ? [0.6, 3] : type === "line-area" || type === "scatter" ? [0.7, 1.7] : [0.65, 2.2];
  if (screen === "portrait") return { maxW: 0.82, maxH: type === "bar-race" ? 0.32 : 0.33, stretch, ax: 0.5, ay: 0.8 };
  if (screen === "landscape") return { maxW: type === "gauge" ? 0.5 : 0.54, maxH: 0.62, stretch, ax: type === "bar-race" ? 0.5 : 0.8, ay: 0.6 };
  return { maxW: type === "gauge" ? 0.42 : 0.575, maxH: type === "bar-race" ? 0.42 : 0.46, stretch, ax: 0.85, ay: 0.3 };
}

/** Free screen area for the chart, clear of the headline, table and chips. */
function freeArea(hud: HTMLElement, slide: ChartSlide, W: number, H: number): Rect {
  const screen = screenOf(W, H);
  const band = chipBand(H);
  const edge = screen === "laptop" ? 48 : slide.type === "pie" ? 22 : 24;
  const gap = screen === "laptop" ? 34 : slide.type === "pie" ? 22 : 30;
  const free: Rect = { left: edge, top: band.top + (screen === "landscape" ? 22 : 14), right: W - edge, bottom: band.bottom - (band.bottom < H ? 26 : edge) };
  for (const b of hudBlocks(hud)) {
    if (screen === "landscape" && slide.type === "bar-race") free.right = Math.min(free.right, b.rect.left - gap);
    else if (screen === "landscape") free.left = Math.max(free.left, b.rect.right + gap);
    else if (screen === "laptop" && slide.type === "pie") free.left = Math.max(free.left, b.rect.right + gap);
    else if (screen === "laptop" && !b.el.classList.contains("chart-hero")) free.right = Math.min(free.right, b.rect.left - gap);
    else if (b.rect.top > H / 2) free.bottom = Math.min(free.bottom, b.rect.top - gap);
    else free.top = Math.max(free.top, b.rect.bottom + gap);
  }
  return free;
}

function requiredArea(slide: ChartSlide, W: number, H: number) {
  const m = chartHudMargins(getViewportInfo(W, H, 1), chartHudLayoutFor(slide));
  const avail = { left: m.left * W, top: m.top * H, right: W * (1 - m.right), bottom: H * (1 - m.bottom) };
  const short = H < 460 || W < 460;
  const share = slide.type === "timeline" && short ? 0.34 : short ? 0.38 : 0.42;
  return { avail, need: Math.max(share * w(avail) * h(avail), 0.23 * W * H) * 1.08 };
}

function coverage(r: Rect, a: Rect) {
  return Math.max(0, Math.min(r.right, a.right) - Math.max(r.left, a.left)) * Math.max(0, Math.min(r.bottom, a.bottom) - Math.max(r.top, a.top));
}

function ray(camera: THREE.Camera, x: number, y: number): THREE.Vector3 {
  return new THREE.Vector3((x / window.innerWidth) * 2 - 1, 1 - (y / window.innerHeight) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
}

/** Pushes overlapping labels apart by sliding their anchors. */
function separate(labels: CSS2DObject[], chart: StagedChart, bounds: Rect, vertical: boolean) {
  const { camera, drawLabels } = chart;
  const H = window.innerHeight;
  drawLabels();
  const live = labels.filter((l) => l.element.isConnected && l.element.getBoundingClientRect().width > 1);
  const items = live.map((l) => {
    const r = l.element.getBoundingClientRect();
    return { l, x: r.left, y: r.top, w: r.width, h: r.height, x0: r.left, y0: r.top, fixed: l.element.classList.contains("chart-3d-label-category") && !vertical };
  });
  items.sort((a, b) => Number(b.fixed) - Number(a.fixed) || b.y - a.y);
  const placed: typeof items = [];
  const hit = (a: (typeof items)[0], b: (typeof items)[0]) => a.x < b.x + b.w + 3 && b.x < a.x + a.w + 3 && a.y < b.y + b.h + 2 && b.y < a.y + a.h + 2;
  for (const it of items) {
    for (let k = 0; k < 40; k++) {
      const other = placed.find((p) => hit(it, p));
      if (!other) break;
      if (it.fixed && other.fixed) it.y = other.y + other.h + 3;
      else if (vertical) it.y = other.y + other.h + 3;
      else it.y = other.y - it.h - 3;
    }
    it.x = THREE.MathUtils.clamp(it.x, bounds.left, Math.max(bounds.left, bounds.right - it.w));
    it.y = THREE.MathUtils.clamp(it.y, bounds.top, Math.max(bounds.top, bounds.bottom - it.h));
    placed.push(it);
  }
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const back = new THREE.Vector3();
  camera.matrixWorld.extractBasis(right, up, back);
  for (const it of items) {
    const dx = it.x - it.x0;
    const dy = it.y - it.y0;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    const p = it.l.getWorldPosition(new THREE.Vector3());
    const depth = -p.clone().sub(camera.position).dot(back);
    const m = (2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / H;
    p.addScaledVector(right, dx * m).addScaledVector(up, -dy * m);
    it.l.position.copy(it.l.parent!.worldToLocal(p));
  }
  drawLabels();
}

export interface StageHost {
  scene: THREE.Scene;
  /** Whether scenery stands between the camera and a point. */
  blocked(from: THREE.Vector3, to: THREE.Vector3): boolean;
  /** Whether a box of space is taken by scenery. */
  occupied(box: THREE.Box3): boolean;
  sceneryIssues(camera: THREE.PerspectiveCamera): string[];
}

interface Carrier {
  display?: StationDisplay;
  table?: Turntable;
}

export class AssemblyStage implements WorldStage {
  flyMs = 2400;
  panelScale = panelScale;
  panelLimits = panelLimits;
  placePanel = placePanel;
  host: StageHost | null = null;
  readonly carriers = new Map<number, Carrier>();
  private swatches: HTMLStyleElement | null = null;

  chartPoints(root: THREE.Object3D) {
    return chartPoints(root);
  }

  overflow(panel: HTMLElement) {
    return overflow(panel);
  }

  prepareChart(root: THREE.Group, slide: Parameters<WorldStage["prepareChart"]>[1]) {
    if (isChartSlide(slide)) prepareChart(root, slide);
  }

  reset() {
    for (const c of this.carriers.values()) {
      c.display?.group.removeFromParent();
      c.table?.group.removeFromParent();
    }
    this.carriers.clear();
  }

  /** The HUD is rebuilt while a race runs, so its per-slide styling lives in a style sheet. */
  private dressHud(hud: HTMLElement, slide: ChartSlide) {
    const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
    let colors: number[] = [];
    if (slide.type === "bar") colors = slide.series.map((s, i) => colorAt(i, s.color, SERIES[0]!, ASSEMBLY_LINE_CHART_PALETTE));
    if (slide.type === "bar-race") {
      const first = slide.frames[0]!.entries;
      colors = slide.frames.at(-1)!.entries.map((e) => {
        const i = first.findIndex((f) => f.label === e.label);
        return i < 0 ? SERIES[0]! : colorAt(i, first[i]!.color, SERIES[0]!, ASSEMBLY_LINE_CHART_PALETTE);
      });
    }
    if (!this.swatches) {
      this.swatches = document.createElement("style");
      document.head.appendChild(this.swatches);
    }
    this.swatches.textContent = colors.length
      ? colors.map((c, i) => `.chart-hud .chart-side-table tbody tr:nth-child(${i + 1}) td:first-child{--swatch:${hex(c)}}`).join("")
      : ".chart-hud .chart-side-table td:first-child::before{display:none}";
    document.documentElement.dataset.chart = slide.type;
    const hero = hud.querySelector(".chart-hero");
    if (hero) document.documentElement.style.setProperty("--race-top", `${Math.round(hero.getBoundingClientRect().bottom + 8)}px`);
  }

  fitChart(chart: StagedChart) {
    const { slide, hud, mount, root, camera, stop } = chart;
    if (!isChartSlide(slide) || !this.host) return;
    this.dressHud(hud, slide);
    const W = window.innerWidth;
    const H = window.innerHeight;
    const labels = labelsOf(root);
    for (const l of labels) {
      l.userData.home ??= l.position.clone();
      l.position.copy(l.userData.home as THREE.Vector3);
    }
    camera.updateMatrixWorld(true);
    let carrier = this.carriers.get(stop.index);
    if (!carrier) this.carriers.set(stop.index, (carrier = {}));
    const free = freeArea(hud, slide, W, H);
    if (slide.type === "pie") {
      carrier.table ??= new Turntable();
      this.host.scene.add(carrier.table.group);
      this.fitPie(chart, slide, free, carrier.table, labels);
    } else {
      carrier.display ??= new StationDisplay();
      this.host.scene.add(carrier.display.group);
      this.fitUpright(chart, slide, free, carrier.display, labels);
    }
    mount.updateMatrixWorld(true);
    chart.drawLabels();
  }

  private measure(chart: StagedChart, decor = true) {
    chart.mount.updateMatrixWorld(true);
    chart.drawLabels();
    const view = { width: window.innerWidth, height: window.innerHeight };
    const bars = projectPointsBounds(chartPoints(chart.root, decor), chart.camera, view);
    let all: Rect = bars;
    // What the engine measures coverage on.
    let counted: Rect = decor ? projectPointsBounds(chartPoints(chart.root), chart.camera, view) : bars;
    for (const l of chartLabels()) {
      all = union(all, l.rect);
      if (l.el.matches(".chart-3d-label-value, .chart-3d-label-category, .chart-3d-label-wrap, .chart-timeline-event, .chart-pie-label")) counted = union(counted, l.rect);
    }
    return { bars: bars as Rect, all, counted };
  }

  private fitUpright(chart: StagedChart, slide: ChartSlide, free: Rect, display: StationDisplay, labels: CSS2DObject[]) {
    const { mount, camera } = chart;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const screen = screenOf(W, H);
    const fit = fitFor(slide.type, screen);
    const { avail, need } = requiredArea(slide, W, H);
    const fwd = camera.getWorldDirection(new THREE.Vector3());
    const flat = new THREE.Vector3(fwd.x, 0, fwd.z).normalize();
    // Chart +z points away from the viewer. A few degrees of yaw shows the bars' depth.
    const yaw = slide.type === "bar-race" ? 0 : screen === "portrait" ? -0.06 : -0.12;
    mount.quaternion.setFromAxisAngle(UP, Math.atan2(flat.x, flat.z) + yaw);
    // A race board tilts square to the camera so every bar starts on the same vertical line.
    if (slide.type === "bar-race") {
      flat.copy(fwd);
      mount.quaternion.copy(camera.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(UP, Math.PI));
    }
    const depth = 8;
    const perPx = (2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / H;
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(flat, camera.position.clone().addScaledVector(flat, depth));
    const onPlane = (x: number, y: number) => {
      const d = ray(camera, THREE.MathUtils.clamp(x, -W, 2 * W), THREE.MathUtils.clamp(y, -H, 2 * H));
      return camera.position.clone().addScaledVector(d, plane.distanceToPoint(camera.position) / -d.dot(flat));
    };
    // Scale about the middle of the content, so growing the chart does not throw it off screen.
    const { root } = chart;
    mount.position.set(0, 0, 0);
    mount.scale.setScalar(1);
    root.position.set(0, 0, 0);
    mount.updateMatrixWorld(true);
    const local = new THREE.Box3().setFromPoints(chartPoints(root, true).map((p) => mount.worldToLocal(p)));
    if (local.isEmpty()) local.set(new THREE.Vector3(-4, 0, 0), new THREE.Vector3(4, 5, 0));
    root.position.copy(local.getCenter(new THREE.Vector3()).negate());
    const size = local.getSize(new THREE.Vector3());
    mount.position.copy(onPlane(cx(free), cy(free)));
    let sx = (perPx * Math.min(w(free), fit.maxW * W)) / Math.max(size.x, 0.5);
    let sy = (perPx * Math.min(h(free), fit.maxH * H)) / Math.max(size.y, 0.5);
    const shape = () => {
      const [lo, hi] = fit.stretch;
      if (sy > sx * hi) sy = sx * hi;
      if (sy < sx * lo) sx = sy / lo;
    };
    shape();
    const apply = () => mount.scale.set(sx, sy, Math.min(sx, sy) * 0.7);
    const place = (lo: number, hi: number, len: number, a: number) => (len >= hi - lo ? (lo + hi) / 2 : THREE.MathUtils.lerp(lo + len / 2, hi - len / 2, a));

    let maxW = fit.maxW * W;
    let maxH = fit.maxH * H;
    const race = slide.type === "bar-race" && screen !== "landscape";
    const shift = ({ bars, all }: { bars: Rect; all: Rect }) => {
      const tx = place(free.left, free.right, w(all), fit.ax);
      let ty = place(free.top, free.bottom, h(all), fit.ay);
      if (race) ty = THREE.MathUtils.clamp(H * 0.5 + h(bars) * 0.08 + cy(all) - cy(bars), free.top + h(all) / 2, Math.max(free.top + h(all) / 2, free.bottom - h(all) / 2));
      mount.position.add(onPlane(tx, ty).sub(onPlane(cx(all), cy(all))));
    };
    const solve = () => {
      for (let i = 0; i < 12; i++) {
        apply();
        const now = this.measure(chart);
        const { bars, all } = now;
        shift(now);
        const kw = Math.max(w(free) * 0.3, Math.min(w(free) - (w(all) - w(bars)), maxW)) / Math.max(w(bars), 1);
        const kh = Math.max(h(free) * 0.3, Math.min(h(free) - (h(all) - h(bars)), maxH)) / Math.max(h(bars), 1);
        sx *= THREE.MathUtils.clamp(kw, 0.6, 1.6);
        sy *= THREE.MathUtils.clamp(kh, 0.6, 1.6);
        shape();
      }
      apply();
      shift(this.measure(chart));
      return this.measure(chart);
    };
    let m = solve();
    for (let i = 0; i < 8 && coverage(m.counted, avail) < need; i++) {
      maxW *= 1.06;
      maxH *= 1.12;
      // Lean toward the part of the screen the engine counts.
      fit.ax = THREE.MathUtils.lerp(fit.ax, cx(avail) < cx(free) ? 0 : 1, 0.5);
      fit.ay = THREE.MathUtils.lerp(fit.ay, cy(avail) < cy(free) ? 0 : 1, 0.5);
      if (i > 1) fit.stretch = [Math.min(fit.stretch[0], 0.7), Math.max(fit.stretch[1], slide.type === "gauge" ? 1.25 : 2.6)];
      m = solve();
    }
    if (slide.type !== "bar-race") {
      // Leave room below for category names that have to drop a row.
      const before = m.all;
      separate(labels, chart, { ...free, bottom: free.bottom + H }, slide.type === "funnel" || (slide.type === "timeline" && W < 420));
      m = this.measure(chart);
      if (h(m.all) > h(before) + 2 && h(m.all) > h(free)) {
        for (const l of labels) l.position.copy(l.userData.home as THREE.Vector3);
        maxH = Math.min(maxH, h(m.bars)) - (h(m.all) - h(free));
        solve();
        separate(labels, chart, { ...free, bottom: free.bottom + H }, slide.type === "funnel" || (slide.type === "timeline" && W < 420));
        m = this.measure(chart);
      }
      if (m.all.bottom > free.bottom) {
        shift(m);
        m = this.measure(chart);
      }
    }

    const pad = screen === "laptop" ? 20 : 8;
    const box = { left: m.all.left - pad, right: m.all.right + pad, top: m.all.top - pad, bottom: m.all.bottom + pad };
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(mount.quaternion);
    const behind = new THREE.Plane().setFromNormalAndCoplanarPoint(back, mount.position.clone().addScaledVector(back, 0.5 * mount.scale.z + 0.1));
    const at = (x: number, y: number) => new THREE.Ray(camera.position.clone(), ray(camera, x, y)).intersectPlane(behind, new THREE.Vector3()) ?? mount.position.clone();
    const across = new THREE.Vector3(1, 0, 0).applyQuaternion(mount.quaternion);
    const corners = [box.left, box.right].flatMap((x) => [box.top, box.bottom].map((y) => at(x, y)));
    const us = corners.map((p) => p.dot(across));
    const rise = new THREE.Vector3(0, 1, 0).applyQuaternion(mount.quaternion);
    const vs = corners.map((p) => p.dot(rise));
    const width = Math.max(...us) - Math.min(...us);
    const height = Math.max(...vs) - Math.min(...vs);
    const c = at(cx(box), cy(box));
    c.addScaledVector(across, (Math.max(...us) + Math.min(...us)) / 2 - c.dot(across));
    c.addScaledVector(rise, (Math.max(...vs) + Math.min(...vs)) / 2 - c.dot(rise));

    // Scaling everything about the eye keeps the picture identical, so pick the depth where the screen stands clear.
    const eye = camera.position;
    const scaled = (p: THREE.Vector3, k: number) => p.clone().sub(eye).multiplyScalar(k).add(eye);
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(mount.quaternion);
    const clear = (k: number) => {
      const mid = scaled(c, k);
      if (mid.y - (height * k) / 2 < 0.35 || mid.y + (height * k) / 2 > 7.4) return false;
      const space = new THREE.Box3();
      for (const e of [-0.55, 0.55]) for (const d of [-0.6, 1.2]) space.expandByPoint(mid.clone().addScaledVector(side, e * width * k).addScaledVector(back, d * k));
      space.min.y = 0;
      space.max.y = mid.y + (height * k) / 2;
      if (space.min.x < -10.5 || space.max.x > 10.5 || space.min.z < -HALL_END + 1 || space.max.z > HALL_END - 1) return false;
      return !this.host!.occupied(space);
    };
    let k = 1;
    for (const tryK of [1.15, 1.05, 0.95, 0.85, 0.75, 0.65, 0.57, 0.5, 0.44, 0.38]) {
      k = tryK;
      if (clear(tryK)) break;
    }
    mount.position.copy(scaled(mount.position, k));
    mount.scale.multiplyScalar(k);
    const turn = mount.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(UP, Math.PI));
    display.fit(scaled(c, k), turn, width * k, height * k);
  }

  private fitPie(chart: StagedChart, slide: ChartSlide, free: Rect, table: Turntable, labels: CSS2DObject[]) {
    const { mount, camera, root } = chart;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const screen = screenOf(W, H);
    const fwd = camera.getWorldDirection(new THREE.Vector3());
    mount.quaternion.setFromAxisAngle(UP, Math.atan2(fwd.x, fwd.z));
    const pie = root.getObjectByName("pie-geometry")!;
    const level = 1.0;
    const plane = new THREE.Plane(UP, -level);
    const at = (x: number, y: number) => new THREE.Ray(camera.position.clone(), ray(camera, x, y)).intersectPlane(plane, new THREE.Vector3()) ?? camera.position.clone().add(fwd);
    const goal = { x: cx(free), y: cy(free) + (screen === "portrait" ? -H * 0.03 : 0) };
    const center = at(goal.x, goal.y);
    let s = 0.4;
    const put = () => {
      mount.scale.setScalar(s);
      mount.position.set(center.x, level - pie.position.y * s + 0.1 * s, center.z);
    };
    let ringGoal = (screen === "portrait" ? 0.478 : screen === "laptop" ? 0.44 : 0.4) * W;
    const solve = () => {
      for (let i = 0; i < 30; i++) {
        put();
        const { bars, all } = this.measure(chart, false);
        const tx = screen === "portrait" ? W / 2 : goal.x;
        const ox = screen === "portrait" ? cx(bars) : cx(all);
        center.add(at(tx, goal.y).sub(at(ox, cy(all))).multiplyScalar(0.7));
        const room = Math.min((w(free) - (w(all) - w(bars))) / w(bars), (h(free) - (h(all) - h(bars))) / h(bars));
        const k = screen === "portrait" ? ringGoal / w(bars) : Math.min(ringGoal / w(bars), room);
        s *= THREE.MathUtils.clamp(k, 0.8, 1.25) ** 0.7;
      }
      put();
    };
    solve();
    const { avail, need } = requiredArea(slide, W, H);
    for (let i = 0; i < 5 && screen !== "portrait" && coverage(this.measure(chart, false).counted, avail) < need; i++) {
      ringGoal *= 1.08;
      solve();
    }
    const edge = 18;
    separate(labels, chart, { left: Math.max(edge, free.left - 4), right: Math.min(W - edge, free.right + 4), top: free.top, bottom: free.bottom }, true);
    table.fit(new THREE.Vector3(center.x, level, center.z), 3.3 * s * 1.12);
  }

  chartClear(root: THREE.Object3D, camera: THREE.PerspectiveCamera) {
    if (!this.host) return true;
    const pts = chartPoints(root);
    const step = Math.max(1, Math.floor(pts.length / 24));
    for (let i = 0; i < pts.length; i += step) if (this.host.blocked(camera.position, pts[i]!)) return false;
    return true;
  }

  chartGround(root: THREE.Object3D) {
    const min = chartPoints(root, true).reduce((a, p) => Math.min(a, p.y), Infinity);
    return { minMeshWorldY: min, referenceY: 0, ok: min >= 0 };
  }

  inspect({ slide, panel, hud, root, camera }: Parameters<WorldStage["inspect"]>[0]): string[] {
    const out = [...(this.host?.sceneryIssues(camera) ?? [])];
    const fixed = chips();
    if (!isChartSlide(slide)) {
      const box = { name: "text panel", rect: panel.getBoundingClientRect() };
      return [...out, ...overflow(panel), ...collisions([box], fixed), ...offscreen([box], 4)];
    }
    const blocks = hudBlocks(hud);
    const labels = chartLabels();
    for (const b of blocks) out.push(...overflow(b.el));
    out.push(...pairs(blocks), ...pairs(labels), ...collisions([...blocks, ...labels], fixed), ...collisions(labels, blocks));
    out.push(...offscreen(labels, slide.type === "pie" ? 16 : 8), ...offscreen(blocks, 4));
    if (root) {
      const bars: Named = { name: "chart", rect: projectPointsBounds(chartPoints(root), camera, { width: window.innerWidth, height: window.innerHeight }) };
      out.push(...[...blocks, ...fixed].filter((b) => touches(bars.rect, b.rect)).map((b) => `chart overlaps ${b.name}`));
      if (!this.chartClear(root, camera)) out.push("scenery blocks the chart");
      if (!this.chartGround(root).ok) out.push("chart is below the floor");
    }
    return out;
  }
}
