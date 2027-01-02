import type * as THREE from "three";
import type { Slide } from "../src/schema/deck.js";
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
  panelView?: PanelView;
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

/** How the engine should render a world. Anything omitted keeps the engine default. */
export interface WorldRendering {
  /** Tone-mapping exposure once the camera has landed. */
  exposure?: number;
  /** false renders straight to the multisampled canvas, without bloom. */
  postFx?: boolean;
  /** Replaces the engine's lower device-pixel-ratio cap on small screens. */
  maxPixelRatio?: number;
  cameraFar?: number;
  /** false leaves charts lit by the world's own sun. */
  chartStageLights?: boolean;
  /** Larger chart text with a dark outline, for bright backgrounds. */
  outlinedLabels?: boolean;
  /** Fit laptop pies so the ring spans 45-50% of the width, as on phones. */
  largeLaptopPie?: boolean;
}

/** Adjusts the text-panel camera for one stop. */
export interface PanelView {
  /** Extra camera height, in world units, so the view looks down over the scene. */
  lift: number;
  /** Camera roll in radians. */
  roll: number;
  /** Share of the viewport the panel fills along its limiting axis. Default 0.56. */
  fill?: number;
}

/** What the engine hands a world that lays out its own charts. */
export interface StagedChart {
  stop: WorldStop;
  slide: Slide;
  mount: THREE.Group;
  root: THREE.Group;
  camera: THREE.PerspectiveCamera;
  hud: HTMLElement;
  /** Projects the chart's labels to the page. */
  drawLabels: () => void;
}

/**
 * Optional layout owned by a world. The camera stays at `getCameraPose`, and the world sizes and places
 * the chart or text panel in front of it. Flights always follow `buildSegmentFlight`.
 */
export interface WorldStage {
  flyMs: number;
  /** World units per CSS pixel of the text panel. */
  panelScale(fov: number, height: number): number;
  panelLimits(width: number, height: number): { width: number; min: number; max: number };
  /** `landing` is the pose the flight ends on while it is under way. */
  placePanel(panel: THREE.Object3D, camera: THREE.PerspectiveCamera, landing: CameraPose | null, size: { width: number; height: number }): void;
  prepareChart(root: THREE.Group, slide: Slide): void;
  fitChart(chart: StagedChart): void;
  /** World-space points that outline the chart. */
  chartPoints(root: THREE.Object3D): THREE.Vector3[];
  chartClear(root: THREE.Object3D, camera: THREE.PerspectiveCamera): boolean;
  chartGround(root: THREE.Object3D): { minMeshWorldY: number; referenceY: number; ok: boolean };
  /** Text that is clipped or runs out of its panel. */
  overflow(panel: HTMLElement): string[];
  /** Everything wrong with the landed frame, for tests. */
  inspect(view: { slide: Slide; panel: HTMLElement; hud: HTMLElement; root: THREE.Object3D | null; camera: THREE.PerspectiveCamera }): string[];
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

  readonly rendering?: WorldRendering;

  readonly stage?: WorldStage;

  /** Load textures and set up the renderer. Resolves before `build` and the first frame. */
  load?(renderer: THREE.WebGLRenderer): Promise<void>;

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