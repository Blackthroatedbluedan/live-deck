import { STATION_SPACING } from "./constants.js";

export interface StationPlan {
  /** Plan-view direction the slide panel faces (normalized xz). */
  panelLook: readonly [number, number];
  /** Extra camera lift (overview slides). */
  lift: number;
  /** Station role for decor (not slide content). */
  role: "intro" | "assembly" | "weld" | "qc" | "pack" | "ship" | "chart";
  chartLook?: readonly [number, number];
}

/** Match golf-style framing: camera south-west of the belt, looking along +X. */
const DOWN_LINE: readonly [number, number] = [0.22, -0.98];

const ROLES: StationPlan["role"][] = [
  "intro",
  "assembly",
  "assembly",
  "weld",
  "qc",
  "assembly",
  "chart",
  "pack",
  "chart",
  "chart",
  "chart",
  "chart",
  "chart",
  "ship",
];

export class LineLayout {
  readonly plans: StationPlan[];

  constructor(public readonly stopCount: number) {
    this.plans = [];
    for (let i = 0; i < stopCount; i++) {
      const last = i === stopCount - 1;
      const first = i === 0;
      const role = ROLES[i % ROLES.length] ?? "assembly";
      this.plans.push({
        panelLook: DOWN_LINE,
        lift: role === "chart" ? 0.85 : first || last ? 1.65 : 0.55,
        role: first ? "intro" : last ? "ship" : role,
        chartLook: [0, 1],
      });
    }
  }

  stopX(index: number): number {
    return index * STATION_SPACING;
  }

  lineLength(): number {
    return STATION_SPACING * this.stopCount + 40;
  }
}