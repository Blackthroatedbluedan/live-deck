import * as THREE from "three";
import type { CameraPose, PanelView, ViewportInfo } from "../../worlds/types.js";

const _mountPos = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _forward = new THREE.Vector3();

export interface PanelCameraResult {
  pose: CameraPose;
  /** Panel scale: world units per CSS pixel. */
  worldScale: number;
}

/**
 * Frame the holo panel at ~50–60% of the viewport short axis while leaving room for stop decor and nebula.
 */
export function computePanelCamera(
  panelMount: THREE.Object3D,
  stopGroup: THREE.Object3D,
  viewport: ViewportInfo,
  panelPx: { width: number; height: number },
  view: PanelView = { lift: 0, roll: -0.055 },
): PanelCameraResult {
  const fillFraction = view.fill ?? 0.56;
  stopGroup.updateWorldMatrix(true, false);
  panelMount.updateWorldMatrix(true, false);
  panelMount.getWorldPosition(_mountPos);

  const fovDeg = 44;
  const fovRad = (fovDeg * Math.PI) / 180;
  const halfV = fovRad / 2;
  const aspect = viewport.width / Math.max(viewport.height, 1);
  const halfH = Math.atan(Math.tan(halfV) * aspect);

  const { width: pxW, height: pxH } = panelPx;
  const dist = 8.2;

  let scale = (fillFraction * 2 * Math.tan(halfV) * dist) / Math.max(pxH, 1);
  const widthFrac = (pxW * scale) / (2 * dist * Math.tan(halfH));
  if (widthFrac > fillFraction * 1.05) {
    scale = (fillFraction * 2 * Math.tan(halfH) * dist) / Math.max(pxW, 1);
  }

  const quat = new THREE.Quaternion();
  stopGroup.getWorldQuaternion(quat);
  _forward.set(0, 0, 1).applyQuaternion(quat).normalize();
  _right.set(1, 0, 0).applyQuaternion(quat).normalize();
  _up.set(0, 1, 0).applyQuaternion(quat).normalize();

  const target = _mountPos
    .clone()
    .add(_up.clone().multiplyScalar(0.12))
    .add(_right.clone().multiplyScalar(-0.08));

  const position = _mountPos
    .clone()
    .add(_forward.multiplyScalar(dist))
    .add(_right.clone().multiplyScalar(1.05))
    .add(_up.clone().multiplyScalar(0.42 + view.lift));

  return {
    worldScale: scale,
    pose: {
      position,
      target,
      fov: fovDeg,
      roll: view.roll,
    },
  };
}

export function getPanelMountWorldPosition(stop: { panelMount?: THREE.Object3D }): THREE.Vector3 {
  const m = stop.panelMount;
  if (!m) return new THREE.Vector3();
  m.updateWorldMatrix(true, false);
  return m.getWorldPosition(new THREE.Vector3());
}