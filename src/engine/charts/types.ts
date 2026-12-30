import type * as THREE from "three";

export interface LabelPlacement {
  id: string;
  text: string;
  x: number;
  y: number;
  role: "value" | "category" | "axis" | "legend" | "title";
  priority: number;
}

export interface ChartBuildResult {
  root: THREE.Group;
  labels: LabelPlacement[];
  tick?: (elapsedMs: number, arrival: number) => void;
  getBounds: () => THREE.Box3;
  getRaceState?: () => { period: string; progress: number };
  dispose: () => void;
}