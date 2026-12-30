import * as THREE from "three";
import type { CameraPose, ViewportInfo } from "../../worlds/types.js";

export interface FitOptions {
  margin?: number;
  minDistance?: number;
  fov?: number;
}

/**
 * Fit a bounding box into the viewport region not covered by the text panel.
 * Uses vertical/horizontal FOV math (see findings doc).
 */
export function fitCameraToBox(
  bounds: THREE.Box3,
  focus: THREE.Vector3,
  viewport: ViewportInfo,
  options: FitOptions = {},
): CameraPose {
  const margin = options.margin ?? 1.12;
  const minDistance = options.minDistance ?? 3;
  const fovDeg = options.fov ?? 50;
  const fovRad = (fovDeg * Math.PI) / 180;

  const { width, height, textPanelFraction } = viewport;
  const portrait = height >= width;

  let viewW = width;
  let viewH = height;
  if (portrait) {
    viewH = height * (1 - textPanelFraction);
  } else {
    viewW = width * (1 - textPanelFraction);
  }

  const aspect = viewW / Math.max(viewH, 1);
  const halfV = fovRad / 2;
  const halfH = Math.atan(Math.tan(halfV) * aspect);

  const size = new THREE.Vector3();
  bounds.getSize(size);
  const halfWidth = (size.x / 2) * margin;
  const halfHeight = (size.y / 2) * margin;
  const halfDepth = (size.z / 2) * margin;

  const distV = halfHeight / Math.tan(halfV);
  const distH = halfWidth / Math.tan(halfH);
  const dist = Math.max(distV, distH, minDistance) + halfDepth * 0.5;

  const center = new THREE.Vector3();
  bounds.getCenter(center);

  const offset = focus.clone().sub(center);
  const viewDir = new THREE.Vector3(0.35, 0.18, 1).normalize();
  const position = center.clone().add(viewDir.multiplyScalar(dist)).add(offset);

  return {
    position,
    target: center.clone(),
    fov: fovDeg,
  };
}

/** Smooth damp for camera transitions (no GSAP). */
export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function lerpCamera(
  from: CameraPose,
  to: CameraPose,
  t: number,
): CameraPose {
  const e = easeInOutCubic(Math.max(0, Math.min(1, t)));
  return {
    position: from.position.clone().lerp(to.position, e),
    target: from.target.clone().lerp(to.target, e),
    fov: from.fov + (to.fov - from.fov) * e,
  };
}