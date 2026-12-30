import type * as THREE from "three";

/** Viewport metrics shared by world layout and camera fitting. */
export interface ViewportInfo {
  width: number;
  height: number;
  /** Fraction of screen height (portrait) or width (landscape) reserved for slide text panel. */
  textPanelFraction: number;
  devicePixelRatio: number;
}

/** One camera stop in the 3D world — maps 1:1 to a slide index. */
export interface WorldStop {
  index: number;
  id: string;
  /** World-space anchor the camera looks toward. */
  focus: THREE.Vector3;
  /** Content bounding volume at this stop (for fit-to-box). */
  bounds: THREE.Box3;
  /** Optional decorative root grouped at this stop. */
  group?: THREE.Group;
}

/** Camera pose for a stop at a given viewport. */
export interface CameraPose {
  position: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
}

/**
 * Swappable world module: lays out N stops, provides decor/lighting,
 * and computes camera poses that frame each stop for any aspect ratio.
 */
export interface WorldModule {
  readonly id: string;
  readonly displayName: string;

  /** Build scene graph for `stopCount` slides; return stop metadata. */
  build(
    scene: THREE.Scene,
    stopCount: number,
    options?: { seed?: number },
  ): WorldStop[];

  /** Per-frame animation (particles, etc.). */
  tick?(elapsed: number, activeIndex: number, stops: WorldStop[]): void;

  /** Camera position/target fitting `bounds` into the non-text viewport region. */
  getCameraPose(stop: WorldStop, viewport: ViewportInfo): CameraPose;

  dispose?(): void;
}