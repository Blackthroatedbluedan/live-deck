import * as THREE from "three";
import type { ViewportInfo } from "../../../worlds/types.js";
import type { PanelCameraResult } from "../panel-camera.js";
import { chartHudMargins, largeLaptopPieActive, type ChartHudLayoutOptions } from "./chart-hud-layout.js";
import {
  stageBoxWorldCorners,
} from "./chart-scene.js";
import { projectedCoverage, projectPointsBounds } from "../chart-screen-bounds.js";

const _forward = new THREE.Vector3();
const _up = new THREE.Vector3();
const _back = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _corners: THREE.Vector3[] = [];
const _meshBox = new THREE.Box3();
const _toFrame = new THREE.Matrix4();

const ELEV_DEG = 11;
const FOV_DEG = 40;
const FIT_CAMERA = new THREE.PerspectiveCamera(FOV_DEG, 1, 0.05, 280);

function expandInFrame(box: THREE.Box3, object: THREE.Object3D, toFrame: THREE.Matrix4): void {
  object.traverse((o) => {
    const geometry = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (!geometry) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    _meshBox.copy(geometry.boundingBox!).applyMatrix4(_toFrame.multiplyMatrices(toFrame, o.matrixWorld));
    box.union(_meshBox);
  });
}

/**
 * Corners of the chart's fit box. The box is aligned to the chart rather than the world, so a chart
 * is framed the same whichever way its stop faces. Empty when the chart has no geometry yet.
 */
export function chartFitCorners(chartMount: THREE.Object3D, chartRoot: THREE.Object3D): THREE.Vector3[] {
  chartMount.updateWorldMatrix(true, false);
  chartRoot.updateWorldMatrix(true, true);
  const turn = chartMount.getWorldQuaternion(new THREE.Quaternion());
  const toFrame = new THREE.Matrix4().makeRotationFromQuaternion(turn.clone().invert());
  const box = new THREE.Box3();
  chartRoot.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.userData.excludeBounds) return;
    expandInFrame(box, o, toFrame);
  });
  if (box.isEmpty()) return [];
  box.expandByScalar(0.12);
  return boxCorners(projectionFitBox(box)).map((corner) => corner.applyQuaternion(turn));
}

/** Front-face-heavy bounds so elevation does not inflate projected AABB as much. */
function projectionFitBox(worldBox: THREE.Box3): THREE.Box3 {
  const center = worldBox.getCenter(new THREE.Vector3());
  const size = worldBox.getSize(new THREE.Vector3());
  const footprint = Math.max(size.x, size.y, size.z * 2.2);
  const depth = Math.max(size.z, footprint * 0.14, 0.1);
  return new THREE.Box3().setFromCenterAndSize(
    center,
    new THREE.Vector3(footprint * 0.98, footprint * 0.94, depth),
  );
}

function boxCorners({ min, max }: THREE.Box3): THREE.Vector3[] {
  return [
    new THREE.Vector3(min.x, min.y, min.z),
    new THREE.Vector3(max.x, min.y, min.z),
    new THREE.Vector3(max.x, max.y, min.z),
    new THREE.Vector3(min.x, max.y, min.z),
    new THREE.Vector3(min.x, min.y, max.z),
    new THREE.Vector3(max.x, min.y, max.z),
    new THREE.Vector3(max.x, max.y, max.z),
    new THREE.Vector3(min.x, max.y, max.z),
  ];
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

function elevationRad(
  layout: ChartHudLayoutOptions,
  worldId?: string,
  viewport?: ViewportInfo,
): number {
  let deg = layout.elevationDeg ?? ELEV_DEG;
  const shortWide =
    viewport && viewport.height < 460 && viewport.width > viewport.height * 1.05;
  if (worldId === "assembly" && shortWide) deg = 26;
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
  viewport: ViewportInfo,
  layout: ChartHudLayoutOptions,
  targetWorld: THREE.Vector3,
  worldId?: string,
): number {
  const margins = chartHudMargins(viewport, layout);
  const elevRad = elevationRad(layout, worldId, viewport);

  // Opposite corners of the box.
  const radius = corners[0]!.distanceTo(corners[6]!) / 2;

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
    if (shortWide) dist *= worldId === "assembly" ? 0.64 : 0.86;
    else if (viewport.height < 460) dist *= 1.48;
    else dist *= 1.18;
  }

  if (layout.pieChart) {
    dist *= viewport.width < 420 ? 0.8 : largeLaptopPieActive(layout, viewport) ? 0.4 : 0.66;
  }

  const shortWide = viewport.height < 460 && viewport.width > viewport.height * 1.05;
  if (worldId === "assembly" && shortWide && !layout.pieChart) dist *= 1.55;

  return dist;
}

function buildPose(
  chartMount: THREE.Object3D,
  corners: THREE.Vector3[],
  viewport: ViewportInfo,
  layout: ChartHudLayoutOptions,
  worldId?: string,
): PanelCameraResult {
  const elevRad = elevationRad(layout, worldId, viewport);
  const targetWorld = corners[0]!.clone().lerp(corners[6]!, 0.5);
  const margins = chartHudMargins(viewport, layout);
  const vw = viewport.width;
  const vh = viewport.height;
  const availCx = (margins.left * vw + (vw - margins.right * vw)) / 2;
  const availCy = (margins.top * vh + (vh - margins.bottom * vh)) / 2;
  chartMount.updateWorldMatrix(true, false);
  _up.set(0, 1, 0).transformDirection(chartMount.matrixWorld).normalize();
  _forward.set(1, 0, 0).transformDirection(chartMount.matrixWorld).normalize();
  const panScale = vh < 520 ? 0.0024 : 0.0011;
  const shortWide = vh < 460 && vw > vh * 1.05;
  targetWorld.addScaledVector(_up, (availCy - vh / 2) * panScale);
  targetWorld.addScaledVector(_forward, (availCx - vw / 2) * panScale);
  if (worldId === "assembly" && layout.barRace && shortWide) {
    targetWorld.addScaledVector(_up, -0.85);
    targetWorld.addScaledVector(_forward, 0.35);
  }
  const bestDist = fitCameraDistance(chartMount, corners, viewport, layout, targetWorld, worldId);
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
  worldId?: string,
): PanelCameraResult {
  stageBoxWorldCorners(chartMount, _corners);
  return buildPose(chartMount, _corners, viewport, layout, worldId);
}

/** Re-fit once chart geometry exists — uses mesh world bounds. */
export function computeChartCameraForContent(
  chartMount: THREE.Object3D,
  chartRoot: THREE.Object3D,
  viewport: ViewportInfo,
  layout: ChartHudLayoutOptions,
  worldId?: string,
): PanelCameraResult {
  let boundsRoot: THREE.Object3D = chartRoot;
  if (layout.pieChart) {
    const pieOnly = chartRoot.getObjectByName("pie-geometry");
    if (pieOnly) boundsRoot = pieOnly;
  }
  const corners = chartFitCorners(chartMount, boundsRoot);
  if (!corners.length) return computeChartCamera(chartMount, viewport, layout, worldId);
  return buildPose(chartMount, corners, viewport, layout, worldId);
}