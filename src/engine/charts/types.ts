import type * as THREE from "three";

export interface LabelPlacement {
  id: string;
  text: string;
  /** 0–1 in chart label stage */
  x: number;
  y: number;
  role: "axis" | "value" | "category" | "legend" | "title";
  priority: number;
}

export interface ChartBuildResult {
  root: THREE.Group;
  labels: LabelPlacement[];
  /** Per-frame update for animated charts (bar race). */
  tick?: (elapsedMs: number, arrival: number) => void;
  dispose: () => void;
}