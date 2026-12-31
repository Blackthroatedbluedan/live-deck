import * as THREE from "three";
import type { z } from "zod";
import type { barChartSchema } from "../../schema/chart-slides.js";
import { colorAt } from "./theme.js";
import { cardPlotRect, type CardSpec } from "./chart-card-space.js";
import { make3dLabel, makeBarMesh } from "./chart-scene.js";

type BarSlide = z.infer<typeof barChartSchema>;

const DEPTH = 0.48;

export function buildBarOnCard(
  content: THREE.Group,
  slide: BarSlide,
  accent: number,
  spec: CardSpec,
  growBar: (mesh: THREE.Mesh, axis?: "y" | "z") => void,
): void {
  const plot = cardPlotRect(spec);
  const plotW = plot.right - plot.left;
  const plotH = plot.bottom - plot.top;
  const floorY = plotH * 0.04;
  const maxH = plotH * 0.72;

  if (spec.portrait && slide.variant !== "stacked") {
    buildHorizontalGrouped(content, slide, accent, plotW, plotH, floorY, maxH, growBar);
    return;
  }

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
      const x = (plotW * (c + 0.5)) / cats;
      series.forEach((s, si) => {
        const v = s.values[c] ?? 0;
        const h = (Math.abs(v) / maxStackTotal) * maxH;
        const mesh = makeBarMesh(0.58 * (plotW / CHART_LEGACY_W), h, DEPTH, colorAt(si, s.color, accent));
        mesh.position.set(x, floorY + stack + h / 2, 0);
        stack += h;
        content.add(mesh);
        growBar(mesh);
      });
      const anchor = new THREE.Object3D();
      anchor.position.set(x, floorY, 0);
      content.add(anchor);
      const catLb = make3dLabel(cat, "category", 8);
      catLb.position.set(0, -0.22, DEPTH / 2 + 0.1);
      anchor.add(catLb);
      const total = series.reduce((a, s) => a + (s.values[c] ?? 0), 0);
      const top = make3dLabel(String(total), "value", 9);
      top.position.set(0, stack + 0.18, 0);
      anchor.add(top);
    });
  } else {
    const groupW = plotW / cats;
    series.forEach((s, si) => {
      slide.categories.forEach((cat, c) => {
        const v = s.values[c] ?? 0;
        const h = (v / max) * maxH;
        const x = c * groupW + ((si + 0.5) / series.length) * groupW * 0.88;
        const w = (groupW * 0.72) / series.length;
        const mesh = makeBarMesh(w, h, DEPTH * 0.9, colorAt(si, s.color, accent));
        mesh.position.set(x, floorY + h / 2, si * 0.06);
        content.add(mesh);
        growBar(mesh);
        const valLb = make3dLabel(String(v), "value", 9);
        valLb.center.set(1, 0.5);
        valLb.position.set(w / 2 + 0.14 + si * 0.22, 0, DEPTH * 0.45 + si * 0.05);
        mesh.add(valLb);
        if (si === 0) {
          const catLb = make3dLabel(cat, "category", 8);
          catLb.position.set(0, -h / 2 - 0.18, DEPTH / 2 + 0.1);
          mesh.add(catLb);
        }
      });
    });
  }

  if (slide.xLabel) {
    const ax = make3dLabel(slide.xLabel, "axis", 9);
    ax.position.set(plotW * 0.5, floorY - maxH * 0.12, 0);
    content.add(ax);
  }
}

const CHART_LEGACY_W = 9;

function buildHorizontalGrouped(
  content: THREE.Group,
  slide: BarSlide,
  accent: number,
  plotW: number,
  plotH: number,
  floorY: number,
  _maxH: number,
  growBar: (mesh: THREE.Mesh, axis?: "y" | "z") => void,
): void {
  const cats = slide.categories.length;
  const series = slide.series;
  const max = Math.max(...series.flatMap((s) => s.values.map(Math.abs)), 1);
  const rowH = (plotH * 0.78) / Math.max(cats, 1);
  const trackW = plotW * 0.62;
  const x0 = plotW * 0.14;

  series.forEach((s, si) => {
    slide.categories.forEach((cat, c) => {
      const v = s.values[c] ?? 0;
      const barLen = (v / max) * trackW;
      const y = floorY + (cats - 1 - c) * rowH + rowH * 0.5;
      const mesh = makeBarMesh(barLen, rowH * 0.22, DEPTH * 0.85, colorAt(si, s.color, accent));
      mesh.position.set(x0 + barLen / 2, y, si * 0.05);
      content.add(mesh);
      growBar(mesh);
      const valLb = make3dLabel(String(v), "value", 9);
      valLb.center.set(1, 0.5);
      valLb.position.set(barLen / 2 - 0.12, rowH * 0.2, DEPTH * 0.55);
      mesh.add(valLb);
      if (si === 0) {
        const catLb = make3dLabel(cat, "category", 8);
        catLb.center.set(1, 0.5);
        catLb.position.set(-barLen / 2 - 0.28, 0, DEPTH * 0.55);
        catLb.element.style.transform = "rotate(-28deg)";
        catLb.element.style.transformOrigin = "right center";
        mesh.add(catLb);
      }
    });
  });
}