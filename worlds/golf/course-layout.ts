import * as THREE from "three";
import { GOLF_CHART_DISC_TOP_Y, SEA_LEVEL, STOP_SPACING } from "./constants.js";

/**
 * Plan view of the course. The ocean is toward +z everywhere and chart cameras look toward +z,
 * so every chart has water behind it. Screen right is -x in those views.
 */
export type StopKind =
  | "headland-intro"
  | "bluff-agenda"
  | "par3-point"
  | "chasm-carry"
  | "bluff-edge"
  | "hourglass-par3"
  | "seawall-close";

export const STOP_KINDS: readonly StopKind[] = [
  "headland-intro",
  "bluff-agenda",
  "par3-point",
  "chasm-carry",
  "bluff-edge",
  "hourglass-par3",
  "seawall-close",
];

type Circle = readonly [x: number, z: number, r: number];

export interface StopPlan {
  /**
   * Coastline, x from -32 to 32, both ends at z = 15 so neighbours join. It may double back to form a
   * headland across an inlet, which turns a cliff face toward the camera.
   */
  coast: readonly (readonly [number, number])[];
  /** Circles blended into one organic outline. */
  green: readonly Circle[];
  bunkers: readonly (readonly Circle[])[];
  /** Fairway centre line with half width as the third value. */
  fairway: readonly Circle[];
  flag: readonly [number, number];
  cypress: readonly { at: readonly [number, number]; height: number; style: "umbrella" | "tall" }[];
  /** Centre and radius of a sandy cove at the waterline. */
  cove?: Circle;
  /** Panel mount, look direction (plan view) and extra camera height for text slides. */
  panel: { mount: readonly [number, number, number]; look: readonly [number, number]; lift: number };
}

const APPROACH: readonly Circle[] = [
  [1, -46, 8.5],
  [-1.5, -28, 8],
  [0.5, -14, 7.5],
  [0, -6, 7],
];

