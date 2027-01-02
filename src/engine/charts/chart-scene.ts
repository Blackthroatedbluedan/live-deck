import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { WorldChartPalette } from "./chart-palette.js";
import { chartSolidMaterial, emissiveMat } from "./theme.js";

/** Normalised chart stage — all geometry is authored inside this box (+ floor). */
export const STAGE_W = 10;
export const STAGE_H = 6;
export const CHART_W = 9;
export const CHART_PLOT_H = 5.05;
export const CHART_FLOOR_Y = 0.32;

/** Inset from each plot edge (0–1 along span) — keeps phone bars off screen edges. */
export function chartSideMargin01(viewportWidth = 1440): number {
  return viewportWidth < 420 ? 0.2 : 0;
}

/** Screen-left → screen-right in t ∈ [0, 1] (chart mount faces the camera). */
export function chartXSpan01(t: number, margin01 = 0): number {
  const m = Math.max(0, Math.min(0.35, margin01));
  const u = m + t * (1 - 2 * m);
  return CHART_W / 2 - u * CHART_W;
}

/** Evenly spaced slot centers; index 0 is the leftmost column on screen. */
export function chartSlotX(index: number, count: number, margin01 = 0): number {
  return chartXSpan01((index + 0.5) / Math.max(count, 1), margin01);
}
/** @deprecated use CHART_PLOT_H */
export const CHART_H = CHART_PLOT_H;

export const STAGE_CONTENT_BOX = new THREE.Box3(
  new THREE.Vector3(-CHART_W / 2, CHART_FLOOR_Y - 0.05, -0.72),
  new THREE.Vector3(CHART_W / 2, CHART_FLOOR_Y + CHART_PLOT_H + 0.22, 0.72),
);

const _corner = new THREE.Vector3();

export function stageBoxWorldCorners(chartMount: THREE.Object3D, out: THREE.Vector3[]): THREE.Vector3[] {
  chartMount.updateWorldMatrix(true, false);
  out.length = 0;
  const { min, max } = STAGE_CONTENT_BOX;
  const pts = [
    [min.x, min.y, min.z],
    [max.x, min.y, min.z],
    [max.x, max.y, min.z],
    [min.x, max.y, min.z],
    [min.x, min.y, max.z],
    [max.x, min.y, max.z],
    [max.x, max.y, max.z],
    [min.x, max.y, max.z],
  ] as const;
  for (const [x, y, z] of pts) {
    _corner.set(x, y, z).applyMatrix4(chartMount.matrixWorld);
    out.push(_corner.clone());
  }
  return out;
}

export function createChartStage(
  accent: number,
  opts?: { backdropOpacity?: number },
): THREE.Group {
  const stage = new THREE.Group();
  stage.name = "chart-stage";

  const hemi = new THREE.HemisphereLight(0xb8dcff, 0x0a0618, 1.15);
  hemi.position.set(0, 8, 4);
  hemi.userData.excludeBounds = true;
  stage.add(hemi);

  const key = new THREE.DirectionalLight(0xffffff, 0.85);
  key.position.set(5, 14, 8);
  key.userData.excludeBounds = true;
  stage.add(key);

  const fill = new THREE.DirectionalLight(0x88aaff, 0.35);
  fill.position.set(-6, 4, 10);
  fill.userData.excludeBounds = true;
  stage.add(fill);

  const backdropOpacity = opts?.backdropOpacity ?? 0.9;
  const backdrop = new THREE.Mesh(
    new THREE.CircleGeometry(STAGE_W * 0.56, 64),
    new THREE.MeshBasicMaterial({
      color: 0x02040e,
      transparent: true,
      opacity: Math.min(0.94, backdropOpacity + 0.02),
      depthWrite: true,
    }),
  );
  backdrop.rotation.x = -Math.PI / 2;
  backdrop.position.set(0, CHART_FLOOR_Y + 0.002, -0.02);
  backdrop.userData.excludeBounds = true;
  stage.add(backdrop);

  const grid = new THREE.GridHelper(STAGE_W + 0.4, 16, 0x4a7ab5, 0x1e3050);
  grid.position.set(0, CHART_FLOOR_Y - 0.006, 0);
  grid.renderOrder = -2;
  grid.userData.excludeBounds = true;
  const gridMats = Array.isArray(grid.material) ? grid.material : [grid.material];
  for (const mat of gridMats) {
    mat.depthWrite = false;
    mat.transparent = true;
    mat.opacity = 0.38;
  }
  stage.add(grid);

  const rim = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.PlaneGeometry(CHART_W, 0.04)),
    new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: 0.45 }),
  );
  rim.position.set(0, CHART_FLOOR_Y, 0);
  rim.rotation.x = -Math.PI / 2;
  rim.userData.excludeBounds = true;
  stage.add(rim);

  return stage;
}

