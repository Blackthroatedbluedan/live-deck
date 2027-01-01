import type * as THREE from "three";
import type { SegmentFlightPaths } from "../src/engine/camera-flight.js";
import type { WorldChartPalette } from "../src/engine/charts/chart-palette.js";

/** Viewport metrics shared by world layout and camera fitting. */
export interface ViewportInfo {
  width: number;
  height: number;
  devicePixelRatio: number;
  /** Holo panel size in CSS pixels (used for fit + CSS3D). */
  panelPx: { width: number; height: number };
}

/** One camera stop in the 3D world — maps 1:1 to a slide index. */
export interface WorldStop {
  index: number;
  id: string;
  focus: THREE.Vector3;
  bounds: THREE.Box3;
  group?: THREE.Group;
  /** Parent for the slide holo-panel in world space. */
  panelMount?: THREE.Group;
  /** WebGL chart geometry for data slides. */
  chartMount?: THREE.Group;
  /** Accent color for this stop. */
  accent?: number;
  /** Slide at this index is a WebGL chart (clear stage from decor / dim stars). */
  chartStop?: boolean;
}

/** Camera pose for a stop at a given viewport. */
export interface CameraPose {
  position: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
  roll?: number;
}

export interface WorldTickContext {
  cameraPosition: THREE.Vector3;
  /** Unit direction the camera faces (world space). */
  cameraForward: THREE.Vector3;
  activeIndex: number;
  flying: boolean;
  flightProgress: number;
  transition: "warp" | "fly";
  warp?: { progress: number; streak: number };
  chartStageActive?: boolean;
  scatterStageActive?: boolean;
}

/**
 * Swappable world module: lays out N stops, provides decor/lighting,
 * and computes camera poses that frame each stop for any aspect ratio.
 */
export interface WorldModule {
  readonly id: string;
  readonly displayName: string;
  /** Optional 3D chart colour theme; dark-space omits this and uses engine defaults. */
  readonly chartPalette?: WorldChartPalette;
  /** Theme id for demos/docs (no trademarked course names). */
  readonly themeId?: string;

  /** Async setup (HDRI, etc.) before the first camera pose. */
  prepareScene?: (scene: THREE.Scene, renderer: THREE.WebGLRenderer) => Promise<void>;

  configureRenderer?: (renderer: THREE.WebGLRenderer) => void;

  build(
    scene: THREE.Scene,
    stopCount: number,
    options?: { seed?: number; chartStopMask?: boolean[] },
  ): WorldStop[];

  tick?(elapsed: number, stops: WorldStop[], ctx: WorldTickContext): void;

  getCameraPose(stop: WorldStop, viewport: ViewportInfo): CameraPose;

  /** Optional low-level fairway-style path between stops (timing still from main). */
  buildSegmentFlight?(
    from: CameraPose,
    to: CameraPose,
    fromStop: WorldStop,
    toStop: WorldStop,
    options?: { arcScale?: number },
  ): SegmentFlightPaths;

  dispose?(): void;
}