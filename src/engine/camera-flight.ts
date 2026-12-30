import * as THREE from "three";
import type { CameraPose } from "../../worlds/types.js";
import { easeInOutCubic } from "./camera-fit.js";

export interface FlightKeyframe {
  t: number;
  pose: CameraPose;
}

/**
 * Build a smooth camera path between slide stops using Catmull-Rom through positions,
 * with look-at targets interpolated separately.
 */
export function buildFlightPath(
  poses: CameraPose[],
  samplesPerSegment = 24,
): { positions: THREE.CatmullRomCurve3; targets: THREE.CatmullRomCurve3 } {
  const positions = poses.map((p) => p.position.clone());
  const targets = poses.map((p) => p.target.clone());

  if (positions.length === 1) {
    const p = positions[0]!;
    const t = targets[0]!;
    return {
      positions: new THREE.CatmullRomCurve3([p, p.clone().add(new THREE.Vector3(0, 0, 0.01))]),
      targets: new THREE.CatmullRomCurve3([t, t.clone()]),
    };
  }

  const densePos: THREE.Vector3[] = [];
  const denseTar: THREE.Vector3[] = [];
  const posCurve = new THREE.CatmullRomCurve3(positions, false, "centripetal");
  const tarCurve = new THREE.CatmullRomCurve3(targets, false, "centripetal");
  const segments = (positions.length - 1) * samplesPerSegment;

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    densePos.push(posCurve.getPoint(u));
    denseTar.push(tarCurve.getPoint(u));
  }

  return {
    positions: new THREE.CatmullRomCurve3(densePos),
    targets: new THREE.CatmullRomCurve3(denseTar),
  };
}

export function sampleFlight(
  paths: ReturnType<typeof buildFlightPath>,
  fromIndex: number,
  toIndex: number,
  progress: number,
  totalStops: number,
): CameraPose {
  const n = totalStops;
  if (n <= 1) {
    return {
      position: paths.positions.getPoint(0),
      target: paths.targets.getPoint(0),
      fov: 50,
    };
  }

  const fromT = fromIndex / (n - 1);
  const toT = toIndex / (n - 1);
  const segT = fromT + (toT - fromT) * easeInOutCubic(progress);

  return {
    position: paths.positions.getPoint(segT),
    target: paths.targets.getPoint(segT),
    fov: 50,
  };
}