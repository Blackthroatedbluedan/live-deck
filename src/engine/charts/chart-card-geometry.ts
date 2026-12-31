import * as THREE from "three";
import { projectBoxBounds, type ScreenBounds } from "../chart-screen-bounds.js";
import { cardBoundsBox } from "./chart-card-shell.js";
import { cardPlotRect, cardWorldSize, plotSizeU, type CardSpec } from "./chart-card-space.js";

const _inv = new THREE.Matrix4();
const _wb = new THREE.Box3();

/** World AABB of chart bar meshes inside the card plot group. */
export function chartPlotGeometryWorldBox(cardRoot: THREE.Object3D): THREE.Box3 {
  const content = cardRoot.getObjectByName("chart-card-content");
  const box = new THREE.Box3();
  const root = content ?? cardRoot;
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (o.userData.excludeBounds || o.userData.chartCardBounds) return;
    if (!o.userData.chartBar) return;
    box.expandByObject(o);
  });
  return box;
}

function plotBoxInCardLocal(spec: CardSpec): THREE.Box3 {
  const plot = cardPlotRect(spec);
  const { w } = cardWorldSize(spec);
  const u2w = w / spec.w;
  const pad = 0.07;
  const minX = (plot.left - spec.w / 2) * u2w - pad;
  const maxX = (plot.right - spec.w / 2) * u2w + pad;
  const minY = (spec.h - plot.bottom) * u2w - pad;
  const maxY = (spec.h - plot.top) * u2w + pad;
  return new THREE.Box3(
    new THREE.Vector3(minX, minY, -0.35),
    new THREE.Vector3(maxX, maxY, 0.55),
  );
}

function boxIntersectionAreaXY(a: THREE.Box3, b: THREE.Box3): number {
  const ix = Math.max(0, Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x));
  const iy = Math.max(0, Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y));
  return ix * iy;
}

function boxAreaXY(b: THREE.Box3): number {
  const s = b.getSize(new THREE.Vector3());
  return Math.max(s.x, 0) * Math.max(s.y, 0);
}

function chartBarBoxInCardLocal(cardRoot: THREE.Object3D): THREE.Box3 {
  const content = cardRoot.getObjectByName("chart-card-content");
  const geom = new THREE.Box3();
  if (!content) return geom;
  cardRoot.updateWorldMatrix(true, true);
  _inv.copy(cardRoot.matrixWorld).invert();
  content.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (!o.userData.chartBar) return;
    _wb.setFromObject(o);
    _wb.applyMatrix4(_inv);
    geom.union(_wb);
  });
  return geom;
}

/** Projected screen rect of the card plot area (content design units). */
export function plotAreaScreenBounds(
  cardRoot: THREE.Object3D,
  camera: THREE.PerspectiveCamera,
  viewport: { width: number; height: number },
  spec: CardSpec,
): ReturnType<typeof projectBoxBounds> | null {
  const content = cardRoot.getObjectByName("chart-card-content");
  if (!content) return null;
  const plot = cardPlotRect(spec);
  const plotW = plot.right - plot.left;
  const plotH = plot.bottom - plot.top;
  content.updateWorldMatrix(true, true);
  const plotBox = new THREE.Box3();
  for (const p of [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, plotH, 0),
    new THREE.Vector3(plotW, plotH, 0),
    new THREE.Vector3(plotW, 0, 0),
  ]) {
    p.applyMatrix4(content.matrixWorld);
    plotBox.expandByPoint(p);
  }
  return projectBoxBounds(plotBox, camera, viewport);
}

function aspectOk(bounds: { width: number; height: number }): boolean {
  if (bounds.width < 4 || bounds.height < 4) return false;
  const u = Math.min(bounds.width, bounds.height) / Math.max(bounds.width, bounds.height);
  return u >= 0.9;
}

/** Scatter spheres / pie slices should not look squashed on portrait (screen aspect ~1). */
export function portraitRoundAspectOk(
  cardRoot: THREE.Object3D,
  camera: THREE.PerspectiveCamera,
  viewport: { width: number; height: number },
  slideType: string,
): boolean | null {
  if (slideType !== "scatter" && slideType !== "pie") return null;
  const root = cardRoot.getObjectByName("chart-card-content") ?? cardRoot;
  const box = new THREE.Box3();
  const flattenZ = (b: THREE.Box3) => {
    const cz = (b.min.z + b.max.z) / 2;
    b.min.z = cz;
    b.max.z = cz;
  };

  if (slideType === "scatter") {
    let bestR = 0;
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !o.userData.chartBar) return;
      if (!(o.geometry instanceof THREE.SphereGeometry)) return;
      const r = o.geometry.parameters.radius * Math.max(o.scale.x, o.scale.y, o.scale.z);
      if (r > bestR) {
        bestR = r;
        box.setFromObject(o);
        flattenZ(box);
      }
    });
  } else if (slideType === "pie") {
    box.copy(chartPlotGeometryWorldBox(cardRoot));
    flattenZ(box);
  }
  if (box.isEmpty()) return false;
  return aspectOk(projectBoxBounds(box, camera, viewport));
}

