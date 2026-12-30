import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { ChartSlide } from "../../schema/chart-slides.js";
import { colorAt, easeOut } from "./theme.js";
import type { ChartBuildResult } from "./types.js";
import { buildBarRace } from "./bar-race.js";
import {
  CHART_FLOOR_Y,
  CHART_H,
  CHART_W,
  attachCategoryLabel,
  attachValueLabel,
  createChartStage,
  make3dLabel,
  makeBarMesh,
} from "./chart-scene.js";

const CHART_D = 0.42;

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
        const barH = 0.35 + Math.min(CHART_H * 0.62, Math.abs(avg) / 40);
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
      slide.events.forEach((ev, i) => {
        const x = -CHART_W / 2 + (i / Math.max(n - 1, 1)) * CHART_W;
        const h = 0.45 + (i % 3) * 0.12;
        const mesh = makeBarMesh(0.14, h, 0.14, colorAt(i, undefined, accent));
        mesh.position.x = x;
        root.add(mesh);
        growBar(mesh);
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(0.1, 14, 14),
          makeBarMesh(0.1, 0.1, 0.1, colorAt(i, undefined, accent)).material,
        );
        orb.position.set(x, CHART_FLOOR_Y + h + 0.16, 0.12);
        root.add(orb);
        const lb = make3dLabel(ev.year ? `${ev.year}` : ev.label.slice(0, 8), "category", 7);
        lb.position.set(x, CHART_FLOOR_Y - 0.22, 0);
        root.add(lb);
        const val = make3dLabel(ev.label, "value", 8);
        val.position.set(x, CHART_FLOOR_Y + h + 0.32, 0);
        root.add(val);
      });
      break;
    }

    case "process": {
      const n = slide.steps.length;
      slide.steps.forEach((st, i) => {
        const x = -CHART_W / 2 + (i / Math.max(n - 1, 1)) * CHART_W;
        const h = CHART_H * (0.42 + (i % 2) * 0.12);
        const mesh = makeBarMesh(0.52, h, CHART_D, colorAt(i, undefined, accent));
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
        const h = (Math.abs(it.value) / max) * (CHART_H * 0.72);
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
      if (slide.variant === "stacked") {
        slide.categories.forEach((cat, c) => {
          let stack = 0;
          const x = -CHART_W / 2 + ((c + 0.5) / cats) * CHART_W;
          series.forEach((s, si) => {
            const v = s.values[c] ?? 0;
            const h = (v / max) * (CHART_H * 0.72);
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
            const h = (v / max) * (CHART_H * 0.72);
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
          const y = CHART_FLOOR_Y + (v / max) * (CHART_H * 0.75) + 0.12;
          pts.push(new THREE.Vector3(x, y, si * 0.08));
        });
        const curve = new THREE.CatmullRomCurve3(pts);
        const color = colorAt(si, s.color, accent);
        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(curve, n * 5, 0.055, 8, false),
          makeBarMesh(0.1, 0.1, 0.1, color).material,
        );
        root.add(tube);
        if (slide.fill && si === 0) {
          const shape = new THREE.Shape();
          shape.moveTo(pts[0]!.x, pts[0]!.y);
          pts.forEach((p) => shape.lineTo(p.x, p.y));
          shape.lineTo(pts[pts.length - 1]!.x, CHART_FLOOR_Y);
          shape.lineTo(pts[0]!.x, CHART_FLOOR_Y);
          const fill = new THREE.Mesh(
            new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false }),
            makeBarMesh(0.1, 0.1, 0.1, color).material,
          );
          fill.position.z = -0.05;
          root.add(fill);
        }
        const leg = make3dLabel(s.name, "axis", 7);
        leg.position.set(-CHART_W / 2 + 0.5 + si * 0.9, CHART_FLOOR_Y + CHART_H * 0.72, 0);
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
      const inner = slide.donut ? 0.5 : 0;
      const R = 1.42;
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
          depth: 0.38,
          bevelEnabled: true,
          bevelSize: 0.025,
          bevelThickness: 0.03,
        });
        const mesh = new THREE.Mesh(ext, makeBarMesh(0.1, 0.1, 0.1, colorAt(i, sl.color, accent)).material);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.y = CHART_FLOOR_Y + 0.05;
        mesh.scale.z = 0.001;
        animMeshes.push({ mesh, target: 1, axis: "z" });
        root.add(mesh);
        const mid = ang + sweep / 2;
        const lx = Math.cos(mid) * (R * 0.72);
        const lz = Math.sin(mid) * (R * 0.72);
        const lb = make3dLabel(`${sl.label}`, "category", 8);
        lb.position.set(lx, CHART_FLOOR_Y + 0.35, lz);
        root.add(lb);
        const val = make3dLabel(String(sl.value), "value", 9);
        val.position.set(lx, CHART_FLOOR_Y + 0.55, lz);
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
        const h = Math.max(0.08, (Math.abs(st.value) / max) * (CHART_H * 0.65));
        const base = (Math.min(prev, cursor) / max) * (CHART_H * 0.65);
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
        const y = CHART_FLOOR_Y + ((p.y - minY) / Math.max(maxY - minY, 1)) * (CHART_H * 0.72) + 0.12;
        const z = ((p.z ?? 0) / 4) * 0.35;
        const m = new THREE.Mesh(
          new THREE.SphereGeometry(0.09 + z, 12, 12),
          makeBarMesh(0.1, 0.1, 0.1, colorAt(i, undefined, accent)).material,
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
        ay.position.set(-CHART_W / 2 - 0.35, CHART_FLOOR_Y + CHART_H * 0.35, 0);
        root.add(ay);
      }
      break;
    }

    case "funnel": {
      const max = Math.max(...slide.stages.map((s) => s.value), 1);
      let yOff = CHART_FLOOR_Y;
      slide.stages.forEach((st, i) => {
        const wTop = (st.value / max) * CHART_W * 0.82;
        const wBot =
          ((slide.stages[i + 1]?.value ?? st.value * 0.7) / max) * CHART_W * 0.82;
        const h = (CHART_H * 0.68) / slide.stages.length;
        const geom = new THREE.CylinderGeometry(wTop / 2, wBot / 2, h, 4, 1);
        const mesh = new THREE.Mesh(geom, makeBarMesh(0.1, 0.1, 0.1, colorAt(i, st.color, accent)).material);
        mesh.position.set(0, yOff + h / 2, 0);
        mesh.scale.y = 0.001;
        animMeshes.push({ mesh, target: 1, axis: "y" });
        root.add(mesh);
        const lb = make3dLabel(`${st.label}`, "category", 8);
        lb.position.set(-wTop / 2 - 0.35, yOff + h / 2, 0.2);
        root.add(lb);
        const val = make3dLabel(String(st.value), "value", 9);
        val.position.set(wTop / 2 + 0.25, yOff + h / 2, 0.2);
        root.add(val);
        yOff += h * 0.95;
      });
      break;
    }

    case "gauge": {
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(2.35, 1.55, 0.45),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      frame.position.y = CHART_FLOOR_Y + 0.55;
      root.add(frame);
      const t = (slide.value - slide.min) / Math.max(slide.max - slide.min, 1);
      const arc = new THREE.Mesh(
        new THREE.TorusGeometry(1.05, 0.09, 12, 48, Math.PI * 1.12 * t),
        makeBarMesh(0.1, 0.1, 0.1, accent).material,
      );
      arc.rotation.x = -0.35;
      arc.position.y = CHART_FLOOR_Y + 0.75;
      root.add(arc);
      const needle = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.95, 0.06),
        makeBarMesh(0.1, 0.1, 0.1, 0xffffff).material,
      );
      needle.position.set(0, CHART_FLOOR_Y + 0.72, 0.12);
      needle.rotation.z = -Math.PI * 0.56 + Math.PI * 1.12 * t;
      root.add(needle);
      const val = make3dLabel(`${slide.value}${slide.unit ?? ""}`, "value", 10);
      val.position.set(0, CHART_FLOOR_Y + 0.35, 0.25);
      root.add(val);
      if (slide.label) {
        const lb = make3dLabel(slide.label, "category", 8);
        lb.position.set(0, CHART_FLOOR_Y + 0.15, 0.25);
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