import * as THREE from "three";
import type { CameraPose, ViewportInfo } from "../../worlds/types.js";

export interface FitOptions {
  margin?: number;
  minDistance?: number;
  fov?: number;
  /** World-space width/height of holo panel at this stop. */
  panelWorld?: { width: number; height: number };
}

/**
 * Fit structure + holo panel into the full viewport using vertical/horizontal FOV math.
 */
export function fitCameraToBox(
  bounds: THREE.Box3,
  focus: THREE.Vector3,
  viewport: ViewportInfo,
  options: FitOptions = {},
): CameraPose {
  const margin = options.margin ?? 1.14;
  const minDistance = options.minDistance ?? 4;
  const fovDeg = options.fov ?? 48;
  const fovRad = (fovDeg * Math.PI) / 180;

  const aspect = viewport.width / Math.max(viewport.height, 1);
  const halfV = fovRad / 2;
  const halfH = Math.atan(Math.tan(halfV) * aspect);

  const fitBox = bounds.clone();
  if (options.panelWorld) {
    const pw = options.panelWorld.width;
    const ph = options.panelWorld.height;
    const panelBox = new THREE.Box3(
      new THREE.Vector3(-pw / 2, -ph / 2, 0),
      new THREE.Vector3(pw / 2, ph / 2, 0.2),
    );
    panelBox.translate(focus.clone().add(new THREE.Vector3(0, 0.15, 2.4)));
    fitBox.union(panelBox);
  }

  const size = new THREE.Vector3();
  fitBox.getSize(size);
  const halfWidth = (size.x / 2) * margin;
  const halfHeight = (size.y / 2) * margin;
  const halfDepth = (size.z / 2) * margin;

  const distV = halfHeight / Math.tan(halfV);
  const distH = halfWidth / Math.tan(halfH);
  const dist = Math.max(distV, distH, minDistance) + halfDepth * 0.35;

  const center = new THREE.Vector3();
  fitBox.getCenter(center);

  const viewDir = new THREE.Vector3(0.22, 0.12, 1).normalize();
  const position = center.clone().add(viewDir.multiplyScalar(dist));

  return {
    position,
    target: center.clone().lerp(focus, 0.35),
    fov: fovDeg,
    roll: 0,
  };
}

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function easeOutQuart(t: number): number {
  return 1 - Math.pow(1 - t, 4);
}

export function lerpCamera(from: CameraPose, to: CameraPose, t: number): CameraPose {
  const e = easeInOutCubic(Math.max(0, Math.min(1, t)));
  return {
    position: from.position.clone().lerp(to.position, e),
    target: from.target.clone().lerp(to.target, e),
    fov: from.fov + (to.fov - from.fov) * e,
    roll: (from.roll ?? 0) + ((to.roll ?? 0) - (from.roll ?? 0)) * e,
  };
}

/** Convert panel CSS px to approximate world units at a given distance. */
export function panelWorldSize(panelPx: { width: number; height: number }, fovDeg: number, dist: number): {
  width: number;
  height: number;
} {
  const fovRad = (fovDeg * Math.PI) / 180;
  const worldH = 2 * Math.tan(fovRad / 2) * dist;
  const pxPerUnit = panelPx.height / (worldH * 0.48);
  return {
    width: panelPx.width / pxPerUnit,
    height: panelPx.height / pxPerUnit,
  };
}