export const STOP_PLANS: Record<StopKind, StopPlan> = {
  "headland-intro": {
    coast: [[-32, 15], [-25, 10], [-18, 7], [-13, 11], [-8, 17], [1, 19], [9, 16], [13, 10], [18, 5], [25, 7], [32, 15]],
    green: [[-7.5, 1.6, 4.8], [-2.6, 2.6, 4.6]],
    bunkers: [[[-10.4, 7.6, 1.6], [-8.2, 8.6, 1.3]], [[4.6, 2.6, 1.7], [6.2, 4.4, 1.4]], [[-1.2, 9.4, 1.5], [1.2, 9.8, 1.2]]],
    fairway: [[7, -46, 8.5], [5.5, -24, 7.5], [3.5, -11, 6.5], [0, -4, 5.5]],
    flag: [-8.2, 2.4],
    cypress: [{ at: [-20.5, 1.5], height: 9, style: "umbrella" }],
    panel: { mount: [1, 5.4, -4.5], look: [-0.14, 1], lift: 2.1 },
  },
  "bluff-agenda": {
    coast: [[-32, 15], [-20, 16], [-10, 12], [0, 9], [10, 11], [20, 16], [32, 15]],
    green: [[24, 5, 5.5], [29, 7, 4.6]],
    bunkers: [[[17.4, 8.6, 1.7], [19.4, 10.2, 1.3]], [[21, -2.2, 2], [23.6, -3, 1.5]]],
    fairway: [[-26, -12, 8], [-8, -7, 8], [8, -3, 7.5], [18, 1, 6.5]],
    flag: [25, 6],
    cypress: [{ at: [12, -13], height: 9.5, style: "tall" }],
    panel: { mount: [-5, 5, -2.5], look: [0.82, 0.58], lift: 1.9 },
  },
  "par3-point": {
    coast: [[-32, 15], [-27, 5], [-20, -5], [-13.5, -2], [-11, 4], [-9.5, 9], [-5.5, 13.5], [0, 15], [5.5, 13.5], [9.5, 9], [11, 4], [13.5, -2], [20, -5], [27, 5], [32, 15]],
    green: [[-2, 0.4, 6], [2.6, 1.4, 5.8]],
    bunkers: [[[-6.9, 8.2, 1.4], [-5.2, 9.8, 1.2]], [[6, 8.8, 1.5], [4.2, 10.4, 1.1]]],
    fairway: APPROACH,
    flag: [4.9, 4.4],
    cypress: [],
    panel: { mount: [0, 5.2, -4.5], look: [0.1, 1], lift: 1.9 },
  },
  "chasm-carry": {
    coast: [[-32, 15], [-31, 24], [-24, 30], [-12, 30], [-4.5, 27], [-3.6, 23], [-9, 21], [-16, 20], [-21.5, 16.5], [-20, 12], [-13, 10.4], [-5, 11.6], [2, 11.4], [7, 8.6], [10, 2], [13, -6], [17, -13], [21, -15], [25, -10], [27, 1], [32, 15]],
    green: [[-2.5, 0, 5.8], [2.2, 0.6, 5.4]],
    bunkers: [[[-8.4, 3.4, 1.5], [-7.6, 5.4, 1.3]], [[6.6, -5.4, 1.5], [7.4, -7.2, 1.2]]],
    fairway: APPROACH,
    flag: [-4.6, 3.4],
    cypress: [],
    cove: [20.5, -11, 7],
    panel: { mount: [0, 5.2, -4.5], look: [0.35, 1], lift: 1.9 },
  },
  "bluff-edge": {
    coast: [[-32, 15], [-22, 7], [-12, 8.5], [-3, 11.5], [6, 15.5], [16, 18], [32, 15]],
    green: [[-2, 0.4, 6], [3, 1.4, 6]],
    bunkers: [[[9.2, 5.6, 1.7], [10.4, 7.4, 1.4]], [[-8.8, 2.8, 1.3], [-8.4, 4.6, 1.1]], [[2.4, 9.8, 1.4], [4.8, 10.4, 1.2]]],
    fairway: APPROACH,
    flag: [-4.8, 4.6],
    cypress: [{ at: [9.8, 13.2], height: 4.2, style: "umbrella" }],
    panel: { mount: [0, 5.2, -4.5], look: [0.3, 1], lift: 1.9 },
  },
  "hourglass-par3": {
    coast: [[-32, 15], [-25, 9], [-17, 3], [-12, 5], [-9.5, 11], [-3.5, 14.5], [4, 14.5], [9.5, 11], [12, 5], [18, 3], [25, 7], [32, 15]],
    green: [[-5, 1.8, 5], [0, 0, 4.6], [5.4, 0.8, 5]],
    bunkers: [[[-1.4, 7.4, 1.3], [0.8, 8, 1.5]], [[8, 7.2, 1.4], [6.4, 8.8, 1.2]], [[-7.8, 8.4, 1.4], [-6.2, 9.8, 1.1]]],
    fairway: APPROACH,
    flag: [5.2, 4.4],
    cypress: [],
    panel: { mount: [0, 5.2, -4.5], look: [-0.25, 1], lift: 1.9 },
  },
  "seawall-close": {
    coast: [[-32, 15], [-31, 24], [-22, 31], [-12, 31], [-7, 27.5], [-8, 22.5], [-14, 20.5], [-21, 19], [-25.5, 15.5], [-22, 11.8], [-12, 10], [-2, 8.5], [8, 9.5], [20, 13], [32, 15]],
    green: [[-27, 5, 5.6], [-22, 3.6, 4.8]],
    bunkers: [[[-17.4, 7, 1.7], [-15.4, 7.6, 1.3]], [[-20, -3.6, 1.9], [-17.4, -4.2, 1.4]]],
    fairway: [[30, -12, 8], [12, -8, 8], [-4, -3.5, 7.5], [-16, 1, 6.5]],
    flag: [-25, 5],
    cypress: [{ at: [-13.5, -1.5], height: 8.6, style: "tall" }],
    panel: { mount: [5, 5, -3.5], look: [-0.84, 0.55], lift: 1.9 },
  },
};

export function stopKindAt(index: number): StopKind {
  return STOP_KINDS[index % STOP_KINDS.length]!;
}

/** Value noise in [0, 1], identical on every run. */
export function valueNoise(x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fz = z - zi;
  const hash = (a: number, b: number) => {
    let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hash(xi, zi) + (hash(xi + 1, zi) - hash(xi, zi)) * u;
  const b = hash(xi, zi + 1) + (hash(xi + 1, zi + 1) - hash(xi, zi + 1)) * u;
  return a + (b - a) * v;
}

export function fbm(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(x, z) * amp;
    x = x * 2.03 + 17.1;
    z = z * 2.03 + 9.7;
    amp *= 0.5;
  }
  return sum / (1 - 0.5 ** octaves);
}

