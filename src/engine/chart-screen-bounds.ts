import * as THREE from "three";

const _corner = new THREE.Vector3();

export interface ScreenBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  onScreen: boolean;
}

/** Project an axis-aligned box (world) to screen pixels. */
export function projectBoxBounds(
  box: THREE.Box3,
  camera: THREE.PerspectiveCamera,
  viewport: { width: number; height: number },
): ScreenBounds {
  const corners = [
    new THREE.Vector3(box.min.x, box.min.y, box.min.z),
    new THREE.Vector3(box.max.x, box.min.y, box.min.z),
    new THREE.Vector3(box.max.x, box.max.y, box.min.z),
    new THREE.Vector3(box.min.x, box.max.y, box.min.z),
    new THREE.Vector3(box.min.x, box.min.y, box.max.z),
    new THREE.Vector3(box.max.x, box.min.y, box.max.z),
    new THREE.Vector3(box.max.x, box.max.y, box.max.z),
    new THREE.Vector3(box.min.x, box.max.y, box.max.z),
  ];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const c of corners) {
    _corner.copy(c).project(camera);
    if (!Number.isFinite(_corner.x) || !Number.isFinite(_corner.y)) continue;
    const sx = (_corner.x * 0.5 + 0.5) * viewport.width;
    const sy = (-_corner.y * 0.5 + 0.5) * viewport.height;
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
    minX = Math.min(minX, sx);
    maxX = Math.max(maxX, sx);
    minY = Math.min(minY, sy);
    maxY = Math.max(maxY, sy);
  }

  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
    return {
      left: 0,
      top: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
      centerX: viewport.width / 2,
      centerY: viewport.height / 2,
      onScreen: false,
    };
  }

  const width = maxX - minX;
  const height = maxY - minY;
  const vw = viewport.width;
  const vh = viewport.height;
  const margin = 4;
  const onScreen =
    width > 32 &&
    height > 32 &&
    maxX > margin &&
    minX < vw - margin &&
    maxY > margin &&
    minY < vh - margin;

  return {
    left: minX,
    top: minY,
    right: maxX,
    bottom: maxY,
    width,
    height,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
    onScreen,
  };
}

/** Fraction of viewport covered by the on-screen portion of a screen rect (0–1). */
export function visibleViewportFraction(screen: ScreenBounds, viewport: { width: number; height: number }): {
  areaFrac: number;
  centerX: number;
  centerY: number;
  onScreen: boolean;
} {
  const vw = viewport.width;
  const vh = viewport.height;
  const margin = 4;
  const left = Math.max(screen.left, margin);
  const top = Math.max(screen.top, margin);
  const right = Math.min(screen.right, vw - margin);
  const bottom = Math.min(screen.bottom, vh - margin);
  const w = Math.max(0, right - left);
  const h = Math.max(0, bottom - top);
  const areaFrac = (w * h) / Math.max(vw * vh, 1);
  const onScreen = w > 32 && h > 32;
  return {
    areaFrac,
    centerX: w > 0 ? (left + right) / 2 : screen.centerX,
    centerY: h > 0 ? (top + bottom) / 2 : screen.centerY,
    onScreen,
  };
}