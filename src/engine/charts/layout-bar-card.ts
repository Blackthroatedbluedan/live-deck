import * as THREE from "three";
import type { z } from "zod";
import type { barChartSchema, processChartSchema } from "../../schema/chart-slides.js";
import { colorAt } from "./theme.js";
import { cardPlotRect, type CardSpec } from "./chart-card-space.js";
import { make3dLabel, makeBarMesh } from "./chart-scene.js";

type BarSlide = z.infer<typeof barChartSchema>;
type ProcessSlide = z.infer<typeof processChartSchema>;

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
        valLb.center.set(0.5, 1);
        valLb.position.set(0, h / 2 + 0.16, DEPTH * 0.45 + si * 0.05);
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

/** Portrait launch-sequence bars in card plot units (matches grouped-bar row layout). */
export function buildProcessPortraitOnCard(
  content: THREE.Group,
  slide: ProcessSlide,
  accent: number,
  spec: CardSpec,
  growBar: (mesh: THREE.Mesh, axis?: "y" | "z") => void,
): void {
  const plot = cardPlotRect(spec);
  const plotW = plot.right - plot.left;
  const plotH = plot.bottom - plot.top;
  const floorY = plotH * 0.04;
  const n = slide.steps.length;
  const gapFrac = 0.14;
  const rowH = (plotH * 0.82) / Math.max(n, 1);
  const barH = rowH * (1 - gapFrac);
  const trackW = plotW * 0.54;
  const x0 = plotW * 0.22;
  const maxIdx = Math.max(n - 1, 1);

  slide.steps.forEach((st, i) => {
    const barLen = trackW * (0.42 + (i / maxIdx) * 0.58);
    const y = floorY + (n - 1 - i) * rowH + rowH / 2;
    const mesh = makeBarMesh(barLen, barH, DEPTH * 0.85, colorAt(i, undefined, accent));
    mesh.position.set(x0 + barLen / 2, y, 0);
    content.add(mesh);
    growBar(mesh);

    const catLb = make3dLabel(st.title, "category", 8);
    catLb.element.classList.add("chart-portrait-category", "chart-3d-label-wrap");
    catLb.center.set(0.5, 0);
    catLb.position.set(x0 + barLen / 2, y + barH / 2 + rowH * 0.16, DEPTH * 0.12);
    content.add(catLb);

    const valLb = make3dLabel(String(i + 1), "value", 9);
    valLb.center.set(0, 0.5);
    valLb.position.set(barLen / 2 + 0.22, 0, DEPTH * 0.55);
    mesh.add(valLb);
  });
}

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
  const rowsPerCat = series.length;
  const rowCount = cats * rowsPerCat;
  const gapFrac = 0.14;
  const rowH = (plotH * 0.82) / rowCount;
  const barH = rowH * (1 - gapFrac);
  const trackW = plotW * 0.54;
  const x0 = plotW * 0.22;

  slide.categories.forEach((cat, c) => {
    const catMidY =
      floorY +
      (rowCount - 1 - (c * rowsPerCat + (rowsPerCat - 1) / 2)) * rowH +
      rowH / 2;
    const catLb = make3dLabel(cat, "category", 8);
    catLb.center.set(1, 0.5);
    catLb.position.set(x0 - 0.34, catMidY, DEPTH * 0.12);
    content.add(catLb);

    series.forEach((s, si) => {
      const v = s.values[c] ?? 0;
      const barLen = (v / max) * trackW;
      const row = c * rowsPerCat + si;
      const y = floorY + (rowCount - 1 - row) * rowH + rowH / 2;
      const mesh = makeBarMesh(barLen, barH, DEPTH * 0.85, colorAt(si, s.color, accent));
      mesh.position.set(x0 + barLen / 2, y, si * 0.05);
      content.add(mesh);
      growBar(mesh);
      const valLb = make3dLabel(String(v), "value", 9);
      valLb.center.set(0, 0.5);
      valLb.position.set(barLen / 2 + 0.22, 0, DEPTH * 0.55);
      mesh.add(valLb);
    });
  });
}