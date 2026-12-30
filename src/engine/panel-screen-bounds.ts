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

/** Project holo panel corners (CSS px plane) to screen coordinates. */
export function projectPanelBounds(
  panelObject: THREE.Object3D,
  camera: THREE.PerspectiveCamera,
  panelCssPx: { width: number; height: number },
  viewport: { width: number; height: number },
): ScreenBounds {
  panelObject.updateWorldMatrix(true, false);
  const hw = panelCssPx.width / 2;
  const hh = panelCssPx.height / 2;
  const locals = [
    [-hw, hh, 0],
    [hw, hh, 0],
    [hw, -hh, 0],
    [-hw, -hh, 0],
  ] as const;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const [x, y, z] of locals) {
    _corner.set(x, y, z).applyMatrix4(panelObject.matrixWorld);
    _corner.project(camera);
    const sx = (_corner.x * 0.5 + 0.5) * viewport.width;
    const sy = (-_corner.y * 0.5 + 0.5) * viewport.height;
    minX = Math.min(minX, sx);
    maxX = Math.max(maxX, sx);
    minY = Math.min(minY, sy);
    maxY = Math.max(maxY, sy);
  }

  const width = maxX - minX;
  const height = maxY - minY;
  const vw = viewport.width;
  const vh = viewport.height;
  const margin = 6;
  const onScreen =
    width > 48 &&
    height > 48 &&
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