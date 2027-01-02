import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { ChartSlide } from "../../src/schema/chart-slides.js";
import { ASSEMBLY_LINE_CHART_PALETTE, DEFAULT_CHART_PALETTE } from "../../src/engine/charts/chart-palette.js";
import { CHART_FLOOR_Y, CHART_PLOT_H, CHART_W, chartXSpan01, make3dLabel } from "../../src/engine/charts/chart-scene.js";

export const SERIES = ASSEMBLY_LINE_CHART_PALETTE.series;
const OFF_WHITE = 0xf1ede3;
/** Labels sit on the face of the chart that looks at the camera. */
const FRONT_Z = -0.3;

const materialsOf = (mesh: THREE.Mesh) => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.Material[];

export function baseColor(mesh: THREE.Mesh): number {
  const mats = materialsOf(mesh);
  const m = (mats[4] ?? mats[0]) as THREE.MeshStandardMaterial;
  return m.color?.getHex() ?? 0;
}

function isTeal(hex: number): boolean {
  const { h, s } = new THREE.Color(hex).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  return h * 360 > 140 && h * 360 < 208 && s > 0.15;
}

/** Painted enamel that keeps its colour whatever the hall's light does. */
function enamel(hex: number, shade = 1): THREE.MeshStandardMaterial {
  const c = new THREE.Color(hex).multiplyScalar(shade);
  return new THREE.MeshStandardMaterial({
    color: c.clone().multiplyScalar(0.3),
    emissive: c,
    emissiveIntensity: 0.8,
    roughness: 0.6,
    metalness: 0,
    envMapIntensity: 0.3,
    toneMapped: false,
  });
}

function repaint(mesh: THREE.Mesh, hex: number, shade = 1): void {
  const old = materialsOf(mesh);
  if (Array.isArray(mesh.material)) {
    const side = enamel(hex, shade);
    const edge = enamel(hex, shade * 0.62);
    const top = enamel(new THREE.Color(hex).lerp(new THREE.Color(0xffffff), 0.25).getHex(), shade);
    mesh.material = [edge, edge, top, side, side, side];
  } else {
    mesh.material = enamel(hex, shade);
  }
  mesh.userData.paint = hex;
  for (const m of new Set(old)) m.dispose();
}

function labelsOf(root: THREE.Object3D): CSS2DObject[] {
  const out: CSS2DObject[] = [];
  root.traverse((o) => {
    if (o instanceof CSS2DObject) out.push(o);
  });
  return out;
}

const isKind = (l: CSS2DObject, kind: string) => l.element.classList.contains(`chart-3d-label-${kind}`);

function drop(o: THREE.Object3D): void {
  o.traverse((c) => {
    if (c instanceof CSS2DObject) c.element.remove();
  });
  o.removeFromParent();
}

/** Moves a label to a fixed spot on the chart, so growing bars do not drag it along. */
function pin(root: THREE.Group, label: CSS2DObject, x: number, y: number, z = FRONT_Z, cx = 0.5, cy = 0): void {
  const index = label.parent?.userData.chartCategoryIndex;
  if (typeof index === "number" && label.parent !== root) label.userData.chartCategoryIndex = index;
  root.add(label);
  label.position.set(x, y, z);
  label.center.set(cx, cy);
}

function decor(mesh: THREE.Mesh): THREE.Mesh {
  mesh.userData.excludeBounds = true;
  return mesh;
}

function widen(mesh: THREE.Mesh, k: number): void {
  mesh.geometry.scale(k, 1, 1);
  mesh.geometry.computeBoundingBox();
  mesh.geometry.computeBoundingSphere();
}

function light(hex: number): boolean {
  const c = new THREE.Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.4;
}

