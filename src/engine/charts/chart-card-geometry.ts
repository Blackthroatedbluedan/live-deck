import * as THREE from "three";
import { projectBoxBounds, type ScreenBounds } from "../chart-screen-bounds.js";
import { cardBoundsBox } from "./chart-card-shell.js";
import { cardPlotRect, cardWorldSize, type CardSpec } from "./chart-card-space.js";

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

/** Card-local overlap fraction (robust to card tilt; ignores world decoration). */
export function geometryInsideCardPlotFrac(cardRoot: THREE.Object3D, spec: CardSpec): number {
  const content = cardRoot.getObjectByName("chart-card-content");
  if (!content) return 0;
  cardRoot.updateWorldMatrix(true, true);
  _inv.copy(cardRoot.matrixWorld).invert();
  const geom = new THREE.Box3();
  content.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (!o.userData.chartBar) return;
    _wb.setFromObject(o);
    _wb.applyMatrix4(_inv);
    geom.union(_wb);
  });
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