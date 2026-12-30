import * as THREE from "three";
import type { CameraPose, ViewportInfo } from "../../worlds/types.js";

const _mountPos = new THREE.Vector3();

export interface PanelCameraResult {
  pose: CameraPose;
  /** CSS3D scale: world units per CSS pixel. */
  worldScale: number;
}

/**
 * Frame the holo panel as the hero: ~68% of the shorter viewport axis, camera centered on mount.
 */
export function computePanelCamera(
  panelMount: THREE.Object3D,
  stopGroup: THREE.Object3D,
  viewport: ViewportInfo,
  fillFraction = 0.78,
): PanelCameraResult {
  stopGroup.updateWorldMatrix(true, false);
  panelMount.updateWorldMatrix(true, false);
  panelMount.getWorldPosition(_mountPos);

  const fovDeg = 38;
  const fovRad = (fovDeg * Math.PI) / 180;
  const halfV = fovRad / 2;
  const aspect = viewport.width / Math.max(viewport.height, 1);
  const halfH = Math.atan(Math.tan(halfV) * aspect);

  const { width: pxW, height: pxH } = viewport.panelPx;

  const dist = 4.6;
  let scale = (fillFraction * 2 * Math.tan(halfV) * dist) / pxH;
  const widthFrac = (pxW * scale) / (2 * dist * Math.tan(halfH));
  if (widthFrac > fillFraction * 1.02) {
    scale = (fillFraction * 2 * Math.tan(halfH) * dist) / pxW;
  }

  const quat = new THREE.Quaternion();
  stopGroup.getWorldQuaternion(quat);
  const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(quat).normalize();

  const position = _mountPos.clone().add(forward.multiplyScalar(dist));

  return {
    worldScale: scale,
    pose: {
      position,
      target: _mountPos.clone(),
      fov: fovDeg,
      roll: 0,
    },
  };
}

export function getPanelMountWorldPosition(stop: { panelMount?: THREE.Object3D }): THREE.Vector3 {
  const m = stop.panelMount;
  if (!m) return new THREE.Vector3();
  m.updateWorldMatrix(true, false);
  return m.getWorldPosition(new THREE.Vector3());
}