import * as THREE from "three";
import type { z } from "zod";
import type { timelineChartSchema } from "../../schema/chart-slides.js";
import { colorAt } from "./theme.js";
import type { CardSpec } from "./chart-card-space.js";
import {
  CHART_FLOOR_Y,
  CHART_PLOT_H,
  chartSideMargin01,
  chartXSpan01,
  make3dLabel,
  makeBarMesh,
  makeSolidMesh,
  tagCategoryIndex,
} from "./chart-scene.js";

type TimelineSlide = z.infer<typeof timelineChartSchema>;

const PLOT = CHART_PLOT_H;
const lineMat = () =>
  new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.85 });

function tagMarker(mesh: THREE.Object3D): void {
  mesh.userData.timelineMarker = true;
  if (mesh instanceof THREE.Mesh) mesh.userData.chartBar = true;
}

export function buildTimelineChart(
  root: THREE.Group,
  slide: TimelineSlide,
  accent: number,
  spec: CardSpec,
  growBar: (mesh: THREE.Mesh, axis?: "y" | "z") => void,
  viewportHeight = 900,
): void {
  const xMargin = chartSideMargin01(spec.w);
  if (spec.portrait) {
    buildTimelinePortrait(root, slide, accent, growBar, xMargin);
  } else {
    buildTimelineLandscape(root, slide, accent, growBar, viewportHeight < 460, xMargin);
  }
}

function buildTimelineLandscape(
  root: THREE.Group,
  slide: TimelineSlide,
  accent: number,
  growBar: (mesh: THREE.Mesh, axis?: "y" | "z") => void,
  compact = false,
  xMargin = 0,
): void {
  const n = slide.events.length;
  const axisY = CHART_FLOOR_Y + 0.34;
  const span = 0.98;
  const x0 = chartXSpan01(1, xMargin) * span;
  const x1 = chartXSpan01(0, xMargin) * span;

  root.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(x0, axisY, 0.02),
        new THREE.Vector3(x1, axisY, 0.02),
      ]),
      lineMat(),
    ),
  );

  slide.events.forEach((ev, i) => {
    const x = chartXSpan01(i / Math.max(n - 1, 1), xMargin) * span;
    const col = colorAt(i, undefined, accent);
    const pillarH = compact ? 0.48 : 0.66;
    const pillar = makeBarMesh(0.22, pillarH, 0.26, col);
    pillar.position.set(x, axisY + pillarH / 2, 0);
    tagMarker(pillar);
    tagCategoryIndex(pillar, i);
    root.add(pillar);
    growBar(pillar);

    const orb = makeSolidMesh(new THREE.SphereGeometry(compact ? 0.16 : 0.24, 20, 20), col, {
      chartBar: true,
    });
    orb.position.set(x, axisY + pillarH + 0.1, 0.08);
    tagMarker(orb);
    root.add(orb);

    const yearTxt = ev.year ? String(ev.year) : "";
    const yearY = axisY - (compact ? 0.4 : 0.48);
    if (yearTxt) {
      const yr = make3dLabel(yearTxt, "category", 12);
      yr.element.classList.add("chart-3d-label-lg", "chart-timeline-year");
      yr.center.set(0.5, 1);
      yr.position.set(x, yearY, 0.08);
      tagCategoryIndex(yr, i);
      root.add(yr);
    }

    const above = i % 2 === 0;
    const orbY = axisY + pillarH + 0.1;
    const titleY = above
      ? axisY + pillarH + (compact ? 0.95 : 1.12)
      : yearY - (compact ? 0.46 : 0.58);
    const val = make3dLabel(ev.label, "category", 13);
    val.element.classList.add("chart-3d-label-wrap", "chart-timeline-event", "chart-3d-label-lg");
    val.center.set(0.5, above ? 0 : 1);
    val.position.set(x, titleY, 0.14);
    root.add(val);

    root.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(x, orbY, 0.08),
          new THREE.Vector3(x, titleY + (above ? -0.08 : 0.08), 0.12),
        ]),
        lineMat(),
      ),
    );
  });
}

function buildTimelinePortrait(
  root: THREE.Group,
  slide: TimelineSlide,
  accent: number,
  growBar: (mesh: THREE.Mesh, axis?: "y" | "z") => void,
  xMargin = 0,
): void {
  const n = slide.events.length;
  const yTop = CHART_FLOOR_Y + PLOT * 0.96;
  const yBot = CHART_FLOOR_Y + 0.1;
  const rowH = (yTop - yBot) / Math.max(n, 1);
  const axisX = chartXSpan01(0.72, xMargin);
  const yearX = chartXSpan01(0.9, xMargin);
  const titleX = chartXSpan01(0.34, xMargin);

  const axisSpine = makeBarMesh(0.05, yTop - yBot, 0.06, 0x475569);
  axisSpine.position.set(axisX, (yTop + yBot) / 2, -0.03);
  axisSpine.userData.chartBar = true;
  root.add(axisSpine);

  root.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(axisX, yBot, 0.02),
        new THREE.Vector3(axisX, yTop, 0.02),
      ]),
      lineMat(),
    ),
  );

  slide.events.forEach((ev, i) => {
    const y = yTop - (i + 0.5) * rowH;
    const col = colorAt(i, undefined, accent);
    const pillar = makeBarMesh(0.14, rowH * 0.92, 0.18, col);
    pillar.position.set(axisX + 0.14, y, 0);
    tagMarker(pillar);
    tagCategoryIndex(pillar, i);
    root.add(pillar);
    growBar(pillar);

    const tick = makeBarMesh(0.22, 0.1, 0.16, col);
    tick.position.set(axisX + 0.32, y, 0.04);
    root.add(tick);
    growBar(tick);

    const yearTxt = ev.year ? String(ev.year) : "";
    if (yearTxt) {
      const yr = make3dLabel(yearTxt, "category", 12);
      yr.element.classList.add("chart-3d-label-lg", "chart-timeline-year");
      yr.center.set(1, 0.5);
      yr.position.set(yearX, y, 0.06);
      root.add(yr);
    }

    const val = make3dLabel(ev.label, "category", 13);
    val.element.classList.add("chart-3d-label-wrap", "chart-timeline-event", "chart-3d-label-lg");
    val.center.set(0, 0.5);
    val.position.set(titleX, y, 0.14);
    root.add(val);

    root.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(axisX + 0.22, y, 0.05),
          new THREE.Vector3(titleX - 0.08, y, 0.08),
        ]),
        lineMat(),
      ),
    );
  });
}