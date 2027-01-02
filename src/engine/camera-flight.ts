import * as THREE from "three";
import type { CameraPose } from "../../worlds/types.js";
import { easeInOutCubic } from "./camera-fit.js";

export interface FlightPathSet {
  segment: THREE.CatmullRomCurve3;
  target: THREE.CatmullRomCurve3;
  fromIndex: number;
  toIndex: number;
}

export type SegmentFlightPaths = Omit<FlightPathSet, "fromIndex" | "toIndex">;

/**
 * Dramatic arc between two stops with an outward swoop and extra samples for banking.
 */
export function buildSegmentFlight(
  from: CameraPose,
  to: CameraPose,
  options?: { arcScale?: number; seed?: number },
): Omit<FlightPathSet, "fromIndex" | "toIndex"> {
  const arc = options?.arcScale ?? 1;
  const mid = from.position.clone().lerp(to.position, 0.5);
  const up = new THREE.Vector3(0, 1, 0);
  const travel = to.position.clone().sub(from.position);
  const side = new THREE.Vector3().crossVectors(travel, up).normalize();
  if (side.lengthSq() < 0.01) side.set(1, 0, 0);
  const lift = new THREE.Vector3().crossVectors(side, travel.normalize()).normalize();

  const swoop = mid
    .clone()
    .add(side.multiplyScalar((4 + travel.length() * 0.15) * arc))
    .add(lift.multiplyScalar(2.5 * arc))
    .add(new THREE.Vector3(0, 1.8 * arc, 0));

  const nearFrom = from.position.clone().lerp(swoop, 0.35);
  const nearTo = to.position.clone().lerp(swoop, 0.35);

  const positions = [from.position, nearFrom, swoop, nearTo, to.position];
  const targetMid = from.target.clone().lerp(to.target, 0.5);
  const targets = [
    from.target,
    from.target.clone().lerp(targetMid, 0.4),
    targetMid,
    to.target.clone().lerp(targetMid, 0.4),
    to.target,
  ];

  return {
    segment: new THREE.CatmullRomCurve3(positions, false, "centripetal"),
    target: new THREE.CatmullRomCurve3(targets, false, "centripetal"),
  };
}

export function sampleSegmentFlight(
  paths: Omit<FlightPathSet, "fromIndex" | "toIndex">,
  progress: number,
  from: CameraPose,
  to: CameraPose,
): CameraPose {
  const e = easeInOutCubic(Math.max(0, Math.min(1, progress)));
  const position = paths.segment.getPoint(e);
  const target = paths.target.getPoint(e);

  const eps = 0.02;
  const p0 = paths.segment.getPoint(Math.max(0, e - eps));
  const p1 = paths.segment.getPoint(Math.min(1, e + eps));
  const tangent = p1.clone().sub(p0).normalize();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(tangent, worldUp).normalize();
  const bank = Math.atan2(right.y, right.length()) * 0.55 * Math.sin(e * Math.PI);

  return {
    position,
    target,
    fov: THREE.MathUtils.lerp(from.fov, to.fov, e),
    roll: THREE.MathUtils.lerp(from.roll ?? 0, to.roll ?? 0, e) + bank,
  };
}

/** Global tour path for ambient motion / long jumps (optional). */
export function buildTourPath(poses: CameraPose[]): THREE.CatmullRomCurve3 {
  if (poses.length <= 1) {
    const p = poses[0]?.position ?? new THREE.Vector3();
    return new THREE.CatmullRomCurve3([p, p.clone().add(new THREE.Vector3(0, 0.1, 0))]);
  }
  return new THREE.CatmullRomCurve3(
    poses.map((p) => p.position.clone()),
    false,
    "centripetal",
  );
}