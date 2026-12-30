import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { ChartSlide } from "../../schema/chart-slides.js";
import { colorAt, easeOut } from "./theme.js";
import type { ChartBuildResult } from "./types.js";
import { buildBarRace } from "./bar-race.js";
import {
  CHART_FLOOR_Y,
  CHART_PLOT_H,
  CHART_W,
  attachCategoryLabel,
  attachValueLabel,
  createChartStage,
  make3dLabel,
  makeBarMesh,
  makeSolidMesh,
} from "./chart-scene.js";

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

function boundsOf(root: THREE.Object3D): THREE.Box3 {
  return new THREE.Box3().setFromObject(root);
}

export function buildChart3D(slide: ChartSlide, accent: number, testMode: boolean): ChartBuildResult {
  if (slide.type === "bar-race") {
    return buildBarRace(slide, accent, testMode);
  }

  const root = new THREE.Group();
  root.name = "chart-root";
  root.add(createChartStage(accent));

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
      const n = slide.events.length;
      const span = CHART_W * 0.82;
      slide.events.forEach((ev, i) => {
        const x = -span / 2 + (i / Math.max(n - 1, 1)) * span;
        const h = Math.min(PLOT * (0.18 + (i % 3) * 0.04), PLOT * 0.24);
        const mesh = makeBarMesh(0.22, h, 0.22, colorAt(i, undefined, accent));
        mesh.position.x = x;
        root.add(mesh);
        growBar(mesh);
        const orb = makeSolidMesh(
          new THREE.SphereGeometry(0.11, 14, 14),
          colorAt(i, undefined, accent),
          { chartBar: true },
        );
        orb.position.set(x, CHART_FLOOR_Y + h + 0.08, 0.1);
        root.add(orb);
        const lb = make3dLabel(ev.year ? `${ev.year}` : ev.label.slice(0, 8), "category", 7);
        lb.position.set(x, CHART_FLOOR_Y - 0.18, 0);
        root.add(lb);
        const val = make3dLabel(ev.label.slice(0, 12), "value", 8);
        val.position.set(x, CHART_FLOOR_Y + h + 0.14, 0);
        root.add(val);
      });
      break;
    }

    case "process": {
      const n = slide.steps.length;
      slide.steps.forEach((st, i) => {
        const x = -CHART_W / 2 + (i / Math.max(n - 1, 1)) * CHART_W;
        const h = PLOT * (0.5 + (i % 2) * 0.12);
        const mesh = makeBarMesh(0.65, h, CHART_D, colorAt(i, undefined, accent));
        mesh.position.x = x;
        mesh.position.z = 0;
        root.add(mesh);
        growBar(mesh);
        attachValueLabel(mesh, String(i + 1), 0.12);
        attachCategoryLabel(mesh, st.title.slice(0, 10), 0.38);
      });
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
        slide.categories.forEach((cat, c) => {
          let stack = 0;
          const x = -CHART_W / 2 + ((c + 0.5) / cats) * CHART_W;
          series.forEach((s, si) => {
            const v = s.values[c] ?? 0;
            const h = (Math.abs(v) / maxStackTotal) * (PLOT * 0.8);
            const mesh = makeBarMesh(0.58, h, CHART_D, colorAt(si, s.color, accent));
            mesh.position.set(x, CHART_FLOOR_Y + stack + h / 2, 0);
            stack += h;
            root.add(mesh);
            growBar(mesh);
          });
          const anchor = new THREE.Object3D();
          anchor.position.set(x, CHART_FLOOR_Y, 0);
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
        const groupW = CHART_W / cats;
        series.forEach((s, si) => {
          slide.categories.forEach((cat, c) => {
            const v = s.values[c] ?? 0;
            const h = (v / max) * (PLOT * 0.78);
            const x =
              -CHART_W / 2 + c * groupW + ((si + 0.5) / series.length) * groupW * 0.88;
            const w = (groupW * 0.72) / series.length;
            const mesh = makeBarMesh(w, h, CHART_D * 0.9, colorAt(si, s.color, accent));
            mesh.position.x = x;
            mesh.position.z = si * 0.06;
            root.add(mesh);
            growBar(mesh);
            attachValueLabel(mesh, String(v), 0.1 + si * 0.2);
            if (si === 0) attachCategoryLabel(mesh, cat, CHART_D * 0.9);
          });
        });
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
      const inner = slide.donut ? 1.55 : 0;
      const R = 3.55;
      const pieY = CHART_FLOOR_Y + PLOT * 0.5;
      slide.slices.forEach((sl, i) => {
        const sweep = (Math.abs(sl.value) / total) * Math.PI * 2;
        const shape = new THREE.Shape();
        shape.absarc(0, 0, R, ang, ang + sweep, false);
        if (inner > 0) {
          const hole = new THREE.Path();
          hole.absarc(0, 0, inner, ang + sweep, ang, true);
          shape.holes.push(hole);
        }
        const ext = new THREE.ExtrudeGeometry(shape, {
          depth: 0.34,
          bevelEnabled: false,
        });
        const mesh = makeSolidMesh(ext, colorAt(i, sl.color, accent), { chartBar: true });
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(0, pieY, 0);
        mesh.scale.z = 0.001;
        animMeshes.push({ mesh, target: 1, axis: "z" });
        root.add(mesh);
        const mid = ang + sweep / 2;
        const lx = Math.cos(mid) * (R * 0.72);
        const lz = Math.sin(mid) * (R * 0.72);
        const lb = make3dLabel(`${sl.label}`, "category", 8);
        lb.position.set(lx, pieY + 0.45, lz);
        root.add(lb);
        const val = make3dLabel(String(sl.value), "value", 9);
        val.position.set(lx, pieY + 0.72, lz);
        root.add(val);
        ang += sweep;
      });
      break;
    }

    case "waterfall": {
      let cursor = 0;
      const max = Math.max(...slide.steps.map((s) => Math.abs(s.value)), 1);
      const n = slide.steps.length;
      slide.steps.forEach((st, i) => {
        const prev = cursor;
        cursor += st.value;
        const h = Math.max(0.12, (Math.abs(st.value) / max) * (PLOT * 0.55));
        const base = (Math.min(prev, cursor) / max) * (PLOT * 0.55);
        const x = -CHART_W / 2 + ((i + 0.5) / n) * CHART_W;
        const col = st.value < 0 ? 0xff6b6b : colorAt(i, undefined, accent);
        const mesh = makeBarMesh(0.48, h, CHART_D, col);
        mesh.position.y = CHART_FLOOR_Y + base + h / 2;
        mesh.position.x = x;
        root.add(mesh);
        growBar(mesh);
        const txt = st.subtotal ? `${st.label} Σ` : `${st.value >= 0 ? "+" : ""}${st.value}`;
        attachValueLabel(mesh, txt);
        attachCategoryLabel(mesh, st.label.slice(0, 10), CHART_D);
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
      slide.points.forEach((p, i) => {
        const x = -CHART_W / 2 + ((p.x - minX) / Math.max(maxX - minX, 1)) * CHART_W;
        const y = CHART_FLOOR_Y + ((p.y - minY) / Math.max(maxY - minY, 1)) * (PLOT * 0.76) + 0.12;
        const z = ((p.z ?? 0) / 4) * 0.35;
        const m = makeSolidMesh(
          new THREE.SphereGeometry(0.1 + z * 0.04, 12, 12),
          colorAt(i, undefined, accent),
          { chartBar: true },
        );
        m.position.set(x, y, z);
        m.scale.setScalar(0.001);
        animMeshes.push({ mesh: m, target: 1, axis: "s" });
        root.add(m);
        if (p.label) {
          const lb = make3dLabel(p.label, "category", 6);
          lb.position.set(x, y + 0.18, z);
          root.add(lb);
        }
      });
      if (slide.xLabel) {
        const ax = make3dLabel(slide.xLabel, "axis", 9);
        ax.position.set(0, CHART_FLOOR_Y - 0.38, 0);
        root.add(ax);
      }
      if (slide.yLabel) {
        const ay = make3dLabel(slide.yLabel, "axis", 9);
        ay.position.set(-CHART_W / 2 - 0.35, CHART_FLOOR_Y + PLOT * 0.38, 0);
        root.add(ay);
      }
      break;
    }

    case "funnel": {
      const max = Math.max(...slide.stages.map((s) => s.value), 1);
      let yOff = CHART_FLOOR_Y;
      slide.stages.forEach((st, i) => {
        const wTop = (st.value / max) * CHART_W * 0.58;
        const wBot =
          ((slide.stages[i + 1]?.value ?? st.value * 0.7) / max) * CHART_W * 0.58;
        const h = (PLOT * 0.72) / slide.stages.length;
        const geom = new THREE.CylinderGeometry(wTop / 2, wBot / 2, h, 4, 1);
        const mesh = makeSolidMesh(geom, colorAt(i, st.color, accent), { chartBar: true });
        mesh.position.set(0, yOff + h / 2, 0);
        mesh.scale.y = 0.001;
        animMeshes.push({ mesh, target: 1, axis: "y" });
        root.add(mesh);
        const lb = make3dLabel(`${st.label}`, "category", 8);
        lb.position.set(-wTop / 2 + 0.25, yOff + h / 2, 0.35);
        root.add(lb);
        const val = make3dLabel(String(st.value), "value", 9);
        val.position.set(wTop / 2 - 0.35, yOff + h / 2, 0.35);
        root.add(val);
        yOff += h * 0.95;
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

  return {
    root,
    labels: [],
    tick: tickFn,
    getBounds: () => boundsOf(root),
    dispose: () => disposeGroup(root),
  };
}