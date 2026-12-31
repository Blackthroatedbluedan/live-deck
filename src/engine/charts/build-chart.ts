import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { ChartSlide } from "../../schema/chart-slides.js";
import { colorAt, easeOut } from "./theme.js";
import type { ChartBuildOptions, ChartBuildResult } from "./types.js";
import { buildBarRace } from "./bar-race.js";
import { cardSpecForChartSlide } from "./chart-card-space.js";
import {
  addCardLights,
  cardBoundsBox,
  chartCardContentRoot,
  countCardDataLabels,
  createChartCardRoot,
  fitLegacyPlotIntoCard,
  clampLegacyPlotToPlotBand,
  centerPlotContentVertically,
  stampCardLabelFonts,
} from "./chart-card-shell.js";
import { buildBarOnCard } from "./layout-bar-card.js";
import {
  CHART_FLOOR_Y,
  CHART_PLOT_H,
  CHART_W,
  attachCategoryLabel,
  attachValueLabel,
  make3dLabel,
  makeBarMesh,
  makeSolidMesh,
} from "./chart-scene.js";
import { createPieSliceMesh } from "./pie-slice.js";
import { buildTimelineChart } from "./timeline-layout.js";

const CHART_D = 0.48;
const PLOT = CHART_PLOT_H;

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