function matteBarMaterials(baseColor: number, palette?: WorldChartPalette): THREE.Material[] {
  const side = new THREE.Color(baseColor);
  const topLerp = palette?.studioBars ? 0.44 : 0.38;
  const top = side.clone().lerp(new THREE.Color(0xffffff), topLerp);
  const edge = side.clone().multiplyScalar(0.9);
  const mk = (c: THREE.Color) =>
    new THREE.MeshStandardMaterial({
      color: c,
      roughness: 0.48,
      metalness: 0.1,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
    });
  const mSide = mk(side);
  const mTop = mk(top);
  const mEdge = mk(edge);
  return [mEdge, mEdge, mTop, mSide, mSide, mSide];
}

export function barMaterials(baseColor: number, palette?: WorldChartPalette): THREE.Material[] {
  if (palette?.materialStyle === "matte") return matteBarMaterials(baseColor, palette);

  const side = new THREE.Color(baseColor);
  const top = side.clone().lerp(new THREE.Color(0xffffff), 0.42);
  const edge = side.clone().multiplyScalar(0.88);
  const mk = (c: THREE.Color, emissiveIntensity: number) =>
    new THREE.MeshStandardMaterial({
      color: c,
      emissive: c.clone(),
      emissiveIntensity,
      metalness: 0.12,
      roughness: 0.48,
      flatShading: false,
    });
  const mSide = mk(side, 0.88);
  const mTop = mk(top, 1.05);
  const mEdge = mk(edge, 0.72);
  return [mEdge, mEdge, mTop, mSide, mSide, mSide];
}

function barCornerRadius(w: number, h: number, d: number): number {
  return Math.min(0.12, w * 0.1, h * 0.08, d * 0.14);
}

export function makeBarMesh(
  w: number,
  h: number,
  d: number,
  color: number,
  opts?: { flatBottom?: boolean; palette?: WorldChartPalette },
): THREE.Mesh {
  const geo =
    opts?.flatBottom
      ? new THREE.BoxGeometry(w, h, d)
      : new RoundedBoxGeometry(w, h, d, 4, barCornerRadius(w, h, d));
  const mesh = new THREE.Mesh(geo, barMaterials(color, opts?.palette));
  mesh.position.y = CHART_FLOOR_Y + h / 2;
  mesh.userData.barHeight = h;
  mesh.userData.chartBar = true;
  return mesh;
}

export function makeSolidMesh(
  geometry: THREE.BufferGeometry,
  color: number,
  opts?: { chartBar?: boolean; palette?: WorldChartPalette },
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    geometry,
    opts?.palette?.materialStyle === "matte"
      ? chartSolidMaterial(color, opts.palette, 1.15)
      : emissiveMat(color, 1.15),
  );
  if (opts?.chartBar) mesh.userData.chartBar = true;
  return mesh;
}

export function make3dLabel(
  text: string,
  kind: "value" | "category" | "axis",
  priority: number,
): CSS2DObject {
  const el = document.createElement("div");
  el.className = `chart-3d-label chart-3d-label-${kind}`;
  el.textContent = text;
  el.dataset.layoutId = `3d-${kind}-${text.slice(0, 12)}`;
  el.dataset.layoutPriority = String(priority);
  const obj = new CSS2DObject(el);
  obj.center.set(0.5, kind === "value" ? 1 : 0);
  return obj;
}

function barHalfHeight(mesh: THREE.Mesh): number {
  const h = mesh.userData.barHeight;
  return typeof h === "number" ? h / 2 : 0.25;
}

export function attachValueLabel(mesh: THREE.Mesh, text: string, yPad = 0.14) {
  const lb = make3dLabel(text, "value", 9);
  lb.position.set(0, barHalfHeight(mesh) + yPad, 0);
  mesh.add(lb);
}

export function attachCategoryLabel(mesh: THREE.Mesh, text: string, d: number) {
  const lb = make3dLabel(text, "category", 8);
  lb.position.set(0, -barHalfHeight(mesh) - 0.16, d / 2 + 0.1);
  mesh.add(lb);
}

export function attachCategoryLabelWrap(mesh: THREE.Mesh, text: string, d: number) {
  const lb = make3dLabel(text, "category", 8);
  lb.element.classList.add("chart-3d-label-wrap");
  lb.center.set(0.5, 1);
  lb.position.set(0, -barHalfHeight(mesh) - 0.06, d / 2 + 0.12);
  mesh.add(lb);
}

export function tagCategoryIndex(obj: THREE.Object3D, index: number) {
  obj.userData.chartCategoryIndex = index;
}

export function tagNumericAxisIndex(obj: THREE.Object3D, index: number) {
  obj.userData.chartNumericAxisIndex = index;
}