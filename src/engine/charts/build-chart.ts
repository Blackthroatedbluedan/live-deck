import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { ChartSlide } from "../../schema/chart-slides.js";
import {
  chartMeshPaletteOpts,
  resolveChartPalette,
  type WorldChartPalette,
} from "./chart-palette.js";
import { colorAt, easeOut } from "./theme.js";
import type { ChartBuildResult } from "./types.js";
import { buildBarRace } from "./bar-race.js";
import { buildTimelineChart } from "./timeline-layout.js";
import {
  CHART_FLOOR_Y,
  CHART_PLOT_H,
  CHART_W,
  attachCategoryLabel,
  attachValueLabel,
  chartSideMargin01,
  chartSlotX,
  chartXSpan01,
  createChartStage,
  make3dLabel,
  makeBarMesh,
  makeSolidMesh,
  tagCategoryIndex,
  tagNumericAxisIndex,
} from "./chart-scene.js";
import { formatNumberFromValues } from "./chart-number-format.js";
import { isShortWideViewport } from "../viewport.js";

const CHART_D = 0.48;
const PLOT = CHART_PLOT_H;
/** Height of a pie slice's top face above the pie mount: extrusion depth plus bevel. */
const PIE_TOP_Y = 0.6;

function waterfallPhoneCategoryLabel(text: string): string {
  const space = text.indexOf(" ");
  if (space <= 0) return text;
  return `${text.slice(0, space)}\n${text.slice(space + 1)}`;
}

function makeFunnelSlab(
  topW: number,
  botW: number,
  h: number,
  depth: number,
  color: number,
  palette?: WorldChartPalette,
): THREE.Mesh {
  const hh = h / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-topW / 2, hh);
  shape.lineTo(topW / 2, hh);
  shape.lineTo(botW / 2, -hh);
  shape.lineTo(-botW / 2, -hh);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.035,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depth / 2);
  return makeSolidMesh(geo, color, { chartBar: true, palette });
}

function disposeGroup(g: THREE.Group) {
  g.traverse((o) => {
    if (o instanceof CSS2DObject) {
      o.element.remove();
      return;
    }
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      const mats = o.material;
      if (Array.isArray(mats)) mats.forEach((m) => m.dispose());
      else mats.dispose();
    }
  });
}

function boundsOf(root: THREE.Object3D): THREE.Box3 {
  return new THREE.Box3().setFromObject(root);
}

/** White line with a dark edge. Scene lines are always 1px wide, so this is a pair of thin tubes. */
function makeBoldLeader(from: THREE.Vector3, to: THREE.Vector3): THREE.Group {
  const group = new THREE.Group();
  const length = from.distanceTo(to);
  const tube = (radius: number, color: number, side: THREE.Side) => {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, length, 10),
      new THREE.MeshBasicMaterial({ color, side, toneMapped: false }),
    );
    mesh.userData.excludeBounds = true;
    group.add(mesh);
  };
  tube(0.026, 0xffffff, THREE.FrontSide);
  tube(0.044, 0x0b1a14, THREE.BackSide);
  const dot = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
  );
  dot.userData.excludeBounds = true;
  dot.position.y = -length / 2;
  group.add(dot);
  group.position.lerpVectors(from, to, 0.5);
  group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  return group;
}

/**
 * Phone pie label anchors in ring radii, on the chart plan. A label is too wide to sit beside the
 * ring on a phone, so the side anchors are diagonal, where the ring curves away.
 */
const PIE_LABEL_SLOTS = [
  { x: 0, z: -1.5 },
  { x: 0, z: 1.5 },
  { x: 1.25, z: -1.2 },
  { x: -1.25, z: -1.2 },
  { x: 1.25, z: 1.2 },
  { x: -1.25, z: 1.2 },
] as const;

/** Gives each slice its own anchor, choosing the assignment that points best at the slices. */
function assignPieLabelSlots(mids: readonly number[]): number[] {
  const facing = (mid: number, slot: number) => {
    const s = PIE_LABEL_SLOTS[slot]!;
    return (Math.cos(mid) * s.x - Math.sin(mid) * s.z) / Math.hypot(s.x, s.z);
  };
  let best: number[] = [];
  let bestScore = -Infinity;
  const visit = (chosen: number[], score: number) => {
    if (chosen.length === Math.min(mids.length, PIE_LABEL_SLOTS.length)) {
      if (score > bestScore) {
        bestScore = score;
        best = chosen;
      }
      return;
    }
    for (let slot = 0; slot < PIE_LABEL_SLOTS.length; slot++) {
      if (!chosen.includes(slot)) visit([...chosen, slot], score + facing(mids[chosen.length]!, slot));
    }
  };
  visit([], 0);
  return mids.map((_, i) => best[i % PIE_LABEL_SLOTS.length]!);
}