/** Turns the engine's chart into one that reads on a station display. */
export function prepareChart(root: THREE.Group, slide: ChartSlide): void {
  const stage = root.getObjectByName("chart-stage");
  if (stage) drop(stage);
  const narrow = window.innerWidth < 420;

  // Colours the shared builders hard-code, and any teal an author asked for, move into this palette.
  const swap = new Map<number, number>();
  DEFAULT_CHART_PALETTE.series.forEach((c, i) => swap.set(c, SERIES[i % SERIES.length]!));
  for (const c of [0x94a3b8, 0x64748b, 0x475569, 0xe2e8f0]) swap.set(c, 0xc9c5bb);
  swap.set(0x3d4f66, 0x5d636c);
  let extra = 0;
  root.traverse((o) => {
    if (o instanceof THREE.Line) {
      (o.material as THREE.LineBasicMaterial).color.set(0xc9c5bb);
      return;
    }
    if (!(o instanceof THREE.Mesh)) return;
    if (o.material instanceof THREE.MeshBasicMaterial) {
      if (o.material.side === THREE.BackSide) o.material.color.set(0x15181d);
      return;
    }
    const hex = baseColor(o);
    if (hex === 0xffffff) return repaint(o, OFF_WHITE);
    let to = swap.get(hex) ?? hex;
    if (isTeal(to)) {
      to = SERIES[extra++ % SERIES.length]!;
      swap.set(hex, to);
    }
    const c = new THREE.Color(to);
    const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    if (lum < 0.1) to = c.lerp(new THREE.Color(0xffffff), 0.16).getHex();
    repaint(o, to);
  });

  const bars = root.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh);
  const labels = labelsOf(root);
  const under = CHART_FLOOR_Y - 0.22;
  const hang = (l: CSS2DObject, x: number, y = under) => pin(root, l, x, y, FRONT_Z, 0.5, 0);

  switch (slide.type) {
    case "bar": {
      const negative = slide.series.some((s) => s.values.some((v) => v < 0));
      const n = slide.categories.length;
      const k = slide.series.length;
      if (slide.variant !== "stacked" && !negative) {
        // Even groups, centred on their names.
        const xs = slide.categories.map((_, c) => bars[c]!.position.x);
        const slot = (CHART_W * (narrow ? 0.6 : 1)) / n;
        const pitch = (slot * 0.78) / k;
        const old = ((slot * 0.68) / k) * (narrow ? 0.82 : 1);
        bars.forEach((bar, i) => {
          const si = Math.floor(i / n);
          const c = i % n;
          bar.position.set(xs[c]! + ((k - 1) / 2 - si) * pitch, bar.position.y, 0);
          widen(bar, (pitch * 0.9) / old);
          for (const l of [...bar.children] as CSS2DObject[]) {
            if (isKind(l, "category")) hang(l, xs[c]!);
            else l.position.set(0, (bar.userData.barHeight as number) / 2 + 0.12, FRONT_Z);
          }
        });
      } else if (slide.variant === "stacked") {
        for (let c = 0; c < n; c++) {
          let base = CHART_FLOOR_Y;
          for (const bar of bars.slice(c * k, c * k + k)) {
            const bh = bar.userData.barHeight as number;
            bar.userData.growAnchorBaseline = base;
            bar.userData.growUp = true;
            bar.position.set(bar.position.x, base + bh / 2, 0);
            base += bh;
          }
        }
        if (!narrow) for (const bar of bars) widen(bar, Math.min(2.2, ((CHART_W / n) * 0.55) / 0.58));
        for (const l of labels) {
          if (l.parent === root) continue;
          const x = l.parent!.position.x;
          if (isKind(l, "category")) hang(l, x);
          else pin(root, l, x, CHART_FLOOR_Y + l.position.y, FRONT_Z, 0.5, 1);
        }
      }
      for (const l of labels) if (isKind(l, "axis")) pin(root, l, 0, under - 0.75);
      break;
    }
    case "comparison":
    case "table":
    case "process": {
      const n = Math.max(bars.length, 1);
      const span = CHART_W * (narrow ? 0.6 : 1);
      for (const l of labels) {
        const bar = l.parent as THREE.Mesh;
        if (isKind(l, "category")) hang(l, bar.position.x);
      }
      for (const bar of bars) {
        bar.geometry.computeBoundingBox();
        const w = bar.geometry.boundingBox!.max.x * 2;
        if (bar.userData.excludeBounds) continue;
        const want = slide.type === "process" ? (span / Math.max(n - 1, 1)) * 0.6 : (span / n) * 0.6;
        if (want > w) widen(bar, Math.min(want / w, 2.6));
      }
      if (slide.type === "process" && n > 1) {
        const rail = decor(new THREE.Mesh(new THREE.BoxGeometry(span, 0.16, 0.16), enamel(0xc9c5bb)));
        rail.position.set(0, CHART_FLOOR_Y + CHART_PLOT_H * 0.3, 0.3);
        root.add(rail);
      }
      break;
    }
    case "waterfall": {
      const n = slide.steps.length;
      const slot = (CHART_W * (narrow ? 0.6 : 1)) / n;
      const cols = bars.filter((b) => !b.userData.excludeBounds);
      for (const l of labels) {
        if (!isKind(l, "category")) continue;
        l.element.classList.add("chart-waterfall-category");
        hang(l, l.parent === root ? l.position.x : l.parent!.position.x);
      }
      for (const col of cols) widen(col, (slot * 0.52) / (narrow ? 0.48 : 0.62));
      break;
    }
    case "line-area": {
      const inset = narrow ? 0.2 : 0;
      let row = 0;
      let top = 0;
      for (const l of labels) if (isKind(l, "value")) top = Math.max(top, l.position.y);
      for (const m of bars) {
        if (m.geometry instanceof THREE.ExtrudeGeometry) {
          // A fill that fades toward the baseline.
          const hex = m.userData.paint as number;
          const geo = m.geometry;
          geo.computeBoundingBox();
          const { min, max } = geo.boundingBox!;
          const pos = geo.getAttribute("position");
          const col = new Float32Array(pos.count * 3);
          const hi = new THREE.Color(hex).multiplyScalar(0.6);
          const lo = new THREE.Color(hex).lerp(new THREE.Color(0x1c2027), 0.93);
          const c = new THREE.Color();
          for (let i = 0; i < pos.count; i++) c.lerpColors(lo, hi, ((pos.getY(i) - min.y) / (max.y - min.y)) ** 1.6).toArray(col, i * 3);
          geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
          (m.material as THREE.Material).dispose();
          m.material = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
          m.position.z = 0.02;
        } else if (m.geometry instanceof THREE.SphereGeometry) {
          m.position.z -= 0.16;
          m.scale.setScalar(1.25);
        } else if (m.geometry instanceof THREE.TubeGeometry) {
          if (m.userData.paint === OFF_WHITE && m.position.z === 0.05) drop(m);
          else {
            const p = m.geometry.parameters;
            m.geometry.dispose();
            m.geometry = new THREE.TubeGeometry(p.path, p.tubularSegments * 2, 0.09, 12, false);
          }
        }
      }
      const n = slide.labels.length;
      const named = labels.filter((l) => isKind(l, "category"));
      if (named.length < n && n <= 8) {
        for (let i = 1; i < n; i += 2) {
          const l = make3dLabel(slide.labels[i]!, "category", 7);
          l.userData.chartCategoryIndex = i;
          root.add(l);
          hang(l, chartXSpan01(i / (n - 1), inset));
        }
      }
      for (const l of labels) {
        if (isKind(l, "category")) hang(l, l.position.x);
        else if (isKind(l, "value")) l.position.set(l.position.x, l.position.y + 0.08, FRONT_Z);
        else if (slide.series.length === 1) drop(l);
        else {
          l.element.classList.add("chart-legend");
          l.element.style.setProperty("--swatch", `#${SERIES[row % SERIES.length]!.toString(16).padStart(6, "0")}`);
          pin(root, l, chartXSpan01(row / slide.series.length, inset), top + 0.9, FRONT_Z, 0, 1);
          row++;
        }
      }
      break;
    }
    case "funnel": {
      const half = Math.max(...bars.map((b) => (b.geometry.computeBoundingBox(), b.geometry.boundingBox!.max.x)));
      for (const l of labels) {
        if (narrow && !isKind(l, "value")) pin(root, l, 0, l.position.y, FRONT_Z - 0.2, 0.5, 0.5);
        else if (isKind(l, "value")) pin(root, l, -half - 0.2, l.position.y, FRONT_Z, 0, 0.5);
        else pin(root, l, half + 0.2, l.position.y, FRONT_Z, 1, 0.5);
      }
      break;
    }
    case "gauge": {
      const cy = CHART_FLOOR_Y + CHART_PLOT_H * 0.52;
      const R = 2.55;
      const sweep = Math.PI * 0.92;
      const t = THREE.MathUtils.clamp((slide.value - slide.min) / Math.max(slide.max - slide.min, 1), 0, 1);
      // Seen from the camera's side, the dial fills clockwise from the left.
      const start = (Math.PI - sweep) / 2;
      const [track, arc, hub, needle] = bars as [THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh];
      track.geometry.dispose();
      track.geometry = new THREE.TorusGeometry(R, 0.2, 16, 96, sweep);
      track.rotation.z = start;
      track.position.z = 0.1;
      arc.rotation.z = start;
      arc.position.z = -0.1;
      hub.position.z = -0.15;
      const a = start + sweep * t;
      needle.geometry.dispose();
      needle.geometry = new THREE.BoxGeometry(0.12, R * 0.8, 0.1).translate(0, R * 0.4, 0);
      needle.rotation.z = a - Math.PI / 2;
      needle.position.z = -0.2;
      // Tick marks round the dial and a readout plate under it.
      const tickMat = enamel(OFF_WHITE);
      for (let i = 0; i <= 10; i++) {
        const ang = start + (sweep * i) / 10;
        const tick = decor(new THREE.Mesh(new THREE.BoxGeometry(i % 5 ? 0.22 : 0.4, 0.06, 0.06), tickMat));
        tick.position.set(Math.cos(ang) * (R - 0.55), cy + Math.sin(ang) * (R - 0.55), -0.05);
        tick.rotation.z = ang;
        root.add(tick);
      }
      const plate = new THREE.Mesh(new RoundedBoxGeometry(R * 2.2, 0.14, 0.3, 2, 0.05), enamel(0x6f757e));
      plate.position.set(0, cy - 2.4, 0);
      root.add(plate);
      for (const l of labels) {
        if (isKind(l, "value")) {
          l.element.classList.add("chart-gauge-value");
          pin(root, l, 0, cy - 0.4);
        } else pin(root, l, 0, cy - 2.2, FRONT_Z, 0.5, 1);
      }
      const ends = [make3dLabel(String(slide.min), "axis", 6), make3dLabel(String(slide.max), "axis", 6)];
      pin(root, ends[0]!, Math.cos(start) * R, cy - 0.2);
      pin(root, ends[1]!, -Math.cos(start) * R, cy - 0.2);
      break;
    }
    case "timeline": {
      for (const c of [...root.children]) if (c instanceof THREE.Line) drop(c);
      const events = labels.filter((l) => l.element.classList.contains("chart-timeline-event"));
      const years = labels.filter((l) => l.element.classList.contains("chart-timeline-year"));
      const n = events.length;
      if (narrow) {
        const rowH = (CHART_PLOT_H * 0.96 - 0.1) / Math.max(n, 1);
        const yTop = CHART_FLOOR_Y + CHART_PLOT_H * 0.96;
        bars.forEach((b, i) => {
          if (i === 0) return void (b.position.x = 0);
          const e = Math.floor((i - 1) / 2);
          const y = yTop - (e + 0.5) * rowH;
          b.userData.growAnchorBaseline = y - (b.userData.barHeight as number) / 2;
          b.userData.growUp = true;
          b.position.set(0, y, 0);
          widen(b, i % 2 ? 2.4 : 1.8);
        });
        let yi = 0;
        events.forEach((l, i) => {
          const y = yTop - (i + 0.5) * rowH;
          if (slide.events[i]?.year) pin(root, years[yi++]!, 0.6, y, FRONT_Z, 1, 0.5);
          pin(root, l, -0.6, y, FRONT_Z, 0, 0.5);
        });
      } else {
        const axisY = CHART_FLOOR_Y + 0.34;
        const span = CHART_W * 0.98;
        const rail = decor(new THREE.Mesh(new THREE.BoxGeometry(span, 0.1, 0.1), enamel(0xc9c5bb)));
        rail.position.set(0, axisY, 0.05);
        root.add(rail);
        let yi = 0;
        events.forEach((l, i) => {
          const pillar = bars[i * 2]!;
          const orb = bars[i * 2 + 1]!;
          const x = pillar.position.x;
          const h = pillar.userData.barHeight as number;
          pillar.userData.growAnchorBaseline = axisY;
          pillar.userData.growUp = true;
          pillar.position.y = axisY + h / 2;
          orb.position.set(x, axisY + h + 0.1, -0.05);
          orb.geometry.dispose();
          orb.geometry = new THREE.CylinderGeometry(0.2, 0.2, 0.16, 28).rotateX(Math.PI / 2);
          orb.scale.setScalar(1);
          widen(pillar, 1.6);
          if (slide.events[i]?.year) pin(root, years[yi++]!, x, axisY - 0.3);
          pin(root, l, x, axisY + h + 0.6, FRONT_Z, 0.5, 1);
        });
      }
      break;
    }
    case "scatter": {
      const x0 = chartXSpan01(0, narrow ? 0.2 : 0) - 0.35;
      const x1 = -x0;
      const line = enamel(0x8d929a);
      const rule = (rw: number, rh: number, x: number, y: number) => {
        const r = new THREE.Mesh(new THREE.BoxGeometry(rw, rh, 0.04), line);
        r.position.set(x, y, 0.3);
        root.add(r);
      };
      rule(0.05, CHART_PLOT_H * 0.8, x0 + 0.4, CHART_FLOOR_Y + CHART_PLOT_H * 0.4);
      rule(x0 - x1 + 0.8, 0.05, 0, CHART_FLOOR_Y);
      for (const b of bars) if (Array.isArray(b.material)) b.visible = false;
      for (const l of labels) {
        l.position.z = FRONT_Z;
        const text = l.element.textContent;
        const tick = l.userData.chartNumericAxisIndex as number | undefined;
        if (isKind(l, "category")) l.center.set(0.5, 1);
        else if (tick !== undefined) {
          if (narrow && tick % 2) drop(l);
          else hang(l, l.position.x);
        } else if (text === slide.xLabel) pin(root, l, 0, under - (narrow ? 0.8 : 0.75));
        else if (text === slide.yLabel) pin(root, l, x0 + 0.4, CHART_FLOOR_Y + CHART_PLOT_H * 0.8 + 0.5, FRONT_Z, 0, 1);
        else pin(root, l, x0 + 0.5, l.position.y, FRONT_Z, 1, 0.5);
      }
      break;
    }
    case "bar-race": {
      for (const bar of bars) {
        for (const l of bar.children as CSS2DObject[]) {
          l.element.classList.add("race-label");
          if (isKind(l, "category") && light(bar.userData.paint as number)) l.element.classList.add("on-light");
          if (isKind(l, "value") && narrow) l.element.classList.add("race-out");
        }
      }
      break;
    }
    case "pie": {
      for (const l of labels) {
        const text = l.element.textContent ?? "";
        const cut = text.lastIndexOf(" ");
        if (narrow && cut > 0) {
          l.element.textContent = `${text.slice(0, cut)}\n${text.slice(cut + 1)}`;
          l.element.classList.add("chart-pie-stacked");
        }
      }
      break;
    }
  }
}

