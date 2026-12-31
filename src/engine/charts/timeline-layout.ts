import * as THREE from "three";
import type { z } from "zod";
import type { timelineChartSchema } from "../../schema/chart-slides.js";
import { colorAt } from "./theme.js";
import type { CardSpec } from "./chart-card-space.js";
import { CHART_FLOOR_Y, CHART_PLOT_H, CHART_W, make3dLabel, makeBarMesh, makeSolidMesh } from "./chart-scene.js";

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
  if (spec.portrait) {
    buildTimelinePortrait(root, slide, accent, growBar);
  } else {
    buildTimelineLandscape(root, slide, accent, growBar, viewportHeight < 460);
  }
}

function buildTimelineLandscape(
  root: THREE.Group,
  slide: TimelineSlide,
  accent: number,
  growBar: (mesh: THREE.Mesh, axis?: "y" | "z") => void,
  compact = false,
): void {
  const n = slide.events.length;
  const span = CHART_W * 0.82;
  const axisY = CHART_FLOOR_Y + 0.32;
  const x0 = -span / 2;
  const x1 = span / 2;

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
    const x = x0 + (i / Math.max(n - 1, 1)) * span;
    const col = colorAt(i, undefined, accent);
    const tick = makeBarMesh(0.08, 0.26, 0.18, col);
    tick.position.set(x, axisY + 0.13, 0);
    tagMarker(tick);
    root.add(tick);
    growBar(tick);

    const orb = makeSolidMesh(new THREE.SphereGeometry(0.09, 14, 14), col, { chartBar: true });
    orb.position.set(x, axisY + 0.3, 0.06);
    tagMarker(orb);
    root.add(orb);

    const yearTxt = ev.year ? String(ev.year) : "";
    if (yearTxt) {
      const yr = make3dLabel(yearTxt, "category", 12);
      yr.element.classList.add("chart-3d-label-lg", "chart-timeline-year");
      yr.center.set(0.5, 0);
      yr.position.set(x, axisY - 0.22, 0.06);
      root.add(yr);
    }

    const above = compact ? true : i % 2 === 0;
    const titleY = above
      ? axisY + (compact ? 0.48 : 0.78)
      : axisY - (compact ? 0.52 : 0.78);
    const val = make3dLabel(ev.label, "category", compact ? 10 : 11);
    val.element.classList.add("chart-3d-label-wrap", "chart-timeline-event", "chart-3d-label-lg");
    val.center.set(0.5, above ? 0 : 1);
    val.position.set(x, titleY, 0.12);
    root.add(val);

    if (!compact) {
      const anchorY = above ? axisY + 0.38 : axisY - 0.05;
      root.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(x, axisY + (above ? 0.36 : -0.02), 0.05),
            new THREE.Vector3(x, anchorY, 0.08),
            new THREE.Vector3(x, titleY + (above ? -0.08 : 0.08), 0.1),
          ]),
          lineMat(),
        ),
      );
    }
  });
}

function buildTimelinePortrait(
  root: THREE.Group,
  slide: TimelineSlide,
  accent: number,
  growBar: (mesh: THREE.Mesh, axis?: "y" | "z") => void,
): void {
  const n = slide.events.length;
  const yTop = CHART_FLOOR_Y + PLOT * 0.96;
  const yBot = CHART_FLOOR_Y + 0.1;
  const rowH = (yTop - yBot) / Math.max(n, 1);
  const axisX = -CHART_W * 0.12;
  const yearX = -CHART_W / 2 + 0.55;
  const titleX = axisX + 0.65;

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
    pillar.position.set(axisX + 0.12, y, 0);
    tagMarker(pillar);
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

    const val = make3dLabel(ev.label, "category", 11);
    val.element.classList.add("chart-3d-label-wrap", "chart-timeline-event", "chart-3d-label-lg");
    val.center.set(0, 0.5);
    val.position.set(titleX, y, 0.12);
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