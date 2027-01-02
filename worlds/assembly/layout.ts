import * as THREE from "three";
import type { CameraPose } from "../types.js";
import type { SegmentFlightPaths } from "../../src/engine/camera-flight.js";

export type Screen = "portrait" | "landscape" | "laptop";

export function screenOf(width: number, height: number): Screen {
  if (height < 460 && width > height * 1.05) return "landscape";
  return width / Math.max(height, 1) < 0.85 ? "portrait" : "laptop";
}

/** The hall runs along z. Products and the tour travel toward -z; the camera keeps to the aisle on the +x side. */
export const HALL_END = 40;
export const LINE_X = -3.5;
export const BELT_Y = 0.85;
export const LINE_START = 30;
export const LINE_END = -22;
export const WELD_Z = 12;
export const PACK_Z = -9;
/** Clear aisle the camera flies along. */
export const AISLE_X = 0.5;

export type ShotKind = "opening" | "closing" | "station" | "display" | "turntable";

export interface Station {
  index: number;
  kind: ShotKind;
  z: number;
}

const TEXT = new Set(["title", "section", "bullets", "two-column", "quote", "image", "kpi", "closing"]);

export function planStations(count: number, types: string[]): Station[] {
  const first = WELD_Z + 3;
  const last = -16;
  const inner = Math.max(count - 2, 1);
  return Array.from({ length: count }, (_, index) => {
    const type = types[index] ?? "title";
    const chart = !TEXT.has(type);
    const t = inner === 1 ? 0.3 : (index - 1) / (inner - 1);
    let kind: ShotKind = type === "pie" ? "turntable" : chart ? "display" : "station";
    if (!chart && index === 0) kind = "opening";
    else if (!chart && index === count - 1) kind = "closing";
    const z = kind === "opening" ? 30 : kind === "closing" ? -30 : THREE.MathUtils.lerp(first, last, THREE.MathUtils.clamp(t, 0, 1));
    return { index, kind, z };
  });
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** [x, y, dz, yaw°, pitch°]; positive yaw turns toward -x. */
type Shot = [number, number, number, number, number];
const SHOTS: Record<Exclude<ShotKind, "opening" | "closing">, Record<Screen, Shot>> = {
  station: { laptop: [1.0, 2.0, 5, 46, -5], landscape: [1.0, 2.0, 5, 48, -5], portrait: [0.2, 2.3, 5, 26, -14] },
  display: { laptop: [1.4, 3.0, 7, 2, -9], landscape: [1.4, 3.0, 7, 2, -9], portrait: [0.2, 3.6, 7, 14, -20] },
  turntable: { laptop: [1.5, 6, 6, 6, -38], landscape: [1.5, 6, 6, 6, -38], portrait: [0.5, 6, 6, 8, -40] },
};

export function stationPose(s: Station, width: number, height: number): CameraPose {
  const screen = screenOf(width, height);
  const fov = screen === "portrait" ? 70 : screen === "landscape" ? 50 : 54;
  const tall = screen === "portrait";
  if (s.kind === "opening") {
    return tall ? { position: v(2.5, 8.8, 37), target: v(LINE_X, 0, 17), fov } : { position: v(7.5, 8.6, 37), target: v(LINE_X - 0.5, 0.5, 13), fov };
  }
  if (s.kind === "closing") {
    return tall ? { position: v(2.5, 8.8, -37), target: v(LINE_X - 0.5, 0, -18), fov } : { position: v(7.5, 8.6, -37), target: v(LINE_X - 1, 0.5, -14), fov };
  }
  const [x, y, dz, yawDeg, pitchDeg] = SHOTS[s.kind][screen];
  const yaw = THREE.MathUtils.degToRad(yawDeg);
  const pitch = THREE.MathUtils.degToRad(pitchDeg);
  const from = v(x, y, s.z + dz);
  const dir = v(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  return { position: from, target: from.clone().addScaledVector(dir, 8), fov };
}

/** Glides along the clear aisle, rising a little on the way. */
export function flightBetween(from: CameraPose, to: CameraPose): SegmentFlightPaths {
  const a = from.position.clone();
  const b = to.position.clone();
  const span = Math.abs(b.z - a.z);
  const dir = Math.sign(b.z - a.z) || -1;
  const cruise = Math.min(Math.max(Math.min(a.y, b.y) + 1.2, 3.6), 6.5);
  const pts = [a];
  if (span > 4) {
    const ease = Math.min(span * 0.3, 6);
    pts.push(v(THREE.MathUtils.lerp(a.x, AISLE_X, 0.8), THREE.MathUtils.lerp(a.y, cruise, 0.6), a.z + dir * ease));
    if (span > 16) pts.push(v(AISLE_X, cruise, (a.z + b.z) / 2));
    pts.push(v(THREE.MathUtils.lerp(b.x, AISLE_X, 0.8), THREE.MathUtils.lerp(b.y, cruise, 0.6), b.z - dir * ease));
  } else {
    pts.push(a.clone().lerp(b, 0.5).add(v(0, 0.4, 0)));
  }
  pts.push(b);
  const segment = new THREE.CatmullRomCurve3(pts, false, "centripetal");

  const da = from.target.clone().sub(a);
  const db = to.target.clone().sub(b);
  const ahead = v(-0.5, -0.22, dir * 0.85).normalize();
  const targets = [from.target.clone()];
  for (const t of [0.25, 0.5, 0.75]) {
    const base = da.clone().normalize().lerp(db.clone().normalize(), t);
    const d = base.addScaledVector(ahead, Math.sin(t * Math.PI) * 1.2).normalize();
    targets.push(segment.getPoint(t).addScaledVector(d, THREE.MathUtils.lerp(da.length(), db.length(), t)));
  }
  targets.push(to.target.clone());
  return { segment, target: new THREE.CatmullRomCurve3(targets, false, "centripetal") };
}