export function buildChart3D(
  slide: ChartSlide,
  accent: number,
  testMode: boolean,
  viewport: ChartBuildOptions = { width: 1600, height: 900 },
): ChartBuildResult {
  const spec = cardSpecForChartSlide(slide, viewport.width, viewport.height);
  if (slide.type === "bar-race") {
    return buildBarRace(slide, accent, testMode, spec, viewport);
  }

  const cardRoot = createChartCardRoot(spec, accent);
  addCardLights(cardRoot);
  const content = chartCardContentRoot(cardRoot);
  const legacyPlot = new THREE.Group();
  legacyPlot.name = "chart-legacy-plot";
  const root = legacyPlot;
  let barBuiltOnCard = false;

  const animMeshes: { mesh: THREE.Mesh; target: number; axis: "y" | "z" | "s" }[] = [];

  const growBar = (mesh: THREE.Mesh, axis: "y" | "z" = "y") => {
    if (axis === "y") {
      mesh.scale.y = 0.001;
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
      const usedW = CHART_W * 0.84;
      const cw = usedW / n;
      numeric.forEach((col, i) => {
        const avg = col.nums.reduce((a, b) => a + b, 0) / col.nums.length;
        const barH = 0.45 + Math.min(PLOT * 0.72, (Math.abs(avg) / 40) * (PLOT * 0.55));
        const mesh = makeBarMesh(cw * 0.72, barH, CHART_D, colorAt(i, undefined, accent));
        mesh.position.x = -usedW / 2 + cw * (i + 0.5);
        root.add(mesh);
        growBar(mesh);
        attachValueLabel(mesh, avg.toFixed(1));
        attachCategoryLabel(mesh, col.h, CHART_D);
      });
      break;
    }

    case "timeline": {
      buildTimelineChart(root, slide, accent, spec, growBar, viewport.height);
      break;
    }

    case "process": {
      const n = slide.steps.length;
      if (spec.portrait) {
        const trackW = CHART_W * 0.48;
        const x0 = -CHART_W / 2 + 1.05;
        const rowH = (PLOT * 0.78) / Math.max(n, 1);
        slide.steps.forEach((st, i) => {
          const barLen = trackW * (0.42 + (i / Math.max(n - 1, 1)) * 0.58);
          const rowBase = CHART_FLOOR_Y + (n - 1 - i) * rowH + rowH * 0.42;
          const barH = rowH * 0.26;
          const mesh = makeBarMesh(barLen, barH, CHART_D, colorAt(i, undefined, accent));
          mesh.position.set(x0 + barLen / 2, rowBase, 0);
          root.add(mesh);
          growBar(mesh);

          const cat = make3dLabel(st.title, "category", 8);
          cat.element.classList.add("chart-portrait-category", "chart-3d-label-wrap");
          cat.center.set(0, 0);
          const barTopY = rowBase + barH * 0.5;
          cat.position.set(x0 + barLen / 2, barTopY + rowH * 0.28, 0.12);
          root.add(cat);

          const val = make3dLabel(String(i + 1), "value", 9);
          val.center.set(0, 0.5);
          val.position.set(barLen / 2 + 0.14, 0, CHART_D / 2 + 0.1);
          mesh.add(val);
        });
      } else {
        slide.steps.forEach((st, i) => {
          const x = -CHART_W / 2 + (i / Math.max(n - 1, 1)) * CHART_W;
          const h = PLOT * (0.5 + (i % 2) * 0.12);
          const mesh = makeBarMesh(0.65, h, CHART_D, colorAt(i, undefined, accent));
          mesh.position.x = x;
          mesh.position.z = 0;
          root.add(mesh);
          growBar(mesh);
          attachValueLabel(mesh, String(i + 1), 0.12);
          attachCategoryLabel(mesh, st.title, 0.38);
        });
      }
      break;
    }

    case "comparison": {
      const max = Math.max(...slide.items.map((i) => Math.abs(i.value)), 1);
      const n = slide.items.length;
      slide.items.forEach((it, i) => {
        const h = (Math.abs(it.value) / max) * (PLOT * 0.78);
        const x = -CHART_W / 2 + ((i + 0.5) / n) * CHART_W;
        const mesh = makeBarMesh(0.52, h, CHART_D, colorAt(i, undefined, accent));
        mesh.position.x = x;
        root.add(mesh);
        growBar(mesh);
        attachValueLabel(mesh, String(it.value));
        attachCategoryLabel(mesh, it.label, CHART_D);
      });
      break;
    }

    case "bar": {
      buildBarOnCard(content, slide, accent, spec, growBar);
      barBuiltOnCard = true;
      break;
    }

    case "line-area": {
      const n = slide.labels.length;
      const max = Math.max(...slide.series.flatMap((s) => s.values), 1);
      slide.series.forEach((s, si) => {
        const pts: THREE.Vector3[] = [];
        s.values.forEach((v, i) => {
          const x = -CHART_W / 2 + (i / Math.max(n - 1, 1)) * CHART_W;
          const y = CHART_FLOOR_Y + (v / max) * (PLOT * 0.78) + 0.12;
          pts.push(new THREE.Vector3(x, y, si * 0.08));
        });
        const curve = new THREE.CatmullRomCurve3(pts);
        const color = colorAt(si, s.color, accent);
        const tube = makeSolidMesh(
          new THREE.TubeGeometry(curve, n * 5, 0.06, 8, false),
          color,
          { chartBar: true },
        );
        root.add(tube);
        if (slide.fill && si === 0) {
          const shape = new THREE.Shape();
          shape.moveTo(pts[0]!.x, pts[0]!.y);
          pts.forEach((p) => shape.lineTo(p.x, p.y));
          shape.lineTo(pts[pts.length - 1]!.x, CHART_FLOOR_Y);
          shape.lineTo(pts[0]!.x, CHART_FLOOR_Y);
          const fill = makeSolidMesh(
            new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false }),
            color,
            { chartBar: true },
          );
          fill.position.z = -0.05;
          root.add(fill);
        }
        const leg = make3dLabel(s.name, "axis", 7);
        leg.position.set(-CHART_W / 2 + 0.5 + si * 0.9, CHART_FLOOR_Y + PLOT * 0.76, 0);
        root.add(leg);
      });
      slide.labels.forEach((lb, i) => {
        if (i % 2 !== 0 && n > 5) return;
        const x = -CHART_W / 2 + (i / Math.max(n - 1, 1)) * CHART_W;
        const cat = make3dLabel(lb, "category", 7);
        cat.position.set(x, CHART_FLOOR_Y - 0.2, 0);
        root.add(cat);
      });
      break;
    }

    case "pie": {
      const total = slide.slices.reduce((a, s) => a + Math.abs(s.value), 0) || 1;
      let ang = 0;
      const outerR = spec.portrait ? 2.62 : PLOT * 0.325;
      const innerR = slide.donut ? outerR * 0.55 : 0;
      const depth = 0.4;
      const pieCy = CHART_FLOOR_Y + PLOT * (spec.portrait ? 0.52 : 0.5);
      const pieZ = 0.06;
      const lineMat = new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.9 });
      const pieCallouts = !spec.portrait;
      const sliceN = slide.slices.length;
      slide.slices.forEach((sl, i) => {
        let sweep = (Math.abs(sl.value) / total) * Math.PI * 2;
        if (i === sliceN - 1) sweep = Math.PI * 2 - ang;
        else sweep = Math.min(sweep + 0.004, Math.PI * 2 - ang);
        const col = colorAt(i, sl.color, accent);
        const mesh = createPieSliceMesh(outerR, innerR, ang, sweep, depth, col);
        mesh.position.set(0, pieCy, pieZ);
        mesh.scale.z = 0.001;
        animMeshes.push({ mesh, target: 1, axis: "z" });
        root.add(mesh);
        const mid = ang + sweep / 2;
        const pct = Math.round((Math.abs(sl.value) / total) * 100);
        const midR = innerR + (outerR - innerR) * 0.92;
        const labelR =
          outerR +
          (spec.portrait ? 0.55 : 0.38) +
          (sweep < 0.55 ? (spec.portrait ? 0.35 : 0.2) : 0.1);
        const sx = Math.cos(mid) * midR;
        const sy = Math.sin(mid) * midR;
        const ox = Math.cos(mid) * labelR;
        const oy = Math.sin(mid) * labelR;
        const elbowR = outerR + 0.32;
        const ex = Math.cos(mid) * elbowR;
        const ey = Math.sin(mid) * elbowR;
        const leader = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(sx, pieCy + sy, pieZ + 0.18),
            new THREE.Vector3(ex, pieCy + ey, pieZ + 0.28),
            new THREE.Vector3(ox, pieCy + oy, pieZ + 0.34),
          ]),
          lineMat,
        );
        if (pieCallouts) {
          root.add(leader);
          const lb = make3dLabel(`${sl.label} ${pct}%`, "category", 11);
          lb.element.classList.add("chart-3d-label-lg", "chart-pie-callout");
          lb.center.set(0.5, 0.5);
          lb.position.set(ox, pieCy + oy, pieZ + 0.38);
          root.add(lb);
        } else {
          leader.geometry.dispose();
        }
        ang += sweep;
      });
      break;
    }

    case "waterfall": {
      const steps = slide.steps;
      const n = steps.length;
      const barW = 0.62;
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
        const c = makeBarMesh(w, 0.05, 0.1, 0x94a3b8);
        c.position.set((x0 + x1) / 2, y, 0.05);
        c.userData.excludeBounds = true;
        root.add(c);
      };

      steps.forEach((st, i) => {
        const x = -CHART_W / 2 + ((i + 0.5) / n) * CHART_W;
        if (i === 0 && st.subtotal) {
          const h = (running / scaleMax) * scaleH;
          const mesh = makeBarMesh(barW, h, CHART_D, colorAt(0, undefined, accent));
          mesh.position.x = x;
          root.add(mesh);
          growBar(mesh);
          attachValueLabel(mesh, String(Math.round(running)));
          attachCategoryLabel(mesh, st.label, CHART_D);
          prevX = x;
        } else if (i === n - 1 && st.subtotal) {
          addConnector(prevX, x, CHART_FLOOR_Y + (running / scaleMax) * scaleH);
          const h = (running / scaleMax) * scaleH;
          const mesh = makeBarMesh(barW, h, CHART_D, 0xffd54a);
          mesh.position.x = x;
          root.add(mesh);
          growBar(mesh);
          attachValueLabel(mesh, String(Math.round(running)));
          attachCategoryLabel(mesh, st.label, CHART_D);
        } else {
          const delta = st.value;
          const base = running;
          running += delta;
          const h = (Math.abs(delta) / scaleMax) * scaleH;
          const y0 = (base / scaleMax) * scaleH;
          const y1 = (running / scaleMax) * scaleH;
          const floorY = Math.min(y0, y1);
          addConnector(prevX, x, CHART_FLOOR_Y + y0);
          const col = delta < 0 ? 0xff5c6a : 0x34d399;
          const mesh = makeBarMesh(barW, Math.max(h, 0.14), CHART_D, col);
          mesh.position.set(x, CHART_FLOOR_Y + floorY + Math.max(h, 0.14) / 2, 0);
          root.add(mesh);
          growBar(mesh);
          attachValueLabel(mesh, `${delta >= 0 ? "+" : ""}${delta}`);
          attachCategoryLabel(mesh, st.label.slice(0, 10), CHART_D);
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
      const plotX0 = -CHART_W / 2 + 0.42;
      const plotX1 = CHART_W / 2 - 0.28;
      const plotY0 = CHART_FLOOR_Y + 0.14;
      const plotY1 = CHART_FLOOR_Y + PLOT * 0.82;
      const tickN = 5;
      for (let t = 0; t <= tickN; t++) {
        const fx = plotX0 + ((plotX1 - plotX0) * t) / tickN;
        const tx = minX + ((maxX - minX) * t) / tickN;
        const tick = makeBarMesh(0.06, 0.12, 0.06, 0x64748b);
        tick.position.set(fx, CHART_FLOOR_Y + 0.05, 0);
        root.add(tick);
        const lb = make3dLabel(tx.toFixed(0), "axis", 10);
        lb.element.classList.add("chart-3d-label-lg", "chart-scatter-axis");
        lb.position.set(fx, CHART_FLOOR_Y - 0.2, 0);
        root.add(lb);
        const fy = plotY0 + ((plotY1 - plotY0) * t) / tickN;
        const ty = minY + ((maxY - minY) * t) / tickN;
        const tickY = makeBarMesh(0.06, 0.12, 0.06, 0x64748b);
        tickY.position.set(plotX0 - 0.14, fy, 0);
        root.add(tickY);
        const lby = make3dLabel(ty.toFixed(0), "axis", 10);
        lby.element.classList.add("chart-3d-label-lg", "chart-scatter-axis");
        lby.position.set(plotX0 - 0.48, fy, 0);
        root.add(lby);
      }
      const axisLineMat = new THREE.LineBasicMaterial({ color: 0x5b8fc7, transparent: true, opacity: 0.55 });
      root.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(plotX0, plotY0, 0.02),
            new THREE.Vector3(plotX1, plotY0, 0.02),
            new THREE.Vector3(plotX1, plotY1, 0.02),
            new THREE.Vector3(plotX0, plotY1, 0.02),
            new THREE.Vector3(plotX0, plotY0, 0.02),
          ]),
          axisLineMat,
        ),
      );
      slide.points.forEach((p, i) => {
        const x = plotX0 + ((p.x - minX) / Math.max(maxX - minX, 1)) * (plotX1 - plotX0);
        const y = plotY0 + ((p.y - minY) / Math.max(maxY - minY, 1)) * (plotY1 - plotY0);
        const z = ((p.z ?? 0) / 4) * 0.32;
        const radius = 0.34 + z * 0.12;
        const m = makeSolidMesh(new THREE.SphereGeometry(radius, 18, 18), colorAt(i, undefined, accent), {
          chartBar: true,
        });
        m.position.set(x, y, z);
        m.scale.setScalar(0.001);
        animMeshes.push({ mesh: m, target: 1, axis: "s" });
        root.add(m);
        if (p.label) {
          const plb = make3dLabel(p.label, "category", 9);
          plb.element.classList.add("chart-3d-label-lg");
          plb.center.set(0, 1);
          plb.position.set(x + radius * 0.55, y + radius * 0.75, z + 0.06);
          root.add(plb);
        }
      });
      if (slide.xLabel) {
        const ax = make3dLabel(slide.xLabel, "axis", 11);
        ax.element.classList.add("chart-3d-label-lg", "chart-scatter-axis");
        ax.position.set(0, CHART_FLOOR_Y - 0.38, 0);
        root.add(ax);
      }
      if (slide.yLabel) {
        const ay = make3dLabel(slide.yLabel, "axis", 11);
        ay.element.classList.add("chart-3d-label-lg", "chart-scatter-axis");
        ay.position.set(plotX0 - 0.72, CHART_FLOOR_Y + PLOT * 0.42, 0);
        root.add(ay);
      }
      break;
    }

    case "funnel": {
      const stages = slide.stages;
      const n = stages.length;
      const max = Math.max(...stages.map((s) => s.value), 1);
      const slabH = (PLOT * 0.86) / n;
      const gap = slabH * 0.06;
      const depth = 0.62;
      const trackW = CHART_W * (spec.portrait ? 0.62 : 0.9);
      const labelGutter = spec.portrait ? 1.15 : 0.55;
      let yTop = CHART_FLOOR_Y + PLOT * 0.88;
      stages.forEach((st, i) => {
        const w = (st.value / max) * trackW;
        const h = slabH - gap;
        yTop -= h;
        const cy = yTop + h / 2;
        const mesh = makeBarMesh(w, h, depth, colorAt(i, st.color, accent));
        mesh.position.set(0, cy, 0);
        root.add(mesh);
        growBar(mesh);
        const lb = make3dLabel(st.label, "category", 11);
        lb.element.classList.add("chart-3d-label-lg");
        lb.center.set(1, 0.5);
        lb.position.set(-w / 2 - labelGutter, cy, depth / 2 + 0.08);
        root.add(lb);
        const val = make3dLabel(st.value.toLocaleString(), "value", 11);
        val.element.classList.add("chart-3d-label-lg");
        val.center.set(0, 0.5);
        val.position.set(w / 2 + labelGutter, cy, depth / 2 + 0.08);
        root.add(val);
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

      const track = makeSolidMesh(
        new THREE.TorusGeometry(R, 0.14, 20, 72, sweep),
        0x3d4f66,
      );
      track.rotation.z = startAng + sweep / 2;
      track.position.set(cx, cy, 0);
      root.add(track);

      const valueArc = makeSolidMesh(
        new THREE.TorusGeometry(R, 0.2, 20, 72, sweep * t),
        colorAt(0, undefined, accent),
        { chartBar: true },
      );
      valueArc.rotation.z = startAng + (sweep * t) / 2;
      valueArc.position.set(cx, cy, 0.06);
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
      if (am.axis === "y") am.mesh.scale.y = Math.max(0.001, am.target * a);
      else if (am.axis === "z") am.mesh.scale.z = Math.max(0.001, am.target * a);
      else am.mesh.scale.setScalar(Math.max(0.001, am.target * a));
    }
    void elapsedMs;
  };

  if (!barBuiltOnCard) {
    fitLegacyPlotIntoCard(content, legacyPlot, spec, slide.type);
    if (spec.portrait && slide.type !== "timeline") {
      clampLegacyPlotToPlotBand(content, legacyPlot, spec);
    } else if (slide.type !== "timeline") {
      centerPlotContentVertically(content, spec);
    }
  } else if (spec.portrait) {
    clampLegacyPlotToPlotBand(content, content, spec);
  }

  stampCardLabelFonts(cardRoot, spec, viewport);
  let expectedLabels = countCardDataLabels(cardRoot);

  return {
    root: cardRoot,
    cardSpec: spec,
    expectedDataLabelCount: expectedLabels,
    labels: [],
    tick: tickFn,
    getBounds: () => cardBoundsBox(cardRoot),
    dispose: () => disposeGroup(cardRoot),
  };
}