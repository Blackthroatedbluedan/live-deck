import * as THREE from "three";
import type { CameraPose, ViewportInfo } from "../../../worlds/types.js";
import type { PanelCameraResult } from "../panel-camera.js";
import { CARD_TILT_DEG, cardWorldSize, type CardSpec } from "./chart-card-space.js";
import type { ChartHudLayoutOptions } from "./chart-hud-layout.js";
import { chartHudMargins } from "./chart-hud-layout.js";

const TARGET_FILL = 0.86;
const FOV_DEG = 40;
const _target = new THREE.Vector3();
const _pos = new THREE.Vector3();

const _box = new THREE.Box3();

/** Fixed card bounds group (child of chartMount) — use for contain-fit camera. */
export function createCardBoundsMesh(spec: CardSpec): THREE.Mesh {
  const { w, h } = cardWorldSize(spec);
  const geo = new THREE.BoxGeometry(w, h, 0.15);
  const mat = new THREE.MeshBasicMaterial({ visible: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "chart-card-bounds";
  mesh.position.set(0, h / 2, 0);
  mesh.userData.chartCardBounds = true;
  return mesh;
}

function cardCornersWorld(cardMount: THREE.Object3D, spec: CardSpec, out: THREE.Vector3[]): THREE.Vector3[] {
  const bounds = cardMount.getObjectByName("chart-card-bounds") as THREE.Mesh | undefined;
  cardMount.updateWorldMatrix(true, true);
  out.length = 0;
  if (bounds) {
    _box.setFromObject(bounds);
  } else {
    const { w, h } = cardWorldSize(spec);
    const center = new THREE.Vector3(0, h / 2, 0).applyMatrix4(cardMount.matrixWorld);
    const size = new THREE.Vector3(w, h, 0.2);
    _box.setFromCenterAndSize(center, size);
  }
  const { min, max } = _box;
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
    out.push(new THREE.Vector3(x, y, z));
  }
  return out;
}

/** Analytic contain-fit camera for the fixed card bounds mesh. */
export function computeCardCameraPose(
  chartMount: THREE.Object3D,
  spec: CardSpec,
  viewport: ViewportInfo,
  layout: ChartHudLayoutOptions,
): PanelCameraResult {
  const margins = chartHudMargins(viewport, layout);
  const corners: THREE.Vector3[] = [];
  cardCornersWorld(chartMount, spec, corners);
  const worldBox = new THREE.Box3().setFromPoints(corners);
  _target.copy(worldBox.getCenter(new THREE.Vector3()));
  const size = worldBox.getSize(new THREE.Vector3());
  const availW = viewport.width * (1 - margins.left - margins.right);
  const availH = viewport.height * (1 - margins.top - margins.bottom);
  const elevDeg = layout.elevationDeg ?? CARD_TILT_DEG;
  const elev = (elevDeg * Math.PI) / 180;
  const fovRad = (FOV_DEG * Math.PI) / 180;
  const aspect = viewport.width / Math.max(viewport.height, 1);
  const distForW =
    (size.x / 2) / (Math.tan(fovRad / 2) * aspect * Math.max(availW / viewport.width, 0.2));
  const distForH = (size.y / 2) / (Math.tan(fovRad / 2) * Math.max(availH / viewport.height, 0.2));
  const dist = Math.max(distForW, distForH) * 0.955;
  _pos.copy(_target);
  _pos.y += Math.sin(elev) * dist;
  _pos.z += Math.cos(elev) * dist;
  return {
    worldScale: 0.001,
    pose: {
      position: _pos.clone(),
      target: _target.clone(),
      fov: FOV_DEG,
      roll: 0,
    },
  };
}

/** Nudge camera distance so the card meets viewport contain-fill targets. */
export function refineCardFillPose(
  pose: CameraPose,
  chartMount: THREE.Object3D,
  spec: CardSpec,
  camera: THREE.PerspectiveCamera,
  viewport: { width: number; height: number },
): void {
  for (let i = 0; i < 40; i++) {
    camera.position.copy(pose.position);
    camera.fov = pose.fov;
    camera.updateProjectionMatrix();
    camera.lookAt(pose.target);
    camera.updateMatrixWorld(true);
    const fill = projectedCardFillFraction(chartMount, spec, camera, viewport);
  const primary = spec.portrait ? fill.widthFrac : fill.heightFrac;
  const secondary = spec.portrait ? fill.heightFrac : fill.widthFrac;
    if (primary >= TARGET_FILL - 0.02 && secondary <= 0.96) return;
    const dir = pose.position.clone().sub(pose.target);
    const dist = Math.max(dir.length(), 0.35);
    dir.normalize();
    let scale = 1;
    if (primary < TARGET_FILL) scale = primary < TARGET_FILL * 0.55 ? 0.78 : 0.88;
    else if (secondary > 0.96) scale = 1.07;
    pose.position.copy(pose.target).addScaledVector(dir, dist * scale);
  }
}

export function projectedCardFillFraction(
  chartMount: THREE.Object3D,
  spec: CardSpec,
  camera: THREE.PerspectiveCamera,
  viewport: { width: number; height: number },
): { widthFrac: number; heightFrac: number; areaFrac: number } {
  const corners: THREE.Vector3[] = [];
  cardCornersWorld(chartMount, spec, corners);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of corners) {
    const ndc = p.clone().project(camera);
    const sx = ((ndc.x + 1) / 2) * viewport.width;
    const sy = ((1 - ndc.y) / 2) * viewport.height;
    minX = Math.min(minX, sx);
    maxX = Math.max(maxX, sx);
    minY = Math.min(minY, sy);
    maxY = Math.max(maxY, sy);
  }
  const w = Math.max(0, maxX - minX);
  const h = Math.max(0, maxY - minY);
  return {
    widthFrac: w / viewport.width,
    heightFrac: h / viewport.height,
    areaFrac: (w * h) / (viewport.width * viewport.height),
  };
}