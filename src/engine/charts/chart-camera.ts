import * as THREE from "three";
import type { ViewportInfo } from "../../../worlds/types.js";
import type { PanelCameraResult } from "../panel-camera.js";

const _center = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();

/** Head-on framing for 3D charts — upright bars, ~fillFraction of viewport short axis. */
export function computeChartCamera(
  chartMount: THREE.Object3D,
  viewport: ViewportInfo,
  chartSpan = 4.85,
): PanelCameraResult {
  const aspect = viewport.width / Math.max(viewport.height, 1);
  const fillFraction = aspect < 0.72 ? 0.68 : aspect > 1.85 ? 0.94 : 0.87;
  chartMount.updateWorldMatrix(true, false);
  chartMount.getWorldPosition(_center);

  _forward.set(0, 0, 1).transformDirection(chartMount.matrixWorld).normalize();
  const worldUp = new THREE.Vector3(0, 1, 0);
  _right.crossVectors(_forward, worldUp);
  if (_right.lengthSq() < 1e-8) _right.set(1, 0, 0);
  else _right.normalize();
  _up.crossVectors(_right, _forward).normalize();

  const fovDeg = 36;
  const fovRad = (fovDeg * Math.PI) / 180;
  const dist = chartSpan / (2 * Math.tan(fovRad / 2) * fillFraction);

  const position = _center
    .clone()
    .addScaledVector(_forward, dist)
    .addScaledVector(_up, chartSpan * 0.26);

  const target = _center.clone().addScaledVector(_up, chartSpan * 0.06);

  return {
    worldScale: 0.001,
    pose: {
      position,
      target,
      fov: fovDeg,
      roll: 0,
    },
  };
}