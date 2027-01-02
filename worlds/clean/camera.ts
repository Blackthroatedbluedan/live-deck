import * as THREE from "three";
import type { CameraPose } from "../types.js";

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface View {
  width: number;
  height: number;
}

/** A camera pose plus a lens shift (in NDC), which moves the picture without tilting it. */
export interface StudioPose extends CameraPose {
  shiftX?: number;
  shiftY?: number;
}

export interface Angles {
  /** Degrees the camera sits above the subject. */
  elev: number;
  /** Degrees the camera sits to the right of the subject. */
  yaw: number;
  /** Keep the camera square to the chart, so baselines stay level and uprights stay vertical. */
  level?: boolean;
}

export const FOV = 30;
/** Every chart is scaled so the camera rests at this distance; moves between slides stay short. */
export const REST_DISTANCE = 30;

export function applyPose(cam: THREE.PerspectiveCamera, pose: StudioPose, view: View) {
  cam.fov = pose.fov;
  cam.aspect = view.width / view.height;
  const dist = pose.position.distanceTo(pose.target);
  cam.near = Math.max(0.05, dist * 0.05);
  cam.far = dist * 12;
  cam.position.copy(pose.position);
  cam.up.set(0, 1, 0);
  cam.lookAt(pose.target);
  cam.updateProjectionMatrix();
  cam.projectionMatrix.elements[8] = -(pose.shiftX ?? 0);
  cam.projectionMatrix.elements[9] = -(pose.shiftY ?? 0);
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  cam.updateMatrixWorld(true);
}

const tmp = new THREE.Vector3();

export function toScreen(p: THREE.Vector3, cam: THREE.Camera, view: View): { x: number; y: number } {
  tmp.copy(p).project(cam);
  return { x: (tmp.x * 0.5 + 0.5) * view.width, y: (-tmp.y * 0.5 + 0.5) * view.height };
}

export function screenBounds(points: THREE.Vector3[], cam: THREE.Camera, view: View): Rect {
  const r = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const p of points) {
    const s = toScreen(p, cam, view);
    r.left = Math.min(r.left, s.x);
    r.right = Math.max(r.right, s.x);
    r.top = Math.min(r.top, s.y);
    r.bottom = Math.max(r.bottom, s.y);
  }
  return r;
}

/**
 * Finds the camera pose that fits `points` inside `rect`.
 * `alignY` 0 pins the content to the top of the rect, 1 to the bottom.
 */
export function fitPose(points: THREE.Vector3[], rect: Rect, view: View, angles: Angles, alignY = 0.5): StudioPose {
  const e = THREE.MathUtils.degToRad(angles.elev);
  const y = THREE.MathUtils.degToRad(angles.yaw);
  const back = new THREE.Vector3(Math.sin(y) * Math.cos(e), Math.sin(e), Math.cos(y) * Math.cos(e));
  const box = new THREE.Box3().setFromPoints(points);
  const centre = box.getCenter(new THREE.Vector3());
  const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  let dist = (box.getSize(new THREE.Vector3()).length() / tan) * 0.8 + 1;
  const cam = new THREE.PerspectiveCamera();
  const rw = Math.max(10, rect.right - rect.left);
  const rh = Math.max(10, rect.bottom - rect.top);
  let shiftX = 0;
  let shiftY = 0;
  const pose = (): StudioPose => {
    const position = centre.clone().addScaledVector(back, dist);
    // Stay above the tallest object so every top face shows.
    if (angles.level) position.y = Math.max(position.y, box.max.y + dist * (angles.elev > 10 ? 0.1 : 0.06));
    const target = angles.level ? new THREE.Vector3(position.x, position.y, position.z - dist) : centre.clone();
    return { position, target, fov: FOV, shiftX, shiftY };
  };

  for (let i = 0; i < 12; i++) {
    applyPose(cam, pose(), view);
    const b = screenBounds(points, cam, view);
    const bw = Math.max(1, b.right - b.left);
    const bh = Math.max(1, b.bottom - b.top);
    const k = Math.max(bw / rw, bh / rh);
    if (i < 11) {
      dist *= k;
      shiftX /= k;
      shiftY /= k;
      applyPose(cam, pose(), view);
    }
    const c = screenBounds(points, cam, view);
    const wantX = (rect.left + rect.right) / 2;
    const wantY = rect.top + (c.bottom - c.top) / 2 + (rh - (c.bottom - c.top)) * alignY;
    shiftX += ((wantX - (c.left + c.right) / 2) / view.width) * 2;
    shiftY -= ((wantY - (c.top + c.bottom) / 2) / view.height) * 2;
  }
  return pose();
}

export function easeInOut(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOut(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 3);
}
