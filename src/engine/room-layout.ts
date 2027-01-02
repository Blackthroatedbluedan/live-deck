import * as THREE from "three";
import { projectPointsBounds, type ScreenBounds } from "./chart-screen-bounds.js";
import { textLines } from "./layout-issues.js";
import { isShortWideViewport } from "./viewport.js";

/**
 * Layout for worlds that fix the camera at each stop (`WorldModule.roomView`). The camera stays where the
 * room looks right, and the chart or text panel is sized and placed to fit the free part of the screen.
 */
export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type RoomScreen = "portrait" | "landscape" | "laptop";

export function roomScreen(width: number, height: number): RoomScreen {
  if (isShortWideViewport(width, height)) return "landscape";
  return width / Math.max(height, 1) < 0.85 ? "portrait" : "laptop";
}

const PANEL_DEPTH = 6;
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();

/** Counter, Notes button and key hints: nothing else may sit on these. */
export function hudChips(): { name: string; rect: DOMRect }[] {
  return ["hud", "notes-toggle", "controls-help"].flatMap((id) => {
    const el = document.getElementById(id);
    return el && el.checkVisibility() && el.textContent ? [{ name: `#${id}`, rect: el.getBoundingClientRect() }] : [];
  });
}

/** Bottom of the counter and Notes button, and top of the key hints. */
function chipBand(height: number): { top: number; bottom: number } {
  let top = 0;
  let bottom = height;
  for (const { rect } of hudChips()) {
    if (rect.top < height / 2) top = Math.max(top, rect.bottom);
    else bottom = Math.min(bottom, rect.top);
  }
  return { top, bottom };
}

export function roomPanelSize(width: number, height: number): { width: number; minHeight: number } {
  const short = Math.min(width, height);
  const minHeight = short < 420 ? 96 : Math.round(short * 0.27);
  switch (roomScreen(width, height)) {
    case "portrait":
      return { width: Math.round(Math.min(width - 40, 460)), minHeight };
    case "landscape":
      return { width: Math.round(Math.max(300, width * 0.36)), minHeight };
    case "laptop":
      return { width: Math.round(Math.max(480, width * 0.36)), minHeight };
  }
}

/** Centre of the text panel: low on a phone held upright, lower left elsewhere. */
function roomPanelCentre(width: number, height: number, panel: { width: number; height: number }): { x: number; y: number } {
  const screen = roomScreen(width, height);
  const band = chipBand(height);
  const margin = screen === "laptop" ? Math.round(width * 0.035) : 16;
  const lowest = Math.min(band.bottom - (screen === "landscape" ? 8 : margin) - panel.height / 2, height * 0.86);
  const highest = band.top + 8 + panel.height / 2;
  const middle = (band.top + band.bottom) / 2;
  return {
    x: screen === "portrait" ? width / 2 : Math.max(margin + panel.width / 2, width * 0.19),
    y: Math.max(highest, screen === "landscape" ? middle : lowest),
  };
}

export function roomPanelScale(fov: number, height: number): number {
  return (2 * PANEL_DEPTH * Math.tan(THREE.MathUtils.degToRad(fov / 2))) / height;
}

/** Holds the panel flat to the camera, at one panel pixel per screen pixel. */
export function placeRoomPanel(
  object: THREE.Object3D,
  camera: THREE.PerspectiveCamera,
  panel: { width: number; height: number },
  width: number,
  height: number,
): void {
  const centre = roomPanelCentre(width, height, panel);
  const scale = roomPanelScale(camera.fov, height);
  camera.updateMatrixWorld();
  camera.matrixWorld.extractBasis(_right, _up, _forward);
  object.position
    .copy(camera.position)
    .addScaledVector(_forward, -PANEL_DEPTH)
    .addScaledVector(_right, (centre.x - width / 2) * scale)
    .addScaledVector(_up, (height / 2 - centre.y) * scale);
  object.quaternion.copy(camera.quaternion);
  object.scale.setScalar(scale);
}

