import * as THREE from "three";
import type { ChartSlide } from "../../schema/chart-slides.js";
import { colorAt, easeOut, emissiveMat } from "./theme.js";
import type { ChartBuildResult, LabelPlacement } from "./types.js";
import { buildBarRace } from "./bar-race.js";

const CHART_W = 4.2;
const CHART_H = 2.6;
const CHART_D = 0.35;

function labelsFrom(parts: LabelPlacement[]): LabelPlacement[] {
  return parts;
}

function groundPlane(accent: number): THREE.Mesh {
  const g = new THREE.Mesh(
    new THREE.PlaneGeometry(CHART_W + 0.4, CHART_H + 0.4),
    new THREE.MeshStandardMaterial({
      color: 0x080818,
      transparent: true,
      opacity: 0.55,
      metalness: 0.2,
      roughness: 0.85,
    }),
  );
  g.rotation.x = -Math.PI / 2;
  g.position.y = -CHART_H / 2 - 0.02;
  (g.material as THREE.MeshStandardMaterial).emissive = new THREE.Color(accent).multiplyScalar(0.08);
  return g;
}

function disposeGroup(g: THREE.Group) {
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
      else o.material.dispose();
    }
  });
}

export function buildChart3D(slide: ChartSlide, accent: number, testMode: boolean): ChartBuildResult {
  const root = new THREE.Group();
  root.name = "chart-root";
  const disposables: THREE.Object3D[] = [];
  const animMeshes: { mesh: THREE.Mesh; target: number; axis: "y" | "z" }[] = [];

  const addBar = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    color: number,
    grow: "y" | "z" = "y",
  ) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, emissiveMat(color));
    mesh.position.set(x, y + (grow === "y" ? 0 : h / 2), z + (grow === "z" ? 0 : d / 2));
    if (grow === "y") {
      mesh.scale.y = 0.001;
      animMeshes.push({ mesh, target: h, axis: "y" });
    } else {
      mesh.scale.z = 0.001;
      animMeshes.push({ mesh, target: d, axis: "z" });
    }
    root.add(mesh);
    return mesh;
  };

  const labelParts: LabelPlacement[] = [];
  let tickFn: ChartBuildResult["tick"];

  root.add(groundPlane(accent));

  switch (slide.type) {
    case "table": {
      const cols = slide.headers.length;
      const rows = slide.rows.length;
      const cw = CHART_W / cols;
      const rh = Math.min(0.35, CHART_H / (rows + 1));
      slide.headers.forEach((h, c) => {
        addBar(cw * 0.92, rh, 0.08, -CHART_W / 2 + cw * (c + 0.5), -CHART_H / 2 + rh * 0.6, 0, colorAt(c, undefined, accent));
        labelParts.push({
          id: `th-${c}`,
          text: h,
          x: (c + 0.5) / cols,
          y: 0.06,
          role: "category",
          priority: 8,
        });
      });
      slide.rows.forEach((row, r) => {
        row.forEach((cell, c) => {
          const elevated = typeof cell === "number" ? Math.min(0.25, Math.abs(cell) / 100) : 0.06;
          addBar(cw * 0.85, elevated, 0.12, -CHART_W / 2 + cw * (c + 0.5), -CHART_H / 2 + rh * (r + 1.65), 0, colorAt(c + r, undefined, accent));
          if (c === 0) {
            labelParts.push({
              id: `row-${r}`,
              text: String(row[0]),
              x: 0.06,
              y: 0.16 + ((r + 1) / (rows + 1)) * 0.7,
              role: "category",
              priority: 5,
            });
          }
        });
      });
      break;
    }

    case "timeline": {
      const n = slide.events.length;
      slide.events.forEach((ev, i) => {
        const x = -CHART_W / 2 + (i / (n - 1)) * CHART_W;
        const pillar = addBar(0.12, 0.5 + (i % 3) * 0.15, 0.12, x, -CHART_H / 2 + 0.25, 0, colorAt(i, undefined, accent));
        pillar.position.y += 0.25;
        const orb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 16), emissiveMat(colorAt(i, undefined, accent), 1.6));
        orb.position.set(x, -CHART_H / 2 + 0.85 + (i % 2) * 0.12, 0.2);
        root.add(orb);
        labelParts.push({
          id: `tl-${i}`,
          text: ev.year ? `${ev.year} · ${ev.label}` : ev.label,
          x: i / Math.max(n - 1, 1),
          y: 0.82 - (i % 2) * 0.08,
          role: "category",
          priority: 7,
        });
      });
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(CHART_W, 0.06, 0.08),
        emissiveMat(accent, 0.6),
      );
      rail.position.set(0, -CHART_H / 2 + 0.55, 0);
      root.add(rail);
      break;
    }

    case "process": {
      const n = slide.steps.length;
      slide.steps.forEach((st, i) => {
        const x = -CHART_W / 2 + (i / (n - 1)) * CHART_W;
        const h = 0.35 + (i % 2) * 0.12;
        addBar(0.55, h, 0.45, x, -CHART_H / 2 + h / 2, 0.15 * i, colorAt(i, undefined, accent), "y");
        if (i < n - 1) {
          const link = new THREE.Mesh(
            new THREE.BoxGeometry(0.4, 0.04, 0.04),
            emissiveMat(0x445566, 0.5),
          );
          const nx = -CHART_W / 2 + ((i + 0.5) / (n - 1)) * CHART_W;
          link.position.set(nx, -CHART_H / 2 + 0.2, 0.08);
          root.add(link);
        }
        labelParts.push({
          id: `proc-${i}`,
          text: st.title,
          x: i / Math.max(n - 1, 1),
          y: 0.15 + (i % 2) * 0.55,
          role: "category",
          priority: 7,
        });
      });
      break;
    }

    case "comparison": {
      const max = Math.max(...slide.items.map((i) => Math.abs(i.value)), 1);
      const n = slide.items.length;
      slide.items.forEach((it, i) => {
        const h = (Math.abs(it.value) / max) * (CHART_H * 0.75);
        const x = -CHART_W / 2 + ((i + 0.5) / n) * CHART_W;
        addBar(0.55, h, CHART_D, x, -CHART_H / 2, 0, colorAt(i, undefined, accent));
        labelParts.push({
          id: `cmp-${i}`,
          text: `${it.label} · ${it.value}`,
          x: 0.12 + (i / Math.max(n - 1, 1)) * 0.76,
          y: 0.78 + (i % 2) * 0.08,
          role: "value",
          priority: 8,
        });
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
          series.forEach((s, si) => {
            const v = s.values[c] ?? 0;
            const h = (v / max) * (CHART_H * 0.72);
            const x = -CHART_W / 2 + ((c + 0.5) / cats) * CHART_W;
            addBar(0.62, h, CHART_D, x, -CHART_H / 2 + stack + h / 2, 0, colorAt(si, s.color, accent));
            stack += h;
          });
          labelParts.push({
            id: `cat-${c}`,
            text: cat,
            x: (c + 0.5) / cats,
            y: 0.9,
            role: "category",
            priority: 7,
          });
        });
      } else {
        const groupW = CHART_W / cats;
        series.forEach((s, si) => {
          slide.categories.forEach((cat, c) => {
            const v = s.values[c] ?? 0;
            const h = (v / max) * (CHART_H * 0.72);
            const x =
              -CHART_W / 2 +
              c * groupW +
              ((si + 0.5) / series.length) * groupW * 0.85;
            addBar((groupW * 0.7) / series.length, h, CHART_D * 0.85, x, -CHART_H / 2 + h / 2, si * 0.05, colorAt(si, s.color, accent));
            if (si === 0) {
              labelParts.push({
                id: `cat-${c}`,
                text: cat,
                x: (c + 0.5) / cats,
                y: 0.9,
                role: "category",
                priority: 7,
              });
            }
          });
          labelParts.push({
            id: `leg-${si}`,
            text: s.name,
            x: 0.08 + si * 0.22,
            y: 0.04,
            role: "legend",
            priority: 6,
          });
        });
      }
      if (slide.yLabel) labelParts.push({ id: "y", text: slide.yLabel, x: 0.02, y: 0.5, role: "axis", priority: 9 });
      if (slide.xLabel) labelParts.push({ id: "x", text: slide.xLabel, x: 0.45, y: 0.96, role: "axis", priority: 9 });
      break;
    }

    case "line-area": {
      const n = slide.labels.length;
      const max = Math.max(...slide.series.flatMap((s) => s.values), 1);
      slide.series.forEach((s, si) => {
        const pts: THREE.Vector3[] = [];
        s.values.forEach((v, i) => {
          const x = -CHART_W / 2 + (i / (n - 1)) * CHART_W;
          const y = -CHART_H / 2 + (v / max) * (CHART_H * 0.75) + 0.12;
          pts.push(new THREE.Vector3(x, y, si * 0.12));
        });
        const curve = new THREE.CatmullRomCurve3(pts);
        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(curve, n * 6, 0.045, 8, false),
          emissiveMat(colorAt(si, s.color, accent), 1.4),
        );
        root.add(tube);
        if (slide.fill && si === 0) {
          const shape = new THREE.Shape();
          shape.moveTo(pts[0]!.x, pts[0]!.y);
          pts.forEach((p) => shape.lineTo(p.x, p.y));
          shape.lineTo(pts[pts.length - 1]!.x, -CHART_H / 2);
          shape.lineTo(pts[0]!.x, -CHART_H / 2);
          const geom = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false });
          const fill = new THREE.Mesh(geom, emissiveMat(colorAt(si, s.color, accent), 0.35));
          fill.position.z = -0.04;
          root.add(fill);
        }
        labelParts.push({ id: `line-${si}`, text: s.name, x: 0.1 + si * 0.25, y: 0.05, role: "legend", priority: 6 });
      });
      slide.labels.forEach((lb, i) => {
        if (i % 2 === 0 || n <= 4) {
          labelParts.push({ id: `lx-${i}`, text: lb, x: i / Math.max(n - 1, 1), y: 0.92, role: "category", priority: 7 });
        }
      });
      break;
    }

    case "pie": {
      const total = slide.slices.reduce((a, s) => a + Math.abs(s.value), 0) || 1;
      let ang = 0;
      const inner = slide.donut ? 0.55 : 0;
      slide.slices.forEach((sl, i) => {
        const sweep = (Math.abs(sl.value) / total) * Math.PI * 2;
        const shape = new THREE.Shape();
        shape.absarc(0, 0, 1, ang, ang + sweep, false);
        if (inner > 0) {
          const hole = new THREE.Path();
          hole.absarc(0, 0, inner, ang + sweep, ang, true);
          shape.holes.push(hole);
        }
        const ext = new THREE.ExtrudeGeometry(shape, { depth: 0.35, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03 });
        const mesh = new THREE.Mesh(ext, emissiveMat(colorAt(i, sl.color, accent)));
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.y = -0.05;
        mesh.scale.set(1.1, 1.1, 0.001);
        animMeshes.push({ mesh, target: 1, axis: "z" });
        root.add(mesh);
        const mid = ang + sweep / 2;
        labelParts.push({
          id: `pie-${i}`,
          text: `${sl.label} ${sl.value}`,
          x: 0.5 + Math.cos(mid) * 0.22,
          y: 0.5 + Math.sin(mid) * 0.22,
          role: "value",
          priority: 7,
        });
        ang += sweep;
      });
      break;
    }

    case "waterfall": {
      let cursor = 0;
      const max = Math.max(...slide.steps.map((s) => Math.abs(cursor + s.value)), 1);
      const n = slide.steps.length;
      slide.steps.forEach((st, i) => {
        const prev = cursor;
        cursor += st.value;
        const h = (Math.abs(st.value) / max) * (CHART_H * 0.65);
        const base = (Math.min(prev, cursor) / max) * (CHART_H * 0.65);
        const x = -CHART_W / 2 + ((i + 0.5) / n) * CHART_W;
        const col = st.value < 0 ? 0xff6b6b : colorAt(i, undefined, accent);
        addBar(0.5, h, CHART_D, x, -CHART_H / 2 + base + h / 2, 0, col);
        labelParts.push({
          id: `wf-${i}`,
          text: st.subtotal ? `${st.label} Σ` : `${st.label} ${st.value >= 0 ? "+" : ""}${st.value}`,
          x: (i + 0.5) / n,
          y: st.value < 0 ? 0.78 : 0.12,
          role: "value",
          priority: 7,
        });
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
        const y = -CHART_H / 2 + ((p.y - minY) / Math.max(maxY - minY, 1)) * (CHART_H * 0.75) + 0.1;
        const z = ((p.z ?? 0) / Math.max(maxY - minY, 1)) * 0.4;
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.08 + z, 12, 12), emissiveMat(colorAt(i, undefined, accent), 1.5));
        m.position.set(x, y, z);
        m.scale.setScalar(0.001);
        animMeshes.push({ mesh: m, target: 1, axis: "y" });
        root.add(m);
        if (p.label && i < 8) {
          labelParts.push({
            id: `sc-${i}`,
            text: p.label,
            x: (p.x - minX) / Math.max(maxX - minX, 1),
            y: 1 - (p.y - minY) / Math.max(maxY - minY, 1),
            role: "category",
            priority: 5,
          });
        }
      });
      if (slide.xLabel) labelParts.push({ id: "sx", text: slide.xLabel, x: 0.45, y: 0.96, role: "axis", priority: 9 });
      if (slide.yLabel) labelParts.push({ id: "sy", text: slide.yLabel, x: 0.02, y: 0.48, role: "axis", priority: 9 });
      break;
    }

    case "funnel": {
      const max = Math.max(...slide.stages.map((s) => s.value), 1);
      let yOff = -CHART_H / 2;
      slide.stages.forEach((st, i) => {
        const wTop = (st.value / max) * CHART_W * 0.85;
        const wBot = (slide.stages[i + 1]?.value ?? st.value * 0.65) / max * CHART_W * 0.85;
        const h = (CHART_H * 0.7) / slide.stages.length;
        const geom = new THREE.CylinderGeometry(wTop / 2, wBot / 2, h, 4, 1);
        const mesh = new THREE.Mesh(geom, emissiveMat(colorAt(i, st.color, accent)));
        mesh.position.set(0, yOff + h / 2, 0);
        mesh.scale.y = 0.001;
        animMeshes.push({ mesh, target: 1, axis: "y" });
        root.add(mesh);
        labelParts.push({
          id: `fun-${i}`,
          text: `${st.label} · ${st.value}`,
          x: 0.08,
          y: (i + 0.5) / slide.stages.length,
          role: "value",
          priority: 7,
        });
        yOff += h * 0.92;
      });
      break;
    }

    case "gauge": {
      const t = (slide.value - slide.min) / Math.max(slide.max - slide.min, 1);
      const arc = new THREE.Mesh(
        new THREE.TorusGeometry(0.95, 0.08, 12, 48, Math.PI * 1.15 * t),
        emissiveMat(accent, 1.5),
      );
      arc.rotation.z = Math.PI * 0.925;
      arc.rotation.x = -0.25;
      root.add(arc);
      const needle = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, 0.85, 0.06),
        emissiveMat(0xffffff, 1.2),
      );
      needle.position.set(0, 0.1, 0.15);
      needle.rotation.z = -Math.PI * 0.575 + Math.PI * 1.15 * t;
      root.add(needle);
      labelParts.push({
        id: "gauge-val",
        text: `${slide.value}${slide.unit ?? ""}`,
        x: 0.42,
        y: 0.38,
        role: "value",
        priority: 10,
      });
      if (slide.label) {
        labelParts.push({ id: "gauge-lb", text: slide.label, x: 0.38, y: 0.52, role: "category", priority: 8 });
      }
      break;
    }

    case "bar-race": {
      return buildBarRace(slide, accent, testMode);
    }

  }

  tickFn = (elapsedMs: number, arrival: number) => {
    const a = easeOut(arrival);
    for (const am of animMeshes) {
      if (am.axis === "y") am.mesh.scale.y = Math.max(0.001, am.target * a);
      else if (am.axis === "z") am.mesh.scale.z = Math.max(0.001, am.target * a);
      else am.mesh.scale.setScalar(Math.max(0.001, am.target * a));
    }
    root.rotation.y = Math.sin(elapsedMs * 0.00035) * 0.08 * a;
  };

  return {
    root,
    labels: labelsFrom(labelParts),
    tick: tickFn,
    dispose: () => {
      disposeGroup(root);
      disposables.forEach(() => undefined);
    },
  };
}