/** Meshes that make up the chart itself. */
export function chartMeshes(root: THREE.Object3D, withDecor = false): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverseVisible((o) => {
    if (o instanceof THREE.Mesh && (withDecor || !o.userData.excludeBounds)) out.push(o);
  });
  return out;
}

const outlines = new WeakMap<THREE.BufferGeometry, THREE.Vector3[]>();
const DIRECTIONS: THREE.Vector3[] = [];
for (let i = 0; i < 64; i++) {
  const y = 1 - (2 * (i + 0.5)) / 64;
  const r = Math.sqrt(1 - y * y);
  DIRECTIONS.push(new THREE.Vector3(Math.cos(i * 2.4) * r, y, Math.sin(i * 2.4) * r));
}
for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) DIRECTIONS.push(new THREE.Vector3(x, y, z));

/** The vertices that reach furthest in each of many directions. */
function outline(geo: THREE.BufferGeometry): THREE.Vector3[] {
  let pts = outlines.get(geo);
  if (pts) return pts;
  const pos = geo.getAttribute("position");
  const all = Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i));
  if (all.length <= 120) pts = all;
  else {
    const keep = new Set<THREE.Vector3>();
    for (const d of DIRECTIONS) {
      let best = all[0]!;
      let far = -Infinity;
      for (const p of all) {
        const v = p.dot(d);
        if (v > far) [far, best] = [v, p];
      }
      keep.add(best);
    }
    pts = [...keep];
  }
  outlines.set(geo, pts);
  return pts;
}

/** A thinned set of the chart's vertices in world space. */
export function chartPoints(root: THREE.Object3D, withDecor = false): THREE.Vector3[] {
  root.updateWorldMatrix(true, true);
  const out: THREE.Vector3[] = [];
  for (const mesh of chartMeshes(root, withDecor)) {
    for (const p of outline(mesh.geometry)) out.push(p.clone().applyMatrix4(mesh.matrixWorld));
  }
  return out;
}

export { labelsOf };