/** Pixels from the chart to the outside of its frame on a phone held sideways. */
const FRAME_PAD = 9;
/** Pixels between that frame and the text beside it. */
const FRAME_GAP = 14;

/** The part of the screen that the headline, race clock, side table and HUD chips leave free. */
export function freeChartRect(hud: HTMLElement, width: number, height: number, fit: RoomChartFit): ScreenRect {
  const screen = roomScreen(width, height);
  const band = chipBand(height);
  const edge = screen === "laptop" ? 28 : fit.flat ? 18 : 14;
  const free: ScreenRect = { left: edge, top: band.top + 8, right: width - edge, bottom: band.bottom - (band.bottom < height ? 6 : edge) };
  for (const el of hud.querySelectorAll<HTMLElement>(".chart-hero, .chart-race-ui, .chart-side-panel")) {
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    // A short headline leaves width unused in its column, which the chart may take.
    const right = el.classList.contains("chart-hero") ? Math.max(...textLines(el).map((line) => line.rect.right)) : rect.right;
    if (screen === "landscape") free.left = Math.max(free.left, right + FRAME_GAP);
    // A block in the corner beside the chart takes none of its height.
    else if (rect.left > (width * (1 + fit.maxWidth)) / 2 + 14) continue;
    else if (rect.top > height / 2) free.bottom = Math.min(free.bottom, rect.top - 14);
    else free.top = Math.max(free.top, rect.bottom + 14);
  }
  if (screen !== "landscape" || fit.flat) return free;
  // Here the chart fills the screen, so it has to leave room for its own frame.
  return { left: free.left + FRAME_PAD, top: free.top + FRAME_PAD, right: free.right - FRAME_PAD, bottom: free.bottom - FRAME_PAD };
}

/** Whether the engine lays out the frame around a chart. Elsewhere the world chooses its own margin. */
export function roomFramesChart(width: number, height: number): boolean {
  return roomScreen(width, height) === "landscape";
}

/** Outside of the frame around a chart. */
export function roomFrameRect(chart: ScreenRect): ScreenRect {
  return { left: chart.left - FRAME_PAD, top: chart.top - FRAME_PAD, right: chart.right + FRAME_PAD, bottom: chart.bottom + FRAME_PAD };
}

export interface RoomChartFit {
  /** Largest share of the window width the bars may span. */
  maxWidth: number;
  /** Largest share of the window height the bars may span. */
  maxHeight: number;
  /** Allowed height scale over width scale. */
  stretch: readonly [number, number];
  /** Pies stay at their height and slide towards or away from the viewer. */
  flat: boolean;
}

export function roomChartFit(type: string, width: number, height: number): RoomChartFit {
  const screen = roomScreen(width, height);
  if (type === "pie") return { maxWidth: 0.48, maxHeight: 0.8, stretch: [1, 1], flat: true };
  // Round markers and arcs would turn into ovals, so those charts keep their proportions.
  const round = type === "line-area" || type === "scatter" || type === "gauge" || type === "timeline";
  // A race is four plain bars, which may be as thick as the space allows.
  const tallest = type === "bar-race" ? 2.4 : 1.6;
  const maxHeight = screen === "laptop" ? 0.5 : screen === "portrait" ? 0.42 : 0.8;
  return { maxWidth: screen === "laptop" ? 0.585 : 0.94, maxHeight, stretch: round ? [0.8, 1.15] : [0.62, tallest], flat: false };
}

interface RoomChartContext {
  mount: THREE.Object3D;
  home: THREE.Vector3;
  camera: THREE.PerspectiveCamera;
  width: number;
  height: number;
  free: ScreenRect;
  fit: RoomChartFit;
  /** World vertices of the bars. */
  vertices: () => THREE.Vector3[];
  /** Grows a screen rect to take in the chart's text. */
  withLabels: (bounds: ScreenBounds) => ScreenBounds;
}