export function buildChart3D(
  slide: ChartSlide,
  accent: number,
  testMode: boolean,
  viewport?: { width: number; height: number },
  palette?: WorldChartPalette,
  /** Keeps pie labels close to the ring, for framings where the ring itself is large. */
  compactPieLabels = false,
): ChartBuildResult {
  const chartPal = resolveChartPalette(palette);
  const wf = chartPal.waterfall!;
  const meshPal = chartMeshPaletteOpts(palette);
  if (slide.type === "bar-race") {
    return buildBarRace(slide, accent, testMode, viewport, chartPal);
  }

  const root = new THREE.Group();
  root.name = "chart-root";
  root.add(
    createChartStage(accent, {
      backdropOpacity: slide.type === "scatter" ? 0.97 : 0.9,
    }),
  );

  const animMeshes: { mesh: THREE.Mesh; target: number; axis: "y" | "z" | "s" }[] = [];
  const xInset = chartSideMargin01(viewport?.width ?? 1440);
  const narrow = (viewport?.width ?? 1440) < 420;

  const growBar = (
    mesh: THREE.Mesh,
    axis: "y" | "z" = "y",
    anchor?: { base: number; down?: boolean; up?: boolean },
  ) => {
    if (axis === "y") {
      mesh.scale.y = 0.001;
      if (anchor) {
        mesh.userData.growAnchorBaseline = anchor.base;
        mesh.userData.growDown = anchor.down;
        mesh.userData.growUp = anchor.up;
        const h = mesh.userData.barHeight as number;
        if (anchor.down) mesh.position.y = anchor.base - (h * mesh.scale.y) / 2;
        else if (anchor.up) mesh.position.y = anchor.base + (h * mesh.scale.y) / 2;
      }
      animMeshes.push({ mesh, target: 1, axis: "y" });
    } else if (axis === "z") {
      mesh.scale.z = 0.001;
      animMeshes.push({ mesh, target: 1, axis: "z" });
    }
  };

  switch (slide.type) {
    case "table": {
      const numeric = slide.headers
        .map((h, c) => {
          const nums = slide.rows
            .map((row) => (typeof row[c] === "number" ? (row[c] as number) : Number.NaN))
            .filter((n) => !Number.isNaN(n));
          return { h, c, nums };
        })
        .filter((col) => col.nums.length > 0);
      const n = numeric.length || 1;
      const usedW = CHART_W * (1 - 2 * xInset);
      const cw = usedW / n;
      numeric.forEach((col, i) => {
        const avg = col.nums.reduce((a, b) => a + b, 0) / col.nums.length;
        const barH = 0.45 + Math.min(PLOT * 0.72, (Math.abs(avg) / 40) * (PLOT * 0.55));
        const mesh = makeBarMesh(cw * 0.72, barH, CHART_D, colorAt(i, undefined, accent, chartPal));
        mesh.position.x = chartSlotX(i, n, xInset);
        root.add(mesh);
        tagCategoryIndex(mesh, i);
        growBar(mesh);
        attachValueLabel(mesh, avg.toFixed(1));
        attachCategoryLabel(mesh, col.h, CHART_D);
      });
      break;
    }

    case "timeline": {
      const vw = viewport?.width ?? 1440;
      const vh = viewport?.height ?? 900;
      buildTimelineChart(
        root,
        slide,
        accent,
        { w: vw, h: vh, portrait: vw < 420 },
        growBar,
        vh,
      );
      break;
    }

    case "process": {
      const n = slide.steps.length;
      slide.steps.forEach((st, i) => {
        const x = chartXSpan01(i / Math.max(n - 1, 1), xInset);
        const h = PLOT * (0.5 + (i % 2) * 0.12);
        const mesh = makeBarMesh(0.65, h, CHART_D, colorAt(i, undefined, accent, chartPal));
        mesh.position.x = x;
        mesh.position.z = 0;
        root.add(mesh);
        tagCategoryIndex(mesh, i);
        growBar(mesh);
        attachValueLabel(mesh, String(i + 1), 0.12);
        attachCategoryLabel(mesh, st.title, CHART_D);
        for (const ch of mesh.children) {
          if (ch instanceof CSS2DObject && ch.element.classList.contains("chart-3d-label-category")) {
            ch.element.classList.add("chart-3d-label-wrap");
          }
        }
      });
      break;
    }

    case "comparison": {
      const values = slide.items.map((i) => i.value);
      const hasNegative = values.some((v) => v < 0);
      const n = slide.items.length;
      const plotSpan = CHART_W * (1 - 2 * xInset);
      const cmpBarW = narrow ? (plotSpan / n) * 0.7 : 0.52;
      const maxPos = Math.max(...values.map((v) => (v > 0 ? v : 0)), 0.001);
      const maxNeg = Math.max(...values.map((v) => (v < 0 ? -v : 0)), 0.001);
      const baseline = CHART_FLOOR_Y + PLOT * (hasNegative ? 0.4 : 0);
      const posSpan = PLOT * (hasNegative ? 0.34 : 0.78);
      const negSpan = PLOT * 0.28;
      if (hasNegative) {
        const baseLine = makeBarMesh(plotSpan * 0.98, 0.06, 0.12, 0x94a3b8);
        baseLine.position.set(0, baseline, 0.02);
        baseLine.userData.excludeBounds = true;
        root.add(baseLine);
      }
      slide.items.forEach((it, i) => {
        const v = it.value;
        let h: number;
        let cy: number;
        if (hasNegative) {
          if (v >= 0) {
            h = (v / maxPos) * posSpan;
            cy = baseline + h / 2;
          } else {
            h = (-v / maxNeg) * negSpan;
            cy = baseline - h / 2;
          }
          h = Math.max(h, 0.08);
        } else {
          const max = Math.max(...values.map(Math.abs), 1);
          h = (Math.abs(v) / max) * posSpan;
          cy = CHART_FLOOR_Y + h / 2;
        }
        const x = chartSlotX(i, n, xInset);
        const mesh = makeBarMesh(cmpBarW, h, CHART_D, colorAt(i, undefined, accent, chartPal), {
          flatBottom: hasNegative && v < 0,
        });
        mesh.position.set(x, hasNegative ? baseline : cy, 0);
        root.add(mesh);
        tagCategoryIndex(mesh, i);
        if (hasNegative && v < 0) {
          growBar(mesh, "y", { base: baseline, down: true });
        } else if (hasNegative && v >= 0) {
          growBar(mesh, "y", { base: baseline, up: true });
        } else {
          growBar(mesh);
        }
        attachValueLabel(mesh, formatNumberFromValues(v, values));
        attachCategoryLabel(mesh, it.label, CHART_D);
      });
      break;
    }

    case "bar": {
      const cats = slide.categories.length;
      const series = slide.series;
      const max = Math.max(...series.flatMap((s) => s.values.map(Math.abs)), 1);
      const maxStackTotal = Math.max(
        ...slide.categories.map((_cat, c) =>
          series.reduce((a, s) => a + Math.abs(s.values[c] ?? 0), 0),
        ),
        1,
      );
      if (slide.variant === "stacked") {
        const plotSpan = CHART_W * (1 - 2 * xInset);
        const stackBarW = narrow ? (plotSpan / cats) * 0.62 : 0.58;
        slide.categories.forEach((cat, c) => {
          let stack = 0;
          const x = chartSlotX(c, cats, xInset);
          series.forEach((s, si) => {
            const v = s.values[c] ?? 0;
            const h = (Math.abs(v) / maxStackTotal) * (PLOT * 0.8);
            const mesh = makeBarMesh(stackBarW, h, CHART_D, colorAt(si, s.color, accent, chartPal), {
              flatBottom: stack === 0 && si === 0,
            });
            mesh.position.set(x, CHART_FLOOR_Y + stack + h / 2 + (stack === 0 && si === 0 ? 0.02 : 0), si * 0.028);
            stack += h;
            root.add(mesh);
            growBar(mesh);
          });
          const anchor = new THREE.Object3D();
          anchor.position.set(x, CHART_FLOOR_Y, 0);
          tagCategoryIndex(anchor, c);
          root.add(anchor);
          const catLb = make3dLabel(cat, "category", 8);
          catLb.position.set(0, -0.18, CHART_D / 2 + 0.08);
          anchor.add(catLb);
          const total = series.reduce((a, s) => a + (s.values[c] ?? 0), 0);
          const top = make3dLabel(String(total), "value", 9);
          top.position.set(0, stack + 0.14, 0);
          anchor.add(top);
        });
      } else {
        const allVals = series.flatMap((s) => s.values);
        const hasNegative = allVals.some((v) => v < 0);
        const plotSpan = CHART_W * (1 - 2 * xInset);
        const groupW = plotSpan / cats;
        const maxPos = Math.max(...allVals.map((v) => (v > 0 ? v : 0)), 0.001);
        const maxNeg = Math.max(...allVals.map((v) => (v < 0 ? -v : 0)), 0.001);
        const baseline = CHART_FLOOR_Y + PLOT * (narrow ? 0.44 : 0.38);
        const posSpan = PLOT * (narrow ? 0.26 : 0.36);
        const negSpan = PLOT * (narrow ? 0.16 : 0.32);
        if (hasNegative) {
          const baseLine = makeBarMesh(plotSpan * 0.96, 0.06, 0.12, 0x94a3b8);
          baseLine.position.set(0, baseline, 0.02);
          baseLine.userData.excludeBounds = true;
          root.add(baseLine);
        }
        series.forEach((s, si) => {
          slide.categories.forEach((cat, c) => {
            const v = s.values[c] ?? 0;
            const x =
              chartSlotX(c, cats, xInset) -
              groupW / 2 +
              ((si + 0.5) / series.length) * groupW * 0.88;
            const w = ((groupW * 0.68) / series.length) * (narrow ? 0.82 : 1);
            let h: number;
            let cy: number;
            if (hasNegative) {
              if (v >= 0) {
                h = (v / maxPos) * posSpan;
                cy = baseline + h / 2;
              } else {
                h = (-v / maxNeg) * negSpan;
                cy = baseline - h / 2;
              }
              h = Math.max(h, 0.12);
            } else {
              h = (v / max) * (PLOT * 0.78);
              cy = CHART_FLOOR_Y + h / 2;
            }
            const barColor =
              hasNegative && v < 0 ? wf.down : colorAt(si, s.color, accent, chartPal);
            const mesh = makeBarMesh(w, h, CHART_D * 0.9, barColor, {
              flatBottom: hasNegative && v < 0,
              ...meshPal,
            });
            mesh.position.set(x, hasNegative ? baseline : cy, si * 0.06);
            mesh.renderOrder = 12;
            root.add(mesh);
            if (si === 0) tagCategoryIndex(mesh, c);
            if (hasNegative && v < 0) {
              growBar(mesh, "y", { base: baseline, down: true });
            } else if (hasNegative && v >= 0) {
              growBar(mesh, "y", { base: baseline, up: true });
            } else {
              growBar(mesh);
            }
            attachValueLabel(mesh, formatNumberFromValues(v, allVals), 0.1 + si * 0.2);
            if (si === 0 && !hasNegative) {
              attachCategoryLabel(mesh, cat, CHART_D * 0.9);
            }
          });
        });
        if (hasNegative) {
          slide.categories.forEach((cat, c) => {
            const catLb = make3dLabel(cat, "category", 8);
            catLb.position.set(
              chartSlotX(c, cats, xInset),
              chartPal.clearLabels ? baseline - negSpan - 0.28 : baseline - 0.24,
              chartPal.clearLabels ? -CHART_D / 2 : CHART_D / 2 + 0.1,
            );
            root.add(catLb);
            tagCategoryIndex(catLb, c);
          });
        }
      }
      if (slide.xLabel) {
        const ax = make3dLabel(slide.xLabel, "axis", 9);
        ax.position.set(0, CHART_FLOOR_Y - 0.42, 0);
        root.add(ax);
      }
      break;
    }

    case "line-area": {
      const n = slide.labels.length;
      const max = Math.max(...slide.series.flatMap((s) => s.values), 1);
      const several = slide.series.length > 1;
      // The viewer is on the -z side: larger series stand at the back so their fill hides nothing.
      const mean = (values: number[]) => values.reduce((a, v) => a + v, 0) / Math.max(values.length, 1);
      const backToFront = [...slide.series].sort((a, b) => mean(b.values) - mean(a.values));
      slide.series.forEach((s, si) => {
        const depth = backToFront.indexOf(s) * -0.24;
        const pts: THREE.Vector3[] = [];
        s.values.forEach((v, i) => {
          const x = chartXSpan01(i / Math.max(n - 1, 1), xInset);
          const y = CHART_FLOOR_Y + (v / max) * (PLOT * 0.78) + 0.12;
          pts.push(new THREE.Vector3(x, y, depth));
        });
        const curve = new THREE.CatmullRomCurve3(pts);
        const color = colorAt(si, s.color, accent, chartPal);
        const tube = makeSolidMesh(
          new THREE.TubeGeometry(curve, n * 5, 0.065, 12, false),
          color,
          { chartBar: true, ...meshPal },
        );
        root.add(tube);
        const crest = makeSolidMesh(
          new THREE.TubeGeometry(curve, n * 5, 0.028, 8, false),
          0xffffff,
          { chartBar: true, ...meshPal },
        );
        crest.position.z = 0.05;
        root.add(crest);
        s.values.forEach((v, i) => {
          const p = pts[i]!;
          const dot = makeSolidMesh(new THREE.SphereGeometry(0.1, 14, 14), color, { chartBar: true, ...meshPal });
          dot.position.set(p.x, p.y, p.z + 0.12);
          root.add(dot);
          const vLabel = make3dLabel(String(v), "value", 8);
          vLabel.position.set(p.x, p.y + 0.2, p.z + 0.14);
          root.add(vLabel);
        });
        if (slide.fill) {
          const shape = new THREE.Shape();
          shape.moveTo(pts[0]!.x, pts[0]!.y);
          pts.forEach((p) => shape.lineTo(p.x, p.y));
          shape.lineTo(pts[pts.length - 1]!.x, CHART_FLOOR_Y);
          shape.lineTo(pts[0]!.x, CHART_FLOOR_Y);
          const fill = makeSolidMesh(
            new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false }),
            color,
            { chartBar: true, ...meshPal },
          );
          fill.position.z = depth - 0.05;
          root.add(fill);
        }
        const leg = make3dLabel(s.name, "axis", 7);
        const legendY = CHART_FLOOR_Y + PLOT * (0.76 - si * 0.11);
        leg.position.set(chartXSpan01(0.06, xInset), legendY, 0);
        if (several) {
          leg.center.set(0, 0.5);
          const key = makeSolidMesh(new THREE.SphereGeometry(0.11, 14, 14), color, { chartBar: true, ...meshPal });
          key.position.set(chartXSpan01(0.02, xInset), legendY, 0);
          root.add(key);
        }
        root.add(leg);
      });
      const sixShort = chartPal.clearLabels && n === 6 && slide.labels.every((label) => label.length <= 4);
      const crowded = n > 5 && !sixShort;
      slide.labels.forEach((lb, i) => {
        if (i % 2 !== 0 && crowded) return;
        const x = chartXSpan01(i / Math.max(n - 1, 1), xInset);
        const cat = make3dLabel(lb, "category", 7);
        cat.position.set(x, CHART_FLOOR_Y - 0.2, 0);
        root.add(cat);
        tagCategoryIndex(cat, i);
      });
      break;
    }

    case "pie": {
      const slices = slide.slices;
      const total = slices.reduce((a, s) => a + Math.abs(s.value), 0) || 1;
      const phonePie = narrow;
      const R = PLOT * (phonePie ? 0.66 : 0.64);
      const inner = slide.donut ? R * (phonePie ? 0.42 : 0.44) : 0;
      const pieY = CHART_FLOOR_Y + PLOT * (phonePie ? 0.5 : 0.52);
      const bold = chartPal.boldPieLeaders === true;
      const lineMat = new THREE.LineBasicMaterial({
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0.88,
      });
      const sweeps = slices.map((sl) => (Math.abs(sl.value) / total) * Math.PI * 2);
      const sweepSum = sweeps.reduce((a, b) => a + b, 0);
      sweeps[sweeps.length - 1]! += Math.PI * 2 - sweepSum;

      const pieMount = new THREE.Group();
      pieMount.name = "pie-geometry";
      pieMount.position.set(0, pieY, 0);
      root.add(pieMount);

      let maxIdx = 0;
      let maxVal = 0;
      slices.forEach((sl, i) => {
        if (sl.value > maxVal) {
          maxVal = sl.value;
          maxIdx = i;
        }
      });

      // Laying the slices flat maps shape +y to chart -z, so plan directions negate the sine.
      let midAng = 0;
      const phoneSlots = phonePie
        ? assignPieLabelSlots(
            sweeps.map((sweep) => {
              const mid = midAng + sweep / 2;
              midAng += sweep;
              return mid;
            }),
          )
        : [];

      let ang = 0;
      slices.forEach((sl, i) => {
        const sweep = sweeps[i]!;
        const shape = new THREE.Shape();
        const a0 = ang;
        const a1 = ang + sweep;
        if (inner > 0) {
          shape.moveTo(Math.cos(a0) * inner, Math.sin(a0) * inner);
          shape.lineTo(Math.cos(a0) * R, Math.sin(a0) * R);
          shape.absarc(0, 0, R, a0, a1, false);
          shape.lineTo(Math.cos(a1) * inner, Math.sin(a1) * inner);
          shape.absarc(0, 0, inner, a1, a0, true);
        } else {
          shape.absarc(0, 0, R, a0, a1, false);
          shape.lineTo(0, 0);
        }
        const ext = new THREE.ExtrudeGeometry(shape, {
          depth: 0.52,
          bevelEnabled: true,
          bevelThickness: 0.08,
          bevelSize: 0.05,
          bevelSegments: 2,
        });
        const mid = ang + sweep / 2;
        const explode = i === maxIdx ? (phonePie ? 0.08 : 0.22) : 0;
        const ox = Math.cos(mid) * explode;
        const oz = -Math.sin(mid) * explode;

        const mesh = makeSolidMesh(ext, colorAt(i, sl.color, accent, chartPal), {
          chartBar: true,
          ...meshPal,
        });
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(ox, 0, oz);
        mesh.scale.z = 0.001;
        mesh.userData.pieSlice = i;
        animMeshes.push({ mesh, target: 1, axis: "z" });
        pieMount.add(mesh);

        const pct = Math.round((Math.abs(sl.value) / total) * 100);
        const innerR = R * (bold ? 0.86 : 0.96);
        const sx = ox + Math.cos(mid) * innerR;
        const sz = oz - Math.sin(mid) * innerR;
        let lx: number;
        let lz: number;
        if (phonePie) {
          const slot = PIE_LABEL_SLOTS[phoneSlots[i]!]!;
          // The near labels look furthest apart, and there they sit below the ring, so they can come in under it.
          const near = chartPal.clearLabels && slot.z < 0;
          lx = ox + slot.x * (near ? 0.88 : 1) * R;
          // Bold leaders need some length above and below the ring, or the label hides them.
          const slotZ = bold && slot.x === 0 ? slot.z + Math.sign(slot.z) * 0.4 : slot.z;
          lz = oz + slotZ * R;
        } else {
          // The ring's front wall drops down the screen, so front labels go further out to land on grass.
          const boldReach = 0.5 + 0.55 * Math.max(0, Math.sin(mid));
          const outerR = R + (bold ? boldReach : (compactPieLabels ? 1.05 : 1.75) + (i % 2) * 0.16);
          lx = ox + Math.cos(mid) * outerR;
          lz = oz - Math.sin(mid) * outerR;
        }
        const from = new THREE.Vector3(sx, bold ? PIE_TOP_Y + 0.06 : 0.1, sz);
        const to = new THREE.Vector3(lx, bold ? PIE_TOP_Y + 0.05 : 0.14, lz);
        const leader = new THREE.Line(new THREE.BufferGeometry().setFromPoints([from, to]), lineMat);
        if (bold) leader.add(makeBoldLeader(from, to));
        leader.userData.excludeBounds = true;
        leader.userData.pieLeader = i;
        pieMount.add(leader);
        const lb = make3dLabel(`${sl.label} ${pct}%`, "category", 9);
        lb.element.classList.add("chart-pie-label");
        lb.center.set(0.5, 0.5);
        if (bold) {
          // Hang the label off the end of its leader by the nearest edge, so the line never crosses it.
          // Screen right is chart -x and screen down is chart -z.
          const reach = Math.hypot(lx - ox, lz - oz);
          const toward = (v: number) => 0.5 + 0.5 * THREE.MathUtils.clamp((v / reach) * 1.5, -1, 1);
          lb.center.set(phonePie ? 0.5 : toward(lx - ox), toward(lz - oz));
          lb.position.copy(to);
        } else {
          const labelPush = phonePie ? 0.06 : 0.34;
          lb.position.set(
            lx + Math.cos(mid) * labelPush,
            0.22,
            lz - Math.sin(mid) * labelPush,
          );
        }
        pieMount.add(lb);

        ang += sweep;
      });
      break;
    }

    case "waterfall": {
      // Names hang below the bars when labels must stay clear of them.
      const nameAnchor = chartPal.clearLabels ? 0 : 1;
      const nameZ = chartPal.clearLabels ? -CHART_D / 2 : 0;
      const steps = slide.steps;
      const n = steps.length;
      const barW = narrow ? 0.48 : 0.62;
      const wfInset = narrow ? Math.max(xInset, 0.2) : xInset;
      let running = steps[0]?.subtotal ? steps[0]!.value : 0;
      let endTotal = running;
      steps.forEach((st, i) => {
        if (i > 0 && !(i === n - 1 && st.subtotal)) endTotal += st.value;
      });
      const scaleMax = Math.max(endTotal, running, 1);
      const scaleH = PLOT * 0.72;
      let prevX = 0;

      const addConnector = (x0: number, x1: number, y: number) => {
        const w = Math.abs(x1 - x0);
        const c = makeBarMesh(w, 0.05, 0.1, 0x94a3b8, meshPal);
        c.position.set((x0 + x1) / 2, y, 0.05);
        c.userData.excludeBounds = true;
        root.add(c);
      };

      steps.forEach((st, i) => {
        const x = chartSlotX(i, n, wfInset);
        if (i === 0 && st.subtotal) {
          const h = (running / scaleMax) * scaleH;
          const mesh = makeBarMesh(barW, h, CHART_D, wf.subtotal, meshPal);
          mesh.position.x = x;
          mesh.userData.waterfallSubtotal = true;
          root.add(mesh);
          tagCategoryIndex(mesh, i);
          growBar(mesh);
          attachValueLabel(mesh, String(Math.round(running)));
          if (narrow || chartPal.clearLabels) {
            const wl = make3dLabel(narrow ? waterfallPhoneCategoryLabel(st.label) : st.label, "category", 8);
            wl.element.classList.add("chart-3d-label-wrap", "chart-waterfall-category");
            wl.center.set(0.5, nameAnchor);
            wl.position.set(x, chartPal.clearLabels ? CHART_FLOOR_Y - 0.14 : CHART_FLOOR_Y - 0.56, nameZ);
            root.add(wl);
          } else attachCategoryLabel(mesh, st.label, CHART_D);
          prevX = x;
        } else if (i === n - 1 && st.subtotal) {
          addConnector(prevX, x, CHART_FLOOR_Y + (running / scaleMax) * scaleH);
          const h = (running / scaleMax) * scaleH;
          const mesh = makeBarMesh(barW, h, CHART_D, wf.close ?? wf.subtotal, meshPal);
          mesh.position.x = x;
          mesh.userData.waterfallSubtotal = true;
          root.add(mesh);
          tagCategoryIndex(mesh, i);
          growBar(mesh);
          attachValueLabel(mesh, String(Math.round(running)));
          if (narrow || chartPal.clearLabels) {
            const wl = make3dLabel(narrow ? waterfallPhoneCategoryLabel(st.label) : st.label, "category", 8);
            wl.element.classList.add("chart-3d-label-wrap", "chart-waterfall-category");
            wl.center.set(0.5, nameAnchor);
            wl.position.set(x, chartPal.clearLabels ? CHART_FLOOR_Y - 0.14 : CHART_FLOOR_Y - 0.56, nameZ);
            root.add(wl);
          } else attachCategoryLabel(mesh, st.label, CHART_D);
        } else {
          const delta = st.value;
          const base = running;
          running += delta;
          const h = (Math.abs(delta) / scaleMax) * scaleH;
          const y0 = (base / scaleMax) * scaleH;
          addConnector(prevX, x, CHART_FLOOR_Y + y0);
          const col = delta < 0 ? wf.down : wf.up;
          const barH = Math.max(h, 0.14);
          const mesh = makeBarMesh(barW, barH, CHART_D, col, meshPal);
          mesh.position.x = x;
          root.add(mesh);
          tagCategoryIndex(mesh, i);
          if (delta < 0) {
            growBar(mesh, "y", { base: CHART_FLOOR_Y + y0, down: true });
          } else {
            growBar(mesh, "y", { base: CHART_FLOOR_Y + y0, up: true });
          }
          attachValueLabel(mesh, `${delta >= 0 ? "+" : ""}${delta}`);
          if (narrow) {
            const wl = make3dLabel(waterfallPhoneCategoryLabel(st.label), "category", 8);
            wl.element.classList.add("chart-3d-label-wrap", "chart-waterfall-category");
            wl.center.set(0.5, nameAnchor);
            wl.position.set(x, chartPal.clearLabels ? CHART_FLOOR_Y - 0.14 : CHART_FLOOR_Y - 0.56, nameZ);
            root.add(wl);
          } else {
            const wl = make3dLabel(st.label, "category", 8);
            wl.element.classList.add("chart-3d-label-wrap", "chart-waterfall-category");
            wl.center.set(0.5, nameAnchor);
            wl.position.set(x, chartPal.clearLabels ? CHART_FLOOR_Y - 0.14 : CHART_FLOOR_Y - 0.52, chartPal.clearLabels ? nameZ : 0.72);
            root.add(wl);
          }
          prevX = x;
        }
      });
      break;
    }

    case "scatter": {
      const xs = slide.points.map((p) => p.x);
      const ys = slide.points.map((p) => p.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const plotX0 = chartXSpan01(0, xInset) - 0.35;
      const plotX1 = chartXSpan01(1, xInset) + 0.35;
      const tickN = 5;
      for (let t = 0; t <= tickN; t++) {
        const fx = plotX0 + ((plotX1 - plotX0) * t) / tickN;
        const tx = minX + ((maxX - minX) * t) / tickN;
        const tick = makeBarMesh(0.04, 0.08, 0.04, 0x64748b);
        tick.position.set(fx, CHART_FLOOR_Y + 0.04, 0);
        root.add(tick);
        const lb = make3dLabel(tx.toFixed(0), "axis", 6);
        lb.position.set(fx, CHART_FLOOR_Y - 0.14, 0);
        tagNumericAxisIndex(lb, t);
        root.add(lb);
        const fy = CHART_FLOOR_Y + 0.12 + (PLOT * 0.76 * t) / tickN;
        const ty = minY + ((maxY - minY) * t) / tickN;
        const tickY = makeBarMesh(0.04, 0.08, 0.04, 0x64748b);
        tickY.position.set(plotX0 - 0.12, fy, 0);
        root.add(tickY);
        const lby = make3dLabel(ty.toFixed(0), "axis", 6);
        lby.position.set(plotX0 - 0.32, fy, 0);
        root.add(lby);
      }
      slide.points.forEach((p, i) => {
        const x = plotX0 + ((p.x - minX) / Math.max(maxX - minX, 1)) * (plotX1 - plotX0);
        const y = CHART_FLOOR_Y + 0.12 + ((p.y - minY) / Math.max(maxY - minY, 1)) * (PLOT * 0.76);
        const z = ((p.z ?? 0) / 4) * 0.28;
        const radius = 0.22 + z * 0.08;
        const m = makeSolidMesh(new THREE.SphereGeometry(radius, 16, 16), colorAt(i, undefined, accent, chartPal), {
          chartBar: true,
          ...meshPal,
        });
        m.position.set(x, y, z);
        m.scale.setScalar(0.001);
        animMeshes.push({ mesh: m, target: 1, axis: "s" });
        root.add(m);
        if (p.label) {
          const lb = make3dLabel(p.label, "category", 6);
          lb.position.set(x, y + radius + 0.14, z);
          root.add(lb);
        }
      });
      if (slide.xLabel) {
        const ax = make3dLabel(slide.xLabel, "axis", 9);
        ax.position.set(0, CHART_FLOOR_Y - 0.32, 0);
        root.add(ax);
      }
      if (slide.yLabel) {
        const ay = make3dLabel(slide.yLabel, "axis", 9);
        ay.position.set(plotX0 - 0.55, CHART_FLOOR_Y + PLOT * 0.38, 0);
        root.add(ay);
      }
      break;
    }

    case "funnel": {
      const max = Math.max(...slide.stages.map((s) => s.value), 1);
      const n = slide.stages.length;
      const gap = 0.07;
      const narrow = (viewport?.width ?? 1440) < 420;
      const totalH = narrow ? PLOT * 0.82 : PLOT * 0.9;
      const segH = (totalH - gap * (n - 1)) / n;
      let yTop = CHART_FLOOR_Y + totalH;
      const depth = CHART_D * 1.15;
      const widthScale = narrow ? 0.52 : 0.64;
      const gutterX = narrow ? 0 : CHART_W * 0.4 + 0.52;
      // A phone on its side is short of width, so labels hug the front of the funnel there.
      const hug = chartPal.clearLabels === true && viewport !== undefined && isShortWideViewport(viewport.width, viewport.height);
      const clearX = (CHART_W * widthScale) / 2 + (hug ? 0.14 : 0.4);
      const labelZ = hug ? -depth / 2 : depth / 2 + 0.22;
      slide.stages.forEach((st, i) => {
        const nextVal = slide.stages[i + 1]?.value ?? st.value * 0.68;
        const topW = (st.value / max) * CHART_W * widthScale;
        const botW = (nextVal / max) * CHART_W * widthScale;
        const centerY = yTop - segH / 2;
        const mesh = makeFunnelSlab(
          topW,
          botW,
          segH,
          depth,
          colorAt(i, st.color, accent, chartPal),
          meshPal?.palette,
        );
        mesh.position.set(0, centerY, 0);
        mesh.scale.y = 0.001;
        animMeshes.push({ mesh, target: 1, axis: "y" });
        root.add(mesh);
        const val = make3dLabel(String(st.value), "value", 9);
        val.element.classList.add("chart-funnel-label");
        val.center.set(narrow || chartPal.clearLabels ? 0 : 1, 0.5);
        val.position.set(
          chartPal.clearLabels ? -clearX : narrow ? chartXSpan01(0.76, xInset) : -gutterX,
          centerY,
          labelZ,
        );
        root.add(val);
        const lb = make3dLabel(st.label, "category", 8);
        lb.element.classList.add("chart-funnel-label");
        lb.center.set(narrow || chartPal.clearLabels ? 1 : 0, 0.5);
        lb.position.set(
          chartPal.clearLabels ? clearX : narrow ? chartXSpan01(0.24, xInset) : gutterX,
          centerY,
          labelZ,
        );
        root.add(lb);
        yTop -= segH + gap;
      });
      break;
    }

    case "gauge": {
      const t = (slide.value - slide.min) / Math.max(slide.max - slide.min, 1);
      const cx = 0;
      const cy = CHART_FLOOR_Y + PLOT * 0.52;
      const R = 2.55;
      const sweep = Math.PI * 0.92;
      const startAng = Math.PI + (Math.PI - sweep) / 2;

      const tuneGaugeMat = (mesh: THREE.Mesh, factor: number, units: number) => {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial) {
            m.polygonOffset = true;
            m.polygonOffsetFactor = factor;
            m.polygonOffsetUnits = units;
          }
        }
      };

      const opaqueGaugeCharge = (mesh: THREE.Mesh) => {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial) {
            m.opacity = 1;
            m.transparent = false;
            m.depthWrite = true;
            m.depthTest = true;
          }
        }
      };

      const track = makeSolidMesh(
        new THREE.TorusGeometry(R, 0.09, 20, 96, sweep),
        0x3d4f66,
      );
      tuneGaugeMat(track, 2, 2);
      track.rotation.z = startAng + sweep / 2;
      track.position.set(cx, cy, -0.05);
      track.renderOrder = 0;
      root.add(track);

      const valueArc = makeSolidMesh(
        new THREE.TorusGeometry(R, 0.26, 28, 96, sweep * t),
        colorAt(0, undefined, accent, chartPal),
        { chartBar: true },
      );
      opaqueGaugeCharge(valueArc);
      tuneGaugeMat(valueArc, -4, -4);
      valueArc.rotation.z = startAng + (sweep * t) / 2;
      valueArc.position.set(cx, cy, 0.12);
      valueArc.renderOrder = 4;
      root.add(valueArc);

      const hub = makeSolidMesh(new THREE.CylinderGeometry(0.22, 0.22, 0.18, 24), 0xe2e8f0);
      hub.rotation.x = Math.PI / 2;
      hub.position.set(cx, cy, 0.1);
      root.add(hub);

      const needleAng = startAng + sweep * t;
      const needle = makeSolidMesh(new THREE.BoxGeometry(0.09, R * 0.88, 0.1), 0xffffff);
      needle.position.set(cx, cy, 0.14);
      needle.rotation.z = needleAng + Math.PI / 2;
      root.add(needle);

      const val = make3dLabel(`${slide.value}${slide.unit ?? ""}`, "value", 10);
      val.position.set(cx, cy - R * 0.38, 0.35);
      root.add(val);
      if (slide.label) {
        const lb = make3dLabel(slide.label, "category", 8);
        lb.position.set(cx, cy - R * 0.58, 0.35);
        root.add(lb);
      }
      break;
    }
  }

  const tickFn = (elapsedMs: number, arrival: number) => {
    const a = easeOut(arrival);
    for (const am of animMeshes) {
      if (am.axis === "y") {
        am.mesh.scale.y = Math.max(0.001, am.target * a);
        const base = am.mesh.userData.growAnchorBaseline as number | undefined;
        const h = am.mesh.userData.barHeight as number | undefined;
        if (base != null && h != null) {
          const s = am.mesh.scale.y;
          if (am.mesh.userData.growDown) {
            am.mesh.position.y = base - (h * s) / 2;
          } else if (am.mesh.userData.growUp) {
            am.mesh.position.y = base + (h * s) / 2;
          }
        } else if (h != null) {
          const s = am.mesh.scale.y;
          am.mesh.position.y = CHART_FLOOR_Y + (h * s) / 2;
        }
      } else if (am.axis === "z") am.mesh.scale.z = Math.max(0.001, am.target * a);
      else am.mesh.scale.setScalar(Math.max(0.001, am.target * a));
    }
    void elapsedMs;
  };

  tickFn(0, 1);

  return {
    root,
    labels: [],
    tick: tickFn,
    getBounds: () => boundsOf(root),
    dispose: () => disposeGroup(root),
  };
}