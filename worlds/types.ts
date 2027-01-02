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
  /** Charts stand in the world's scenery: no engine stage floor, and floors marked `userData.chartFloor` count as ground. */
  openStage?: boolean;
  /** Length of a flight between stops. Setting it also replaces the warp hop with the world's own flight. */
  flyDurationMs?: number;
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

/**
 * Swappable world module: lays out N stops, provides decor/lighting,
 * and computes camera poses that frame each stop for any aspect ratio.
 */
export interface ChartFrame {
  centre: THREE.Vector3;
  quaternion: THREE.Quaternion;
  width: number;
  height: number;
}

export interface WorldModule {
  readonly id: string;
  readonly displayName: string;
  /** Optional 3D chart colour theme; dark-space omits this and uses engine defaults. */
  readonly chartPalette?: WorldChartPalette;
  /** Theme id for demos/docs (no trademarked course names). */
  readonly themeId?: string;

  readonly rendering?: WorldRendering;

  /** CSS custom properties that recolour text panels, buttons and the progress bar. */
  readonly theme?: Readonly<Record<`--${string}`, string>>;

  /** Load textures and set up the renderer. Resolves before `build` and the first frame. */
  load?(renderer: THREE.WebGLRenderer): Promise<void>;

  build(
    scene: THREE.Scene,
    stopCount: number,
    options?: { seed?: number; chartStopMask?: boolean[]; slideTypes?: string[] },
  ): WorldStop[];

  tick?(elapsed: number, stops: WorldStop[], ctx: WorldTickContext): void;

  getCameraPose(stop: WorldStop, viewport: ViewportInfo): CameraPose;

  /**
   * Fixed viewpoint for a stop. With this, the engine leaves the camera there and instead sizes and places
   * the chart or text panel to fit the part of the screen that the HUD leaves free.
   */
  roomView?(stop: WorldStop, viewport: ViewportInfo, slideType: string): CameraPose;

  /** Called with the chart's extent, text included, on the world plane at depth `z`. Only with `roomView`. */
  chartPlaced?(stop: WorldStop, extentAt: (z: number) => THREE.Box2): void;

  /** How far towards the viewer a chart stands when the engine frames it, in metres. */
  readonly framedChartAdvance?: number;

  /**
   * Used instead of `chartPlaced` where the chart fills the screen. Gives the outside of the frame on a plane
   * that faces the camera, `gap` metres behind the chart.
   */
  chartFramed?(stop: WorldStop, frameAt: (gap: number) => ChartFrame): void;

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