/** Screen-space vertical fill of chart geometry inside the projected plot band. */
export function geometryPlotHeightCoverageScreen(
  cardRoot: THREE.Object3D,
  camera: THREE.PerspectiveCamera,
  viewport: { width: number; height: number },
  spec: CardSpec,
): number {
  const geom = chartPlotGeometryWorldBox(cardRoot);
  if (geom.isEmpty()) return 0;
  const geomS = projectBoxBounds(geom, camera, viewport);
  const content = cardRoot.getObjectByName("chart-card-content");
  if (!content) return 0;
  const plot = cardPlotRect(spec);
  const plotW = plot.right - plot.left;
  const plotH = plot.bottom - plot.top;
  content.updateWorldMatrix(true, true);
  const plotBox = new THREE.Box3();
  for (const p of [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, plotH, 0),
    new THREE.Vector3(plotW, plotH, 0),
    new THREE.Vector3(plotW, 0, 0),
  ]) {
    p.applyMatrix4(content.matrixWorld);
    plotBox.expandByPoint(p);
  }
  const plotS = projectBoxBounds(plotBox, camera, viewport);
  const overlap = Math.min(geomS.bottom, plotS.bottom) - Math.max(geomS.top, plotS.top);
  return Math.max(0, overlap) / Math.max(plotS.height, 1);
}

/** Vertical span of chart geometry inside the plot band (content design units, 0–1). */
export function geometryPlotHeightCoverageFrac(cardRoot: THREE.Object3D, spec: CardSpec): number {
  const content = cardRoot.getObjectByName("chart-card-content");
  if (!content) return 0;
  const plotH = plotSizeU(spec).h;
  if (plotH < 1e-6) return 0;
  content.updateWorldMatrix(true, true);
  _inv.copy(content.matrixWorld).invert();
  const geom = new THREE.Box3();
  content.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.userData.chartBar) return;
    _wb.setFromObject(o);
    _wb.applyMatrix4(_inv);
    geom.union(_wb);
  });
  if (geom.isEmpty()) return 0;
  const pad = plotH * 0.05;
  const overlap = Math.min(geom.max.y, plotH - pad) - Math.max(geom.min.y, pad);
  return Math.max(0, overlap) / plotH;
}

/** Screen bounds for timeline marker meshes (3D ticks/orbs). */
export function timelineMarkerScreenBounds(
  cardRoot: THREE.Object3D,
  camera: THREE.PerspectiveCamera,
  viewport: { width: number; height: number },
): ScreenBounds[] {
  const out: ScreenBounds[] = [];
  cardRoot.updateWorldMatrix(true, true);
  cardRoot.traverse((o) => {
    if (!o.userData.timelineMarker) return;
    _wb.setFromObject(o);
    if (_wb.isEmpty()) return;
    out.push(projectBoxBounds(_wb, camera, viewport));
  });
  return out;
}

/** Card-local overlap fraction (robust to card tilt; ignores world decoration). */
export function geometryInsideCardPlotFrac(cardRoot: THREE.Object3D, spec: CardSpec): number {
  const geom = chartBarBoxInCardLocal(cardRoot);
  if (geom.isEmpty()) return 0;
  const plot = plotBoxInCardLocal(spec);
  const inter = boxIntersectionAreaXY(geom, plot);
  return inter / Math.max(boxAreaXY(geom), 1e-6);
}

function rectIntersectionArea(a: ScreenBounds, b: ScreenBounds): number {
  const il = Math.max(a.left, b.left);
  const ir = Math.min(a.right, b.right);
  const it = Math.max(a.top, b.top);
  const ib = Math.min(a.bottom, b.bottom);
  return Math.max(0, ir - il) * Math.max(0, ib - it);
}

/** Screen-space check (card vs geometry projection) for diagnostics. */
export function projectedGeometryInsideCardFrac(
  cardRoot: THREE.Object3D,
  camera: THREE.PerspectiveCamera,
  viewport: { width: number; height: number },
): { insideFrac: number; geometryScreen: ScreenBounds | null; cardScreen: ScreenBounds | null } {
  const spec = cardRoot.userData.cardSpec as CardSpec | undefined;
  if (spec) {
    const insideFrac = geometryInsideCardPlotFrac(cardRoot, spec);
    const geomBox = chartPlotGeometryWorldBox(cardRoot);
    const cardBox = cardBoundsBox(cardRoot);
    const cardScreen = projectBoxBounds(cardBox, camera, viewport);
    const geometryScreen = geomBox.isEmpty()
      ? null
      : projectBoxBounds(geomBox, camera, viewport);
    return { insideFrac, geometryScreen, cardScreen };
  }
  const geomBox = chartPlotGeometryWorldBox(cardRoot);
  if (geomBox.isEmpty()) {
    return { insideFrac: 0, geometryScreen: null, cardScreen: null };
  }
  const cardBox = cardBoundsBox(cardRoot);
  const cardScreen = projectBoxBounds(cardBox, camera, viewport);
  const geometryScreen = projectBoxBounds(geomBox, camera, viewport);
  const geomArea = Math.max(geometryScreen.width * geometryScreen.height, 1);
  const inside = rectIntersectionArea(cardScreen, geometryScreen) / geomArea;
  return { insideFrac: inside, geometryScreen, cardScreen };
}