export function smoothstep(a: number, b: number, v: number): number {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Signed distance to blended circles, positive inside. */
function blobDistance(circles: readonly Circle[], x: number, z: number, blend: number): number {
  let d = Infinity;
  for (const [cx, cz, r] of circles) {
    const c = Math.hypot(x - cx, z - cz) - r;
    if (d === Infinity) {
      d = c;
      continue;
    }
    const h = Math.max(blend - Math.abs(d - c), 0) / blend;
    d = Math.min(d, c) - h * h * blend * 0.25;
  }
  return -d;
}

/** Signed distance to a tapered polyline, positive inside. */
function ribbonDistance(line: readonly Circle[], x: number, z: number): number {
  let best = -Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, az, ar] = line[i]!;
    const [bx, bz, br] = line[i + 1]!;
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.max(best, ar + (br - ar) * t - Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

export interface CoastSample {
  x: number;
  z: number;
  /** Unit normal pointing out to sea. */
  nx: number;
  nz: number;
  /** Distance along the coast. */
  s: number;
}

export interface TurfDistances {
  green: number;
  fairway: number;
  bunker: number;
}

const COAST_CELL = 0.5;
const COAST_REACH = 24;
export const LAND_MIN_Z = -46;
const FIELD_MAX_Z = 62;

export class CourseLayout {
  readonly stopCount: number;
  readonly minX = -128;
  readonly maxX: number;
  readonly coast: CoastSample[];
  readonly plans: StopPlan[];
  private readonly fieldW: number;
  private readonly fieldH: number;
  private readonly field: Float32Array;

  constructor(stopCount: number) {
    this.stopCount = stopCount;
    this.maxX = (stopCount - 1) * STOP_SPACING + 128;
    this.plans = Array.from({ length: stopCount }, (_, i) => STOP_PLANS[stopKindAt(i)]);
    this.coast = this.buildCoast();
    this.fieldW = Math.ceil((this.maxX - this.minX) / COAST_CELL) + 1;
    this.fieldH = Math.ceil((FIELD_MAX_Z - LAND_MIN_Z) / COAST_CELL) + 1;
    this.field = this.buildCoastField();
  }

  stopX(index: number): number {
    return index * STOP_SPACING;
  }

  private buildCoast(): CoastSample[] {
    const endX = (this.stopCount - 1) * STOP_SPACING;
    const pts: THREE.Vector3[] = [];
    const add = (x: number, z: number) => pts.push(new THREE.Vector3(x, 0, z));
    for (const [x, z] of [[-122, -70], [-116, -40], [-106, -14], [-92, 4], [-74, 12], [-54, 10], [-40, 13]] as const) add(x, z);
    this.plans.forEach((plan, i) => {
      const from = i === 0 ? 0 : 1;
      for (const [x, z] of plan.coast.slice(from)) add(i * STOP_SPACING + x, z);
    });
    for (const [x, z] of [[40, 13], [54, 10], [74, 13], [92, 6], [106, -12], [116, -40], [122, -70]] as const) add(endX + x, z);

    const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
    curve.arcLengthDivisions = pts.length * 24;
    const count = Math.round(curve.getLength() / 0.7);
    const raw = curve.getSpacedPoints(count);
    const wobble = raw.map((p, i) => {
      const a = raw[Math.max(0, i - 1)]!;
      const b = raw[Math.min(raw.length - 1, i + 1)]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const nx = -(b.z - a.z) / len;
      const nz = (b.x - a.x) / len;
      const d = (fbm(i * 0.11, 3.7, 4) - 0.5) * 2.6;
      return { x: p.x + nx * d, z: p.z + nz * d };
    });
    let s = 0;
    return wobble.map((p, i) => {
      const a = wobble[Math.max(0, i - 2)]!;
      const b = wobble[Math.min(wobble.length - 1, i + 2)]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      if (i > 0) s += Math.hypot(p.x - wobble[i - 1]!.x, p.z - wobble[i - 1]!.z);
      return { x: p.x, z: p.z, nx: -(b.z - a.z) / len, nz: (b.x - a.x) / len, s };
    });
  }

  private buildCoastField(): Float32Array {
    const { coast, fieldW, fieldH } = this;
    const field = new Float32Array(fieldW * fieldH);
    const binSize = 8;
    const binCount = Math.ceil((this.maxX - this.minX) / binSize) + 1;
    const bins: number[][] = Array.from({ length: binCount }, () => []);
    for (let i = 0; i < coast.length - 1; i++) {
      const lo = Math.floor((Math.min(coast[i]!.x, coast[i + 1]!.x) - COAST_REACH - this.minX) / binSize);
      const hi = Math.floor((Math.max(coast[i]!.x, coast[i + 1]!.x) + COAST_REACH - this.minX) / binSize);
      for (let b = Math.max(0, lo); b <= Math.min(binCount - 1, hi); b++) bins[b]!.push(i);
    }
    for (let gx = 0; gx < fieldW; gx++) {
      const x = this.minX + gx * COAST_CELL;
      const segs = bins[Math.min(binCount - 1, Math.floor((x - this.minX) / binSize))]!;
      const crossings: number[] = [];
      for (const i of segs) {
        const a = coast[i]!;
        const b = coast[i + 1]!;
        if (a.x <= x !== b.x <= x) crossings.push(a.z + ((x - a.x) / (b.x - a.x)) * (b.z - a.z));
      }
      for (let gz = 0; gz < fieldH; gz++) {
        const z = LAND_MIN_Z + gz * COAST_CELL;
        let best = COAST_REACH * COAST_REACH;
        for (const i of segs) {
          const a = coast[i]!;
          const b = coast[i + 1]!;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
          const ex = x - a.x - dx * t;
          const ez = z - a.z - dz * t;
          best = Math.min(best, ex * ex + ez * ez);
        }
        let above = 0;
        for (const c of crossings) if (c > z) above++;
        field[gz * fieldW + gx] = Math.sqrt(best) * (above % 2 === 1 ? 1 : -1);
      }
    }
    return field;
  }

  /** Distance to the cliff edge: positive on land, negative over water, clamped to 24. */
  coastDistance(x: number, z: number): number {
    const fx = Math.max(0, Math.min(this.fieldW - 1.001, (x - this.minX) / COAST_CELL));
    const fz = Math.max(0, Math.min(this.fieldH - 1.001, (z - LAND_MIN_Z) / COAST_CELL));
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const u = fx - ix;
    const v = fz - iz;
    const k = iz * this.fieldW + ix;
    const f = this.field;
    return (f[k]! * (1 - u) + f[k + 1]! * u) * (1 - v) + (f[k + this.fieldW]! * (1 - u) + f[k + this.fieldW + 1]! * u) * v;
  }

  turfDistances(x: number, z: number): TurfDistances {
    const i = Math.max(0, Math.min(this.stopCount - 1, Math.round(x / STOP_SPACING)));
    const plan = this.plans[i]!;
    const lx = x - i * STOP_SPACING;
    const wobble = (fbm(x * 0.3, z * 0.3, 2) - 0.5) * 0.7;
    let bunker = -Infinity;
    for (const b of plan.bunkers) bunker = Math.max(bunker, blobDistance(b, lx, z, 1.6));
    return {
      green: blobDistance(plan.green, lx, z, 6),
      fairway: ribbonDistance(plan.fairway, lx, z) + wobble,
      bunker: bunker + wobble * 0.5,
    };
  }

  /** Turf height. Level under charts, gently contoured on greens, rolling elsewhere, rounding over at the cliff edge. */
  height(x: number, z: number): number {
    const edge = this.coastDistance(x, z);
    const { green, bunker } = this.turfDistances(x, z);
    const i = Math.max(0, Math.min(this.stopCount - 1, Math.round(x / STOP_SPACING)));
    const stageDistance = Math.hypot((x - i * STOP_SPACING) / 1.15, z - 0.5);
    const roll = smoothstep(7, 18, stageDistance) * (1 - smoothstep(-5, 0.5, green));
    const swell = (fbm(x * 0.045 + 4, z * 0.06, 3) - 0.5) * 2.6 + (fbm(x * 0.15, z * 0.17 + 8, 2) - 0.5) * 0.5;
    // Greens undulate too, but stay level under the chart.
    const contour = (fbm(x * 0.13 + 31, z * 0.15 + 5, 2) - 0.5) * 1.1 * smoothstep(3.2, 8, stageDistance) * smoothstep(-2, 1, green);
    let y = GOLF_CHART_DISC_TOP_Y - 0.02 + swell * roll + contour;
    y -= smoothstep(0.4, -3.2, green) * 0.3 * (1 - smoothstep(0.6, 1, roll));
    y += smoothstep(-2, -0.2, bunker) * 0.1 - smoothstep(-0.5, 1.3, bunker) * 0.62;
    y -= (1 - smoothstep(0, 2.6, edge)) ** 2 * 0.55;
    if (edge < 0) y += edge * 2.4;
    return Math.max(y, SEA_LEVEL - 3);
  }

  isCove(x: number, z: number): number {
    let amount = 0;
    this.plans.forEach((plan, i) => {
      if (!plan.cove) return;
      const [cx, cz, r] = plan.cove;
      const d = Math.hypot(x - i * STOP_SPACING - cx, z - cz);
      amount = Math.max(amount, 1 - smoothstep(r * 0.6, r, d));
    });
    return amount;
  }
}
