import * as THREE from "three";
import type { ViewportInfo } from "../../../worlds/types.js";
import type { PanelCameraResult } from "../panel-camera.js";
import { chartHudMargins, largeLaptopPieActive, type ChartHudLayoutOptions } from "./chart-hud-layout.js";
import {
  CHART_FLOOR_Y,
  CHART_PLOT_H,
  STAGE_CONTENT_BOX,
  stageBoxWorldCorners,
} from "./chart-scene.js";
import { projectedCoverage, projectPointsBounds } from "../chart-screen-bounds.js";

const _target = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _up = new THREE.Vector3();
const _back = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _corners: THREE.Vector3[] = [];
const _boxCorner = new THREE.Vector3();

const ELEV_DEG = 11;
const FOV_DEG = 40;
const FIT_CAMERA = new THREE.PerspectiveCamera(FOV_DEG, 1, 0.05, 280);

export function chartContentWorldBox(chartRoot: THREE.Object3D): THREE.Box3 {
  const box = new THREE.Box3();
  chartRoot.updateWorldMatrix(true, true);
  chartRoot.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (o.userData.excludeBounds) return;
    box.expandByObject(o);
  });
  if (!box.isEmpty()) {
    box.expandByScalar(0.12);
    return box;
  }
  return new THREE.Box3();
}

/** Front-face-heavy bounds so elevation does not inflate projected AABB as much. */
export function projectionFitBox(worldBox: THREE.Box3): THREE.Box3 {
  const center = worldBox.getCenter(new THREE.Vector3());
  const size = worldBox.getSize(new THREE.Vector3());
  const footprint = Math.max(size.x, size.y, size.z * 2.2);
  const depth = Math.max(size.z, footprint * 0.14, 0.1);
  return new THREE.Box3().setFromCenterAndSize(
    center,
    new THREE.Vector3(footprint * 0.98, footprint * 0.94, depth),
  );
}

function worldBoxCorners(box: THREE.Box3, out: THREE.Vector3[]): THREE.Vector3[] {
  out.length = 0;
  const { min, max } = box;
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
    _boxCorner.set(x, y, z);
    out.push(_boxCorner.clone());
  }
  return out;
}

function poseFromMount(
  chartMount: THREE.Object3D,
  dist: number,
  elevRad: number,
  targetWorld: THREE.Vector3,
): { position: THREE.Vector3; target: THREE.Vector3 } {
  chartMount.updateWorldMatrix(true, false);

  _forward.set(0, 0, 1).transformDirection(chartMount.matrixWorld).normalize();
  _up.set(0, 1, 0).transformDirection(chartMount.matrixWorld).normalize();
  _back.copy(_forward).negate();

  _pos.copy(targetWorld);
  _pos.addScaledVector(_back, Math.cos(elevRad) * dist);
  _pos.addScaledVector(_up, Math.sin(elevRad) * dist);

  return { position: _pos.clone(), target: targetWorld.clone() };
}

function defaultTargetWorld(chartMount: THREE.Object3D): THREE.Vector3 {
  chartMount.updateWorldMatrix(true, false);
  return _target.set(0, CHART_FLOOR_Y + CHART_PLOT_H * 0.48, 0).applyMatrix4(chartMount.matrixWorld);
}

function elevationRad(layout: ChartHudLayoutOptions): number {
  const deg = layout.elevationDeg ?? ELEV_DEG;
  return (deg * Math.PI) / 180;
}

function scoreFitWorld(
  corners: THREE.Vector3[],
  targetWorld: THREE.Vector3,
  chartMount: THREE.Object3D,
  viewport: ViewportInfo,
  dist: number,
  elevRad: number,
  margins: { left: number; top: number; right: number; bottom: number },
): { insideFrac: number; availFrac: number; screenW: number; screenH: number } {
  const { position, target } = poseFromMount(chartMount, dist, elevRad, targetWorld);
  FIT_CAMERA.aspect = viewport.width / Math.max(viewport.height, 1);
  FIT_CAMERA.fov = FOV_DEG;
  FIT_CAMERA.position.copy(position);
  FIT_CAMERA.up.set(0, 1, 0);
  FIT_CAMERA.updateProjectionMatrix();
  FIT_CAMERA.lookAt(target);

  const screen = projectPointsBounds(corners, FIT_CAMERA, viewport);
  const cov = projectedCoverage(screen, viewport, margins);
  return {
    insideFrac: cov.insideViewportFrac,
    availFrac: cov.availableAreaFrac,
    screenW: screen.width,
    screenH: screen.height,
  };
}

