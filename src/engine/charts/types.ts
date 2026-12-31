import type * as THREE from "three";
import type { CardSpec } from "./chart-card-space.js";

export interface LabelPlacement {
  id: string;
  text: string;
  x: number;
  y: number;
  role: "value" | "category" | "axis" | "legend" | "title";
  priority: number;
}

export interface ChartBuildOptions {
  width: number;
  height: number;
}

export interface ChartBuildResult {
  root: THREE.Group;
  labels: LabelPlacement[];
  cardSpec?: CardSpec;
  expectedDataLabelCount?: number;
  tick?: (elapsedMs: number, arrival: number) => void;
  getBounds: () => THREE.Box3;
  getRaceState?: () => { period: string; progress: number };
  dispose: () => void;
}