/** The mount's parent sits at floor level. Returns where the floor below the front of the chart meets the screen, in pixels from the top. */
function floorLine({ mount, camera, height, vertices }: RoomChartContext): number {
  const front = vertices().reduce((z, v) => Math.max(z, v.z), -Infinity);
  const floor = mount.parent!.getWorldPosition(new THREE.Vector3()).y;
  const point = mount.getWorldPosition(new THREE.Vector3()).setY(floor + 0.04).setZ(front).project(camera);
  return ((1 - point.y) / 2) * height;
}

/** The point seen at a pixel, on the level plane through the mount. Pixels above the horizon give a far point. */
function pointAtHeight({ mount, camera, width, height }: RoomChartContext, x: number, y: number): THREE.Vector3 {
  const ray = new THREE.Vector3((x / width) * 2 - 1, 1 - (y / height) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
  const fall = mount.getWorldPosition(new THREE.Vector3()).y - camera.position.y;
  return ray.multiplyScalar(fall / Math.min(ray.y, -0.1)).add(camera.position);
}

/** Sizes and places the chart so its bars and text fill the free part of the screen. Returns what it covers. */
export function fitChartToScreen(ctx: RoomChartContext): ScreenBounds | null {
  const { mount, home, camera, width, height, free, fit } = ctx;
  const scale = new THREE.Vector2(0.3, 0.3);
  mount.position.copy(home);
  let all: ScreenBounds | null = null;
  const pixels = { width, height };
  const pitch = Math.asin(-camera.getWorldDirection(_forward).y);
  const origin = new THREE.Vector3();
  for (let pass = 0; pass < (fit.flat ? 30 : 14); pass++) {
    mount.scale.set(scale.x, scale.y, scale.x);
    mount.updateWorldMatrix(true, true);
    const bars = projectPointsBounds(ctx.vertices(), camera, pixels);
    if (bars.width < 1 || bars.height < 1) return null;
    all = ctx.withLabels(bars);
    const metres = (2 * mount.getWorldPosition(origin).sub(camera.position).dot(camera.getWorldDirection(_forward)) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / height;
    // Bars stay above the floor; their names may hang in front of it.
    const sill = fit.flat ? height : floorLine(ctx) - 2;
    const right = ((free.left + free.right) / 2 - all.centerX) * metres;
    const down = Math.min((free.top + free.bottom) / 2 - all.centerY, sill - bars.bottom) * metres;
    if (fit.flat) {
      const goal = pointAtHeight(ctx, (free.left + free.right) / 2, (free.top + free.bottom) / 2);
      mount.position.add(goal.sub(pointAtHeight(ctx, all.centerX, all.centerY)).multiplyScalar(0.7));
    } else {
      mount.position.x += right;
      mount.position.y -= down / Math.cos(pitch);
    }

    const wide = Math.min(free.right - free.left - (all.width - bars.width), fit.maxWidth * width) / bars.width;
    const tall = Math.min(free.bottom - free.top - (all.height - bars.height), sill - free.top - (bars.top - all.top), fit.maxHeight * height) / bars.height;
    if (fit.flat) {
      // Size and distance act on each other here, so small steps keep the two from swinging.
      scale.multiplyScalar(THREE.MathUtils.clamp(Math.min(wide, tall), 0.75, 1.3) ** 0.5);
      continue;
    }
    const [low, high] = fit.stretch;
    const y = scale.y * Math.max(tall, 0.2);
    const x = Math.min(scale.x * Math.max(wide, 0.2), y / low);
    scale.set(x, Math.min(y, x * high));
  }
  if (fit.flat) return all;
  mount.scale.set(scale.x, scale.y, scale.x);
  mount.updateWorldMatrix(true, true);
  return ctx.withLabels(projectPointsBounds(ctx.vertices(), camera, pixels));
}