function fitCameraDistance(
  chartMount: THREE.Object3D,
  corners: THREE.Vector3[],
  worldBox: THREE.Box3,
  viewport: ViewportInfo,
  layout: ChartHudLayoutOptions,
  targetWorld: THREE.Vector3,
): number {
  const margins = chartHudMargins(viewport, layout);
  const elevRad = elevationRad(layout);

  const radius = worldBox.isEmpty()
    ? STAGE_CONTENT_BOX.getBoundingSphere(new THREE.Sphere()).radius *
      chartMount.getWorldScale(new THREE.Vector3()).x
    : worldBox.getBoundingSphere(new THREE.Sphere()).radius;

  const fovRad = (FOV_DEG * Math.PI) / 180;
  const availW = 1 - margins.left - margins.right;
  const availH = 1 - margins.top - margins.bottom;
  const fill = Math.min(availW, availH) * 0.55;
  let dist = radius / (Math.tan(fovRad / 2) * Math.max(fill, 0.28));
  dist *= 0.92;

  const vw = viewport.width;
  const vh = viewport.height;
  for (let pass = 0; pass < 28; pass++) {
    const s = scoreFitWorld(corners, targetWorld, chartMount, viewport, dist, elevRad, margins);
    const areaFrac = (s.screenW * s.screenH) / Math.max(vw * vh, 1);
    const done =
      s.insideFrac >= 0.975 &&
      s.availFrac >= 0.44 &&
      areaFrac >= 0.35;
    if (done) break;
    if (s.insideFrac < 0.975) dist *= 1.05;
    else dist *= 0.86;
  }

  if (layout.barRace) {
    const shortWide =
      viewport.height < 460 && viewport.width > viewport.height * 1.05;
    if (shortWide) dist *= 0.86;
    else if (viewport.height < 460) dist *= 1.48;
    else dist *= 1.18;
  }

  if (layout.pieChart) {
    dist *= viewport.width < 420 ? 0.8 : largeLaptopPieActive(layout, viewport) ? 0.4 : 0.66;
  }

  return dist;
}

function buildPose(
  chartMount: THREE.Object3D,
  corners: THREE.Vector3[],
  worldBox: THREE.Box3,
  viewport: ViewportInfo,
  layout: ChartHudLayoutOptions,
): PanelCameraResult {
  const elevRad = elevationRad(layout);
  let targetWorld = worldBox.isEmpty()
    ? defaultTargetWorld(chartMount)
    : worldBox.getCenter(new THREE.Vector3());
  const margins = chartHudMargins(viewport, layout);
  const vw = viewport.width;
  const vh = viewport.height;
  const availCx = (margins.left * vw + (vw - margins.right * vw)) / 2;
  const availCy = (margins.top * vh + (vh - margins.bottom * vh)) / 2;
  chartMount.updateWorldMatrix(true, false);
  _up.set(0, 1, 0).transformDirection(chartMount.matrixWorld).normalize();
  _forward.set(1, 0, 0).transformDirection(chartMount.matrixWorld).normalize();
  targetWorld = targetWorld.clone();
  const panScale = vh < 520 ? 0.0024 : 0.0011;
  targetWorld.addScaledVector(_up, (availCy - vh / 2) * panScale);
  targetWorld.addScaledVector(_forward, (availCx - vw / 2) * panScale);
  const bestDist = fitCameraDistance(chartMount, corners, worldBox, viewport, layout, targetWorld);
  const { position, target } = poseFromMount(chartMount, bestDist, elevRad, targetWorld);
  return {
    worldScale: 0.001,
    pose: {
      position,
      target,
      fov: FOV_DEG,
      roll: 0,
    },
  };
}

/** Fit the normalised stage box (before chart meshes are known). */
export function computeChartCamera(
  chartMount: THREE.Object3D,
  viewport: ViewportInfo,
  layout: ChartHudLayoutOptions,
): PanelCameraResult {
  stageBoxWorldCorners(chartMount, _corners);
  const worldBox = new THREE.Box3().setFromPoints(_corners);
  return buildPose(chartMount, _corners, worldBox, viewport, layout);
}

/** Re-fit once chart geometry exists — uses mesh world bounds. */
export function computeChartCameraForContent(
  chartMount: THREE.Object3D,
  chartRoot: THREE.Object3D,
  viewport: ViewportInfo,
  layout: ChartHudLayoutOptions,
): PanelCameraResult {
  let boundsRoot: THREE.Object3D = chartRoot;
  if (layout.pieChart) {
    const pieOnly = chartRoot.getObjectByName("pie-geometry");
    if (pieOnly) boundsRoot = pieOnly;
  }
  const worldBox = chartContentWorldBox(boundsRoot);
  if (worldBox.isEmpty()) {
    return computeChartCamera(chartMount, viewport, layout);
  }
  const fitBox = projectionFitBox(worldBox);
  worldBoxCorners(fitBox, _corners);
  return buildPose(chartMount, _corners, fitBox, viewport, layout);
}