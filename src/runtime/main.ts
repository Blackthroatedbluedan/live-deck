import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { FXAAShader } from "three/addons/shaders/FXAAShader.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import type { Deck } from "../schema/deck.js";
import { buildSegmentFlight, sampleSegmentFlight } from "../engine/camera-flight.js";
import { easeInOutCubic, lerpCamera } from "../engine/camera-fit.js";
import {
  resolveTransition,
  warpIntensity,
  WARP_DURATION_MS,
  type TransitionKind,
} from "../engine/transition-resolve.js";
import { HoloSlidePanel } from "../engine/holo-panel.js";
import { LayoutManager } from "../engine/layout-manager.js";
import {
  maxFragmentSteps,
  renderSlideHtml,
  slideId,
} from "../engine/slide-renderer.js";
import { computePanelCamera } from "../engine/panel-camera.js";
import { projectPanelBounds } from "../engine/panel-screen-bounds.js";
import {
  adaptivePixelRatio,
  getPanelHeightLimits,
  getPanelWidthMax,
  getViewportInfo,
} from "../engine/viewport.js";
import { ChartHost } from "../engine/charts/chart-host.js";
import {
  chartHudLayers,
  chartHudVisible,
  departingChartAlpha,
  syncChartHostsForFlight,
  wideShotHudProgress,
} from "../engine/charts/chart-flight.js";
import {
  chartFitCorners,
  computeChartCamera,
  computeChartCameraForContent,
} from "../engine/charts/chart-camera.js";
import { chartHudLayoutFor, chartHudMargins, largeLaptopPieActive } from "../engine/charts/chart-hud-layout.js";
import { collisions, panelOverflow, textLines, type NamedRect } from "../engine/layout-issues.js";
import {
  fitChartToScreen,
  freeChartRect,
  hudChips,
  placeRoomPanel,
  roomChartFit,
  roomFrameRect,
  roomFramesChart,
  roomPanelScale,
  roomPanelSize,
} from "../engine/room-layout.js";
import { renderChartHudLayers } from "../engine/charts/chart-hud.js";
import {
  projectedCoverage,
  projectBoxBounds,
  projectPointsBounds,
  unionDomLabelBounds,
  visibleViewportFraction,
} from "../engine/chart-screen-bounds.js";
import { isChartSlide, type ChartSlide } from "../schema/chart-slides.js";
import { getWorld } from "../engine/world-registry.js";
import {
  CHART_GRASS_SEPARATION_MIN,
  chartSeriesSeparateFromGrass,
} from "../engine/charts/chart-grass-contrast.js";
import { GOLF_CHART_DISC_TOP_Y } from "../../worlds/golf/constants.js";
import type { CameraPose } from "../../worlds/types.js";

declare global {
  interface Window {
    __LIVE_DECK_DATA__?: Deck;
    __LIVE_DECK__?: LiveDeckApi;
  }
}

export interface TransitionFrameSample {
  flightProgress: number;
  flying: boolean;
  departingIndex: number;
  activeIndex: number;
  departingFade: number;
  departingGrow: number;
  incomingFade: number;
  incomingGrow: number;
  outgoingChartVisible: boolean;
  incomingChartVisible: boolean;
  anyChartOnScreen: boolean;
  hudLayersAbove30: number;
}

export interface RaceBarReport {
  label: string;
  top: number;
  left: number;
  right: number;
  name: { left: number; right: number; text: string };
  value: { left: number; right: number; text: string };
}

export interface LiveDeckApi {
  totalSlides: number;
  currentIndex: number;
  flightProgress: number;
  flying: boolean;
  goTo: (index: number, fragmentStep?: number) => void;
  next: () => void;
  prev: () => void;
  measureSlide: () => MeasureReport;
  /** Race bars top to bottom, in CSS pixels; empty on other slides. */
  measureRaceBars: () => RaceBarReport[];
  /** Live camera pose, for checking that landings do not move the camera. */
  cameraPose: () => { position: number[]; quaternion: number[]; fov: number };
  measureGolfChartGates: () => {
    chartWidthFrac: number;
    pieRingWidthFrac: number;
    terrainOcclusionOk: boolean;
    chartCenter: { x: number; y: number } | null;
  };
  measurePieRingWidthFrac: () => number;
  /** True when every pie leader line starts on the slice its label names. */
  measurePieLeadersOnSlices: () => boolean;
  measureChartLabelOverlaps: (selectors: string) => number;
  measureGolfChartMeshGroundClearance: () => {
    minMeshWorldY: number;
    referenceY: number;
    ok: boolean;
  };
  measureChartGrassColorSeparation: () => { ok: boolean; worst: number; minRequired: number };
  /** Text, bars and HUD that cover each other, run out of their panel or sit behind a wall. Empty when all is clear. */
  measureLayoutIssues: () => string[];
  measureRendererStats: () => { drawCalls: number; triangles: number };
  measureFrameFps: (sampleMs?: number) => Promise<number>;
  setFlightScrubPaused: (paused: boolean) => void;
  scrubFlight: (progress: number) => void;
  sampleTransitionFrame: () => TransitionFrameSample;
  chartCategoryScreenXs: () => number[];
  chartNumericAxisScreenXs: () => number[];
  chartCategoryScreenYs: () => number[];
}

export interface MeasureReport {
  slideId: string;
  overflowOk: boolean;
  labelsOk: boolean;
  visibilityOk: boolean;
  worldVisibleOk: boolean;
  chartOk: boolean;
  panelWidthFrac: number;
  panelAreaFrac: number;
  chartAreaFrac: number;
  chartInsideFrac?: number;
  chartAvailableAreaFrac?: number;
  chartContrastOk?: boolean;
  chartWidthFrac?: number;
  terrainOcclusionOk?: boolean;
  minFontPx: number;
  has3d: boolean;
  _screen?: {
    onScreen: boolean;
    centered: boolean;
    centerX: number;
    centerY: number;
    left: number;
    top: number;
    right: number;
    bottom: number;
  };
}

function getDeck(): Deck {
  const d = window.__LIVE_DECK_DATA__;
  if (!d) throw new Error("Missing __LIVE_DECK_DATA__");
  return d;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function applyCameraPose(camera: THREE.PerspectiveCamera, pose: CameraPose) {
  camera.position.copy(pose.position);
  camera.fov = pose.fov;
  camera.updateProjectionMatrix();
  camera.lookAt(pose.target);
  if (pose.roll) {
    camera.rotateZ(pose.roll);
  }
}

async function boot() {
  const deck = getDeck();
  const worldMod = getWorld(deck.meta.world ?? "dark-space");
  const testMode = new URLSearchParams(location.search).get("test") === "1";
  const reducedMotion = prefersReducedMotion();
  const presenter =
    new URLSearchParams(location.search).get("presenter") === "1" ||
    new URLSearchParams(location.search).get("notes") === "1";

  const canvasHost = document.getElementById("canvas-host")!;
  const cssHost = document.getElementById("css-host")!;
  const chartHudEl = document.getElementById("chart-hud")!;
  const hud = document.getElementById("hud")!;
  const progress = document.getElementById("progress")!;
  const presenterPanel = document.getElementById("presenter-panel")!;
  const presenterNotes = document.getElementById("presenter-notes")!;
  const presenterNext = document.getElementById("presenter-next")!;

  if (presenter) document.body.classList.add("presenter-mode");

  let slideIndex = 0;
  let fragmentStep = 99;
  let flightProgress = 1;
  let flightScrubPaused = false;
  let flightFrom = 0;
  let flightTo = 0;
  let departingSlideIndex = -1;
  let stackedDeparting: { index: number; interruptProgress: number } | null = null;
  let resizeTween = 1;
  let resizeFromPose: CameraPose | null = null;
  let resizeTimer = 0;
  const RESIZE_TWEEN_MS = 320;
  let segmentPaths: ReturnType<typeof buildSegmentFlight> | null = null;
  let fromPose: CameraPose | null = null;
  let toPose: CameraPose | null = null;
  let flightMode: TransitionKind = "fly";
  const rendering = worldMod.rendering ?? {};
  const FLY_DURATION_MS = rendering.flyDurationMs ?? 2100;
  /** Charts stand in the world's own scenery instead of on the engine's stage. */
  const openStage = deck.meta.world === "golf" || rendering.openStage === true;
  const roomView = worldMod.roomView?.bind(worldMod);
  document.body.classList.toggle("room-view", roomView !== undefined);
  for (const [name, value] of Object.entries(worldMod.theme ?? {})) document.documentElement.style.setProperty(name, value);
  document.body.classList.toggle("outlined-labels", rendering.outlinedLabels === true);
  const bloomBase = { strength: 0.28, exposure: rendering.exposure ?? 1.05 };
  const camForward = new THREE.Vector3();
  const _labelMountPosition = new THREE.Vector3();

  const layoutManager = new LayoutManager();
  layoutManager.setMargins({ top: 0, right: 0, bottom: 0, left: 0 });

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = rendering.exposure ?? 1.15;
  await worldMod.load?.(renderer);

  const labelRenderer = new CSS2DRenderer();
  labelRenderer.domElement.className = "chart-2d-layer";
    labelRenderer.domElement.style.pointerEvents = "none";
  labelRenderer.domElement.style.position = "absolute";
  labelRenderer.domElement.style.inset = "0";

  canvasHost.appendChild(renderer.domElement);
  canvasHost.appendChild(labelRenderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, rendering.cameraFar ?? 500);
  const chartStopMask = deck.slides.map((s) => isChartSlide(s));
  const stops = worldMod.build(scene, deck.slides.length, {
    seed: hashSeed(deck.meta.title),
    chartStopMask,
    slideTypes: deck.slides.map((s) => s.type),
  });
  const chartHosts = stops.map((stop) => {
    const host = new ChartHost();
    if (stop.chartMount) host.attach(stop.chartMount);
    return host;
  });
  const chartHomes = stops.map((stop) => stop.chartMount?.position.clone() ?? new THREE.Vector3());
  let lastRaceLabelRefresh = 0;

  const holo = new HoloSlidePanel();
  cssHost.appendChild(holo.element);
  const renderPanelLayer = () => holo.project(camera, window.innerWidth, window.innerHeight);

  const usePostFx = rendering.postFx ?? true;
  const composer = usePostFx ? new EffectComposer(renderer) : null;
  const bloom = usePostFx ? new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.32, 0.78) : null;
  if (composer && bloom) {
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(bloom);
    composer.addPass(new ShaderPass(FXAAShader));
  }
  const fxaaPass = usePostFx ? (composer!.passes[2] as ShaderPass) : null;

  function renderWebGL() {
    if (composer) composer.render();
    else renderer.render(scene, camera);
  }

  const poses: CameraPose[] = [];
  const worldScales: number[] = [];

  function cameraForStop(index: number) {
    scene.updateMatrixWorld(true);
    const vp = getViewportInfo(window.innerWidth, window.innerHeight, window.devicePixelRatio);
    const stop = stops[index];
    if (!stop) {
      return { pose: poses[index] ?? currentPose, worldScale: worldScales[index] ?? 0.008 };
    }
    const slide = deck.slides[index];
    if (roomView && slide) {
      const pose = roomView(stop, vp, slide.type);
      return { pose, worldScale: roomPanelScale(pose.fov, vp.height) };
    }
    if (slide && isChartSlide(slide) && stop.chartMount) {
      return computeChartCamera(stop.chartMount, vp, chartHudLayoutFor(slide, rendering.largeLaptopPie));
    }
    const mount = stop.panelMount ?? stop.group!;
    return computePanelCamera(mount, stop.group!, vp, holo.getPanelCssPx(), stop.panelView);
  }

  function fitHoloPanel() {
    const slide = deck.slides[slideIndex]!;
    if (isChartSlide(slide)) return holo.getPanelCssPx();
    const w = window.innerWidth;
    const h = window.innerHeight;
    const shortWide = h < 460 && w > h * 1.05;
    holo.element.classList.toggle("holo-compact-landscape", shortWide);
    if (roomView) {
      const size = roomPanelSize(w, h);
      return holo.fitContent(size.width, size.minHeight, Infinity);
    }
    const maxW = getPanelWidthMax(w, h);
    const limits = getPanelHeightLimits(w, h);
    return holo.fitContent(maxW, limits.min, limits.max);
  }

  function applyChartMountScale(_vp: ReturnType<typeof getViewportInfo>) {
    if (roomView) return;
    for (const stop of stops) {
      stop.chartMount?.scale.setScalar(0.48);
    }
  }

  function recomputePoses() {
    scene.updateMatrixWorld(true);
    const vp = getViewportInfo(window.innerWidth, window.innerHeight, window.devicePixelRatio);
    applyChartMountScale(vp);
    fitHoloPanel();
    const panelPx = holo.getPanelCssPx();
    poses.length = 0;
    worldScales.length = 0;
    for (let i = 0; i < stops.length; i++) {
      const stop = stops[i]!;
      const slide = deck.slides[i]!;
      if (roomView) {
        const view = cameraForStop(i);
        worldScales.push(view.worldScale);
        poses.push(view.pose);
      } else if (isChartSlide(slide) && stop.chartMount) {
        const { pose, worldScale: s } = computeChartCamera(stop.chartMount, vp, chartHudLayoutFor(slide, rendering.largeLaptopPie));
        worldScales.push(s);
        poses.push(pose);
      } else {
        const mount = stop.panelMount ?? stop.group!;
        const { pose, worldScale: s } = computePanelCamera(mount, stop.group!, vp, panelPx, stop.panelView);
        worldScales.push(s);
        poses.push(pose);
      }
    }
    const activeScale = worldScales[slideIndex] ?? worldScales[worldScales.length - 1] ?? 0.008;
    holo.setWorldScale(activeScale);
  }

  const _panelCamera = new THREE.PerspectiveCamera();

  /** Turns the text panel to the viewer. In a room view it hangs where the landed camera will see it, then stays with the camera. */
  function orientPanel(mount: THREE.Object3D, progress: number, inFlight: boolean) {
    const landing = poses[slideIndex];
    if (!roomView || !landing) {
      holo.updateOrientation(camera, mount, progress, inFlight);
      return;
    }
    let viewer = camera;
    if (inFlight) {
      viewer = _panelCamera.copy(camera);
      applyCameraPose(viewer, landing);
    }
    placeRoomPanel(holo.object, viewer, holo.getPanelCssPx(), window.innerWidth, window.innerHeight);
  }

  /** Every line of text a chart draws in the scene. */
  const CHART_TEXT = ".chart-3d-label";

  /** Keeps the camera where the room looks right and fits the chart to the free part of the screen. */
  function fitChartInRoom(index: number) {
    const stop = stops[index];
    const mount = stop?.chartMount;
    const root = chartHosts[index]?.getRoot();
    if (!roomView || !stop || !mount || !root) return;
    const { pose, worldScale } = cameraForStop(index);
    poses[index] = pose;
    worldScales[index] = worldScale;
    applyCameraPose(camera, pose);
    camera.updateMatrixWorld();
    settleChartForLayout(index, { layoutMeasure: true });
    const width = window.innerWidth;
    const height = window.innerHeight;
    const points: THREE.Vector3[] = [];
    const fit = roomChartFit(deck.slides[index]!.type, width, height);
    const framed = !fit.flat && roomFramesChart(width, height);
    const home = chartHomes[index]!.clone();
    if (framed) home.z += worldMod.framedChartAdvance ?? 0;
    const extent = fitChartToScreen({
      mount,
      home,
      camera,
      width,
      height,
      free: freeChartRect(chartHudEl, width, height, fit),
      fit,
      vertices: () => {
        collectBarWorldVerts(root, points);
        return points;
      },
      withLabels: (bounds) => {
        labelRenderer.render(scene, camera);
        return unionDomLabelBounds(bounds, { width, height }, CHART_TEXT);
      },
    });
    if (!extent) return;
    if (framed) {
      const frame = roomFrameRect(extent);
      const back = Math.min(...points.map((p) => p.z));
      worldMod.chartFramed?.(stop, (gap) => {
        // A plane parallel to the picture, just behind the chart, so the frame shows as a true rectangle.
        const forward = camera.getWorldDirection(new THREE.Vector3());
        const distance = (back - gap - camera.position.z) / forward.z;
        const at = (x: number, y: number) => {
          const ray = new THREE.Vector3((x / width) * 2 - 1, 1 - (y / height) * 2, 0.5).unproject(camera).sub(camera.position);
          return ray.multiplyScalar(distance / ray.dot(forward)).add(camera.position);
        };
        const a = at(frame.left, frame.top);
        const b = at(frame.right, frame.bottom);
        const size = b.clone().sub(a).applyQuaternion(camera.quaternion.clone().invert());
        return { centre: a.lerp(b, 0.5), quaternion: camera.quaternion.clone(), width: size.x, height: -size.y };
      });
      return;
    }
    worldMod.chartPlaced?.(stop, (z) => {
      const box = new THREE.Box2();
      for (const [x, y] of [[extent.left, extent.top], [extent.right, extent.bottom]] as const) {
        const ray = new THREE.Vector3((x / width) * 2 - 1, 1 - (y / height) * 2, 0.5).unproject(camera).sub(camera.position);
        ray.multiplyScalar((z - camera.position.z) / ray.z).add(camera.position);
        box.expandByPoint(new THREE.Vector2(ray.x, ray.y));
      }
      return box;
    });
  }

  const clock = new THREE.Clock();
  let idleTimeMs = 0;
  let landedAtMs = 0;

  function applyStopCamera(index: number, timeMs = idleTimeMs) {
    const slide = deck.slides[index]!;
    if (isChartSlide(slide) && poses[index] && flightProgress >= 1) {
      holo.setWorldScale(worldScales[index] ?? 0.001);
      applyCameraPose(camera, poses[index]!);
      currentPose = {
        position: poses[index]!.position.clone(),
        target: poses[index]!.target.clone(),
        fov: poses[index]!.fov,
        roll: poses[index]!.roll,
      };
      return;
    }
    const { pose, worldScale } = cameraForStop(index);
    poses[index] = pose;
    worldScales[index] = worldScale;
    holo.setWorldScale(worldScale);
    const applied: CameraPose = {
      position: pose.position.clone(),
      target: pose.target.clone(),
      fov: pose.fov,
      roll: pose.roll,
    };
    if (
      !flying() &&
      !reducedMotion &&
      !testMode &&
      !isChartSlide(deck.slides[index]!)
    ) {
      const t = timeMs * 0.001;
      const drift = new THREE.Vector3(
        Math.sin(t * 0.31) * 0.18,
        Math.cos(t * 0.27) * 0.12,
        Math.sin(t * 0.22) * 0.08,
      );
      // The drift grows from nothing, so the camera does not jump when a flight ends.
      const ease = THREE.MathUtils.smoothstep(timeMs - landedAtMs, 0, 2500);
      drift.multiplyScalar(ease);
      applied.position.add(drift);
      applied.target.x += Math.sin(t * 0.25) * 0.04 * ease;
      applied.target.y += Math.cos(t * 0.33) * 0.03 * ease;
    }
    applyCameraPose(camera, applied);
    currentPose = applied;
  }

  const flying = () => flightProgress < 1;

  let currentPose = poses[0] ?? { position: new THREE.Vector3(0, 0, 8), target: new THREE.Vector3(), fov: 48 };

  function clonePose(p: CameraPose): CameraPose {
    return {
      position: p.position.clone(),
      target: p.target.clone(),
      fov: p.fov,
      roll: p.roll,
    };
  }

  function trimChartStageFloor(root: THREE.Group) {
    const stage = root.getObjectByName("chart-stage");
    if (!stage) return;
    stage.traverse((o) => {
      if (o instanceof THREE.GridHelper) o.visible = false;
      if (o instanceof THREE.Mesh && o.geometry instanceof THREE.CircleGeometry) {
        o.visible = false;
      }
      if (o instanceof THREE.LineSegments) o.visible = false;
      if (o instanceof THREE.Light && rendering.chartStageLights === false) o.visible = false;
    });
  }

  function chartAccent(index: number): number {
    return stops[index]?.accent ?? worldMod.chartPalette?.accent ?? 0x6ee7ff;
  }

  function ensureChartBuilt(index: number) {
    const slide = deck.slides[index]!;
    const stop = stops[index];
    const host = chartHosts[index];
    if (!host || !stop?.chartMount || !isChartSlide(slide)) return;
    if (!host.getRoot()) {
      host.setSlide(
        slide,
        chartAccent(index),
        testMode || reducedMotion,
        {
          width: window.innerWidth,
          height: window.innerHeight,
        },
        worldMod.chartPalette,
        isChartSlide(slide) &&
          largeLaptopPieActive(chartHudLayoutFor(slide, rendering.largeLaptopPie), {
            width: window.innerWidth,
            height: window.innerHeight,
          }),
      );
      const root = host.getRoot();
      if (root && openStage) trimChartStageFloor(root);
      if (root && renderer.shadowMap.enabled) {
        root.traverse((o) => {
          if (o instanceof THREE.Mesh && o.userData.chartBar) o.castShadow = true;
        });
      }
    }
  }

  /** Takes other charts' labels out of the page; the label renderer puts them back when they next show. */
  function detachOtherChartLabels(index: number) {
    chartHosts.forEach((host, i) => {
      if (i === index) return;
      host.setMountVisible(false);
      host.getRoot()?.traverse((o) => {
        if (o instanceof CSS2DObject) o.element.remove();
      });
    });
  }

  /**
   * Build the chart at a stop and work out its final camera pose, framed as if already landed, so a
   * flight ends exactly on it. The caller must sync the slide DOM afterwards.
   */
  function bakeChartPoseForStop(index: number) {
    const slide = deck.slides[index]!;
    const stop = stops[index];
    if (!isChartSlide(slide) || !stop?.chartMount) {
      return;
    }
    const before = { slideIndex, departingSlideIndex, flightProgress, pose: clonePose(currentPose) };
    slideIndex = index;
    departingSlideIndex = -1;
    flightProgress = 1;
    ensureChartBuilt(index);
    const host = chartHosts[index]!;
    detachOtherChartLabels(index);
    host.setMountVisible(true);
    host.setFade(1);
    syncChartHudDom();
    settleChartCamera();

    ({ slideIndex, departingSlideIndex, flightProgress } = before);
    applyCameraPose(camera, before.pose);
    currentPose = before.pose;
    host.setMountVisible(false);
    host.setFade(0);
  }

  function buildFlightPath() {
    if (!fromPose || !toPose) return;
    const arc = Math.abs(flightTo - flightFrom) > 1 ? 1.35 : 1;
    const fromStop = stops[flightFrom];
    const toStop = stops[flightTo];
    segmentPaths =
      fromStop && toStop && worldMod.buildSegmentFlight
        ? worldMod.buildSegmentFlight(fromPose, toPose, fromStop, toStop, { arcScale: arc })
        : buildSegmentFlight(fromPose, toPose, { arcScale: arc });
  }

  function startFlight(from: number, to: number) {
    resizeTween = 1;
    flightFrom = from;
    flightTo = to;
    flightMode = resolveTransition(deck, from, to);
    if (reducedMotion || rendering.flyDurationMs) flightMode = "fly";
    recomputePoses();
    fromPose = clonePose(currentPose);
    bakeChartPoseForStop(to);
    toPose = clonePose(poses[to] ?? currentPose);
    flightProgress = testMode || reducedMotion ? 1 : 0;
    buildFlightPath();
    if (flightProgress >= 1) {
      applyCameraPose(camera, toPose);
      currentPose = clonePose(toPose);
      if (from !== to && departingSlideIndex >= 0) {
        finishFlightLanding();
      } else {
        chartHosts[to]?.setMountVisible(true);
        chartHosts[to]?.setFade(1);
      }
    }
  }

  /** Pan/zoom the current chart's camera until the chart and its labels are framed. */
  function settleChartCamera() {
    const slide = deck.slides[slideIndex]!;
    if (!isChartSlide(slide)) return;
    if (roomView) {
      fitChartInRoom(slideIndex);
      return;
    }
    const shortWide =
      window.innerHeight < 460 &&
      window.innerWidth > window.innerHeight * 1.05;
    const skipFitPan = slide.type === "bar-race" && shortWide;
    const attempts = slide.type === "bar-race" ? 10 : 4;
    for (let attempt = 0; attempt < attempts; attempt++) {
      // Snap first: a race that has not ticked yet has all its bars stacked in one row.
      settleChartForLayout(slideIndex, { layoutMeasure: true });
      resetChartPoseFromLayout(slideIndex);
      scene.updateMatrixWorld(true);
      fitChartValueLabelsInFrame();
      if (!skipFitPan) {
        fitChartContentInFrame();
        if (slide.type === "bar-race") fitChartContentInFrame();
      }
      labelRenderer.render(scene, camera);
      const cq = measureChartQuality();
      if (cq.chartOk && cq.labelsOk) break;
    }
    if (poses[slideIndex]) applyCameraPose(camera, poses[slideIndex]!);
    refinePhonePieRingDollyIn();
    refineGolfNonPieChartDollyIn();
  }

  function finishFlightLanding() {
    if (departingSlideIndex < 0) return;
    const dep = departingSlideIndex;
    departingSlideIndex = -1;
    stackedDeparting = null;
    chartHosts[slideIndex]?.setMountVisible(true);
    chartHosts[slideIndex]?.setFade(1);
    chartHosts[dep]?.release();
    const slide = deck.slides[slideIndex]!;
    landedAtMs = idleTimeMs;
    if (!isChartSlide(slide)) {
      updateSlideDom();
      holo.element.style.opacity = "1";
      holo.setReveal(1, false, reducedMotion || testMode);
      renderPanelLayer();
    }
  }

  function applyRendererResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = rendering.maxPixelRatio
      ? Math.min(window.devicePixelRatio, rendering.maxPixelRatio)
      : adaptivePixelRatio(w, window.devicePixelRatio);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    labelRenderer.setSize(w, h);
    renderer.domElement.style.width = `${w}px`;
    renderer.domElement.style.height = `${h}px`;

    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
    if (bloom && composer && fxaaPass) {
      bloom.setSize(w * dpr, h * dpr);
      composer.setSize(w, h);
      fxaaPass.material.uniforms.resolution.value.set(1 / (w * dpr), 1 / (h * dpr));
    }
  }

  function applyResizeLayout() {
    const vp = getViewportInfo(window.innerWidth, window.innerHeight, window.devicePixelRatio);
    applyChartMountScale(vp);
    const slide = deck.slides[slideIndex]!;
    if (isChartSlide(slide)) {
      bakeChartPoseForStop(slideIndex);
      if (flying()) {
        toPose = clonePose(poses[slideIndex]!);
        buildFlightPath();
      } else {
        applyCameraPose(camera, poses[slideIndex]!);
        currentPose = clonePose(poses[slideIndex]!);
        resizeFromPose = clonePose(currentPose);
        resizeTween = 0;
      }
    } else {
      recomputePoses();
      if (flightProgress >= 1) {
        applyCameraPose(camera, poses[slideIndex] ?? currentPose);
        currentPose = clonePose(poses[slideIndex] ?? currentPose);
      }
    }
    syncPanelBackdrop();
    updateSlideDom();
  }

  function resize() {
    applyRendererResize();
    if (testMode) {
      applyResizeLayout();
      return;
    }
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(applyResizeLayout, 220);
  }

  function cameraPoseAtFlightProgress(progress: number): CameraPose {
    if (!fromPose || !toPose) return currentPose;
    if (flightMode === "warp") {
      const e = easeInOutCubic(progress);
      const pose = lerpCamera(fromPose, toPose, e);
      const wfx = warpIntensity(progress);
      pose.fov = (fromPose.fov + (toPose.fov - fromPose.fov) * e) + wfx.fovBoost;
      return pose;
    }
    if (segmentPaths) {
      return sampleSegmentFlight(segmentPaths, progress, fromPose, toPose);
    }
    return lerpCamera(fromPose, toPose, progress);
  }

  function tickChartHostsForFrame(elapsed: number) {
    if (flying() && departingSlideIndex >= 0) {
      const dep = departingSlideIndex;
      const act = slideIndex;
      if (isChartSlide(deck.slides[dep]!)) {
        chartHosts[dep]?.tick(elapsed, 1, 1);
      }
      if (isChartSlide(deck.slides[act]!)) {
        chartHosts[act]?.tick(elapsed, 1, flightProgress);
      }
      return;
    }
    chartHosts[slideIndex]?.tick(
      testMode ? 1_000_000 : elapsed,
      1,
      flightProgress >= 1 ? 1 : flightProgress,
    );
  }

  function chartRootScreenVisible(index: number): boolean {
    const host = chartHosts[index];
    const root = host?.getRoot();
    if (!root || !host.isMountShown() || host.getLastFade() < 0.08) return false;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const box = new THREE.Box3();
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const opaque = mats.some((m) => "opacity" in m && m.opacity > 0.06);
      if (opaque) box.expandByObject(o);
    });
    if (box.isEmpty()) return false;
    const proj = projectBoxBounds(box, camera, { width: vw, height: vh });
    return (
      proj.width > 6 &&
      proj.height > 6 &&
      proj.right > 0 &&
      proj.bottom > 0 &&
      proj.left < vw &&
      proj.top < vh
    );
  }

  function chartNumericAxisScreenXs(): number[] {
    const root = chartHosts[slideIndex]?.getRoot();
    if (!root) return [];
    const vw = window.innerWidth;
    const pairs: { i: number; x: number }[] = [];
    root.traverse((o) => {
      const idx = o.userData.chartNumericAxisIndex;
      if (typeof idx !== "number") return;
      const v = new THREE.Vector3();
      o.getWorldPosition(v);
      v.project(camera);
      pairs.push({ i: idx, x: (v.x * 0.5 + 0.5) * vw });
    });
    return [...pairs]
      .sort((a, b) => a.i - b.i)
      .map((e) => e.x);
  }

  function categoryScreenPairs(): { i: number; x: number; y: number }[] {
    const root = chartHosts[slideIndex]?.getRoot();
    if (!root) return [];
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pairs: { i: number; x: number; y: number }[] = [];
    root.traverse((o) => {
      const idx = o.userData.chartCategoryIndex;
      if (typeof idx !== "number") return;
      const v = new THREE.Vector3();
      o.getWorldPosition(v);
      v.project(camera);
      pairs.push({
        i: idx,
        x: (v.x * 0.5 + 0.5) * vw,
        y: (-v.y * 0.5 + 0.5) * vh,
      });
    });
    const byIndex = new Map<number, { x: number; y: number }>();
    for (const p of pairs) {
      const prev = byIndex.get(p.i);
      if (!prev || p.x < prev.x) byIndex.set(p.i, { x: p.x, y: p.y });
    }
    return [...byIndex.entries()]
      .sort((a, b) => a[0] - b[0])
      .map((e) => ({ i: e[0], x: e[1].x, y: e[1].y }));
  }

  function chartCategoryScreenXs(): number[] {
    return categoryScreenPairs().map((p) => p.x);
  }

  function chartCategoryScreenYs(): number[] {
    const slide = deck.slides[slideIndex]!;
    if (slide.type === "timeline" && window.innerWidth < 420) {
      return [...document.querySelectorAll<HTMLElement>(".chart-timeline-event")]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 2 && r.height > 2;
        })
        .map((el) => {
          const r = el.getBoundingClientRect();
          return r.top + r.height / 2;
        });
    }
    return categoryScreenPairs().map((p) => p.y);
  }

  function sampleTransitionFrame(): TransitionFrameSample {
    const layers = chartHudLayers(
      slideIndex,
      departingSlideIndex,
      flying(),
      rendering.flyDurationMs ? wideShotHudProgress(flightProgress) : flightProgress,
      deck.slides,
      testMode,
    );
    const depHost =
      departingSlideIndex >= 0 ? chartHosts[departingSlideIndex] : undefined;
    const actHost = chartHosts[slideIndex];
    let stackedFade = 0;
    if (stackedDeparting) {
      const composite = Math.min(
        1,
        stackedDeparting.interruptProgress +
          flightProgress * (1 - stackedDeparting.interruptProgress),
      );
      stackedFade = departingChartAlpha(composite);
    }
    const stackedHost =
      stackedDeparting !== null ? chartHosts[stackedDeparting.index] : undefined;
    const outgoingChartVisible =
      (departingSlideIndex >= 0 &&
        isChartSlide(deck.slides[departingSlideIndex]!) &&
        (depHost?.getLastFade() ?? 0) > 0.12 &&
        (depHost?.isMountShown() ?? false)) ||
      (stackedFade > 0.12 && (stackedHost?.isMountShown() ?? false));
    const incomingChartVisible =
      isChartSlide(deck.slides[slideIndex]!) &&
      (actHost?.getLastFade() ?? 0) > 0.05 &&
      (actHost?.isMountShown() ?? false);
    const anyChartOnScreen =
      (departingSlideIndex >= 0 && chartRootScreenVisible(departingSlideIndex)) ||
      chartRootScreenVisible(slideIndex) ||
      (outgoingChartVisible && (depHost?.getLastFade() ?? 0) > 0.18) ||
      (incomingChartVisible &&
        ((actHost?.getLastGrow() ?? 0) > 0.02 || (actHost?.getLastFade() ?? 0) > 0.32));
    return {
      flightProgress,
      flying: flying(),
      departingIndex: departingSlideIndex,
      activeIndex: slideIndex,
      departingFade: Math.max(depHost?.getLastFade() ?? 0, stackedFade),
      departingGrow: depHost?.getLastGrow() ?? 0,
      incomingFade: actHost?.getLastFade() ?? 0,
      incomingGrow: actHost?.getLastGrow() ?? 0,
      outgoingChartVisible,
      incomingChartVisible,
      anyChartOnScreen,
      hudLayersAbove30: layers.filter((l) => l.alpha > 0.3).length,
    };
  }

  function scrubFlight(progress: number) {
    if (!fromPose || !toPose) return;
    const prev = flightProgress;
    flightProgress = Math.max(0, Math.min(1, progress));
    if (prev < 1 && flightProgress >= 1) {
      finishFlightLanding();
      const pose = poses[slideIndex] ?? currentPose;
      applyCameraPose(camera, pose);
      currentPose = clonePose(pose);
      tickChartHostsForFrame(1_000_000);
      renderWebGL();
      renderPanelLayer();
      labelRenderer.render(scene, camera);
      return;
    }
    const pose = cameraPoseAtFlightProgress(flightProgress);
    applyCameraPose(camera, pose);
    currentPose = pose;
    syncChartsForSlide();
    syncChartHudDom();
    tickChartHostsForFrame(1_000_000);
    scene.updateMatrixWorld(true);
    renderWebGL();
    renderPanelLayer();
    labelRenderer.render(scene, camera);
  }

  function applyStackedDepartingChart() {
    if (!stackedDeparting || testMode) return;
    const { index, interruptProgress } = stackedDeparting;
    const composite = Math.min(
      1,
      interruptProgress + flightProgress * (1 - interruptProgress),
    );
    const alpha = departingChartAlpha(composite);
    if (alpha <= 0.02) {
      stackedDeparting = null;
      chartHosts[index]?.release();
      return;
    }
    ensureChartBuilt(index);
    const host = chartHosts[index]!;
    host.setMountVisible(true);
    host.setFade(alpha);
  }

  function chartLabelAlpha(index: number): number {
    const mount = stops[index]?.chartMount;
    const final = poses[index];
    if (!mount || !final) return 1;
    const reach = final.position.distanceTo(mount.getWorldPosition(_labelMountPosition));
    const now = camera.position.distanceTo(_labelMountPosition);
    return 1 - THREE.MathUtils.smoothstep(now, reach * 1.25, reach * 1.9);
  }

  function syncChartsForSlide() {
    const preserve: number[] = [];
    if (stackedDeparting) preserve.push(stackedDeparting.index);
    syncChartHostsForFlight({
      slides: deck.slides,
      stops,
      hosts: chartHosts,
      activeIndex: slideIndex,
      departingIndex: departingSlideIndex,
      flying: flying(),
      flightProgress,
      testMode,
      reducedMotion: reducedMotion || testMode,
      ensureChartBuilt,
      preserveHostIndices: preserve,
      labelAlpha: rendering.flyDurationMs ? chartLabelAlpha : undefined,
    });
    applyStackedDepartingChart();
  }

  /** Bar-race layout must match the final ranked frame, not an in-flight tick. */
  function settleChartForLayout(index: number, opts?: { layoutMeasure?: boolean }) {
    const slide = deck.slides[index]!;
    const host = chartHosts[index];
    if (!host) return;
    const full =
      slide.type === "bar-race" || testMode || opts?.layoutMeasure || flightProgress >= 1;
    const timeMs = full ? 1_000_000 : idleTimeMs;
    host.tick(timeMs, 1, 1);
  }

  function chartHeroBandBottom(): number {
    const hero = document.querySelector<HTMLElement>(".chart-hero");
    return hero ? hero.getBoundingClientRect().bottom + 12 : 0;
  }

  /** Top inset when panning/zooming chart content (bar-race clears the hero band). */
  function chartFitTopEdgePad(slide: (typeof deck.slides)[number], vw: number, vh: number): number {
    const base = vw < 420 ? 8 : vw < 768 ? 10 : 12;
    if (slide.type !== "bar-race") return base;
    const heroBottom = chartHeroBandBottom();
    const shortWide = vh < 460 && vw > vh * 1.05;
    if (shortWide) return Math.max(base, heroBottom + 10);
    return Math.max(base, heroBottom, vh * 0.17);
  }

  function syncPanelBackdrop() {
    const slide = deck.slides[slideIndex]!;
    const mount = stops[slideIndex]?.panelMount;
    if (!mount) return;
    const backdrop = mount.children[0];
    if (!(backdrop instanceof THREE.Mesh)) return;
    const hideOnPhoneTitle =
      slide.type === "title" && window.innerWidth <= 480 && window.innerHeight > window.innerWidth;
    backdrop.visible = !hideOnPhoneTitle;
    const mat = backdrop.material;
    if (!Array.isArray(mat) && mat instanceof THREE.MeshBasicMaterial) {
      mat.opacity = hideOnPhoneTitle ? 0 : 0.52;
    }
  }

  function syncChartHudDom() {
    const layers = chartHudLayers(
      slideIndex,
      departingSlideIndex,
      flying(),
      rendering.flyDurationMs ? wideShotHudProgress(flightProgress) : flightProgress,
      deck.slides,
      testMode,
    );
    const showHud = chartHudVisible(layers);
    chartHudEl.classList.toggle("visible", showHud);
    chartHudEl.style.opacity = "1";
    if (showHud) {
      chartHudEl.innerHTML = renderChartHudLayers(layers, deck.slides, chartAccent, worldMod.chartPalette, (i) =>
        chartHosts[i]?.getRaceState(),
      );
    } else {
      chartHudEl.innerHTML = "";
    }
    return showHud;
  }

  function renderSlideContent() {
    const slide = deck.slides[slideIndex]!;
    const maxFrag = maxFragmentSteps(slide);
    const step = Math.min(fragmentStep, maxFrag);
    syncChartsForSlide();
    syncPanelBackdrop();
    const onChart = isChartSlide(slide);
    syncChartHudDom();
    holo.object.visible = !onChart;
    if (onChart) {
      holo.element.style.display = "none";
      holo.element.style.opacity = "0";
      holo.element.style.pointerEvents = "none";
      holo.setHtml("");
      renderPanelLayer();
    } else {
      holo.element.style.display = "";
      holo.element.style.pointerEvents = "";
      if (!flying()) {
        holo.element.style.opacity = "1";
      }
      holo.setHtml(renderSlideHtml(slide, { slideIndex, fragmentStep: step }));
      renderPanelLayer();
    }
    hud.textContent = `${slideIndex + 1} / ${deck.slides.length}`;
    progress.style.width = `${((slideIndex + 1) / deck.slides.length) * 100}%`;

    const notes = slide.notes ?? "";
    presenterNotes.textContent = notes || "(No notes for this slide)";
    const nextSlide = deck.slides[slideIndex + 1];
    presenterNext.textContent = nextSlide
      ? `Next: ${slideId(nextSlide, slideIndex + 1)}`
      : "End of deck";
  }

  function updateSlideDom() {
    renderSlideContent();
    fitHoloPanel();
    requestAnimationFrame(() => {
      const active = deck.slides[slideIndex]!;
      if (!isChartSlide(active)) {
        applyStopCamera(slideIndex, idleTimeMs);
        const mount = stops[slideIndex]?.panelMount;
        if (mount) {
          orientPanel(mount, flightProgress, flying());
          holo.setReveal(flightProgress, flying(), reducedMotion || testMode);
        }
        renderPanelLayer();
      }
      measureDom();
    });
  }

  function offsetWithinRoot(el: HTMLElement, root: HTMLElement) {
    let top = 0;
    let left = 0;
    let node: HTMLElement | null = el;
    while (node && node !== root) {
      top += node.offsetTop;
      left += node.offsetLeft;
      node = node.offsetParent as HTMLElement | null;
    }
    return { top, left, width: el.offsetWidth, height: el.offsetHeight };
  }

  function registerPanelLayoutRects() {
    layoutManager.clear();
    const root = holo.inner;
    root.querySelectorAll<HTMLElement>("[data-layout-id]").forEach((el) => {
      const id = el.dataset.layoutId;
      if (!id) return;
      if (el.classList.contains("chart-label")) return;
      const box = offsetWithinRoot(el, root);
      layoutManager.register({
        id,
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        priority: Number(el.dataset.layoutPriority ?? "0"),
      });
    });
  }

  function measureVisibility() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const panelPx = holo.getPanelCssPx();
    const box = projectPanelBounds(holo.object, camera, panelPx, { width: vw, height: vh });
    const widthFrac = box.width / Math.max(vw, 1);
    const heightFrac = box.height / Math.max(vh, 1);
    const shortAxis = Math.min(vw, vh);
    const panelShortPx = Math.min(box.width, box.height);
    const shortFrac = panelShortPx / Math.max(shortAxis, 1);
    const phoneViewport = Math.min(vw, vh) < 420;
    const sizeOk = phoneViewport
      ? shortFrac >= 0.2 &&
        shortFrac <= 0.75 &&
        widthFrac >= 0.28 &&
        heightFrac >= 0.1
      : shortFrac >= 0.26 &&
        shortFrac <= 0.66 &&
        widthFrac >= 0.34 &&
        heightFrac >= 0.12;
    const areaFrac = (box.width * box.height) / Math.max(vw * vh, 1);
    const worldVisibleOk = areaFrac <= 0.7;
    const centered =
      box.centerX >= vw * 0.18 &&
      box.centerX <= vw * 0.82 &&
      box.centerY >= vh * 0.12 &&
      box.centerY <= vh * 0.88;
    const onScreen = box.onScreen;

    let minFontPx = 999;
    holo.inner
      .querySelectorAll("h1, h2, h3, li, p, .kpi-value, blockquote, .subtitle, .footnote, .kpi-delta")
      .forEach((el) => {
        const fs = parseFloat(getComputedStyle(el as HTMLElement).fontSize);
        if (!Number.isNaN(fs) && fs < minFontPx) minFontPx = fs;
      });
    if (minFontPx > 200) minFontPx = 16;

    return {
      visibilityOk:
        onScreen && centered && sizeOk && minFontPx >= (phoneViewport ? 12 : 14),
      worldVisibleOk,
      panelWidthFrac: widthFrac,
      panelAreaFrac: areaFrac,
      minFontPx: minFontPx > 200 ? 0 : minFontPx,
    };
  }

  function countHeavyLabelOverlaps(selectors: string): number {
    let count = 0;
    const els = [...document.querySelectorAll<HTMLElement>(selectors)].filter(
      (el) => getComputedStyle(el).visibility !== "hidden" && el.getClientRects().length > 0,
    );
    for (let i = 0; i < els.length; i++) {
      const a = els[i]!.getBoundingClientRect();
      for (let j = i + 1; j < els.length; j++) {
        const b = els[j]!.getBoundingClientRect();
        if (a.width < 2 || b.width < 2) continue;
        const gap = 4;
        const separated =
          a.right <= b.left + gap ||
          b.right <= a.left + gap ||
          a.bottom <= b.top + gap ||
          b.bottom <= a.top + gap;
        if (separated) continue;
        const iw = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const ih = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (iw <= 0 || ih <= 0) continue;
        const inter = iw * ih;
        const minArea = Math.min(a.width * a.height, b.width * b.height);
        if (inter / minArea > 0.48) count++;
      }
    }
    return count;
  }

  const _chartPanFwd = new THREE.Vector3();
  const _chartPanUp = new THREE.Vector3();
  const _chartRayCenter = new THREE.Vector3();
  const _chartRayDir = new THREE.Vector3();
  const _terrainRaycaster = new THREE.Raycaster();

  /** Laptop pies at the large size are framed by the real ring, not by the padded fit box. */
  function usesTrueRingBounds(): boolean {
    return (
      deck.slides[slideIndex]?.type === "pie" &&
      largeLaptopPieActive(chartHudLayoutFor(deck.slides[slideIndex] as ChartSlide, rendering.largeLaptopPie), {
        width: window.innerWidth,
        height: window.innerHeight,
      })
    );
  }

  function chartMeshScreenBounds(): ReturnType<typeof projectBoxBounds> | null {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (usesTrueRingBounds() && collectPieRingWorldVerts(_pieRingPoints)) {
      return projectPointsBounds(_pieRingPoints, camera, { width: vw, height: vh });
    }
    const chartRoot = chartHosts[slideIndex]?.getRoot();
    if (!chartRoot) return null;
    if (roomView) {
      const points: THREE.Vector3[] = [];
      return collectBarWorldVerts(chartRoot, points) ? projectPointsBounds(points, camera, { width: vw, height: vh }) : null;
    }
    const mount = stops[slideIndex]?.chartMount;
    const corners = mount ? chartFitCorners(mount, chartRoot) : [];
    return corners.length ? projectPointsBounds(corners, camera, { width: vw, height: vh }) : null;
  }

  function chartCompositeScreenBounds() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const mesh = chartMeshScreenBounds();
    if (!mesh) return null;
    labelRenderer.render(scene, camera);
    let screen = unionDomLabelBounds(
      mesh,
      { width: vw, height: vh },
      ".chart-3d-label-value, .chart-3d-label-category, .chart-3d-label-wrap, .chart-timeline-event, .chart-pie-label",
    );
    if (screen.bottom > vh + 12 && mesh.bottom < vh - 8) {
      const bottom = Math.min(screen.bottom, mesh.bottom + 36);
      screen = {
        ...screen,
        bottom,
        height: Math.max(bottom - screen.top, mesh.height),
        centerY: (screen.top + bottom) / 2,
      };
    }
    return screen;
  }

  function fitChartContentInFrame() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const slide = deck.slides[slideIndex]!;
    if (!isChartSlide(slide)) return;
    const pose = poses[slideIndex];
    const stop = stops[slideIndex];
    if (!pose || !stop?.chartMount) return;
    const shortWide = vh < 460 && vw > vh * 1.05;
    const piePhone = slide.type === "pie" && vw < 420;
    const pad = vw < 420 ? 16 : shortWide ? 6 : vw < 768 ? 10 : 12;
    const topPad = chartFitTopEdgePad(slide, vw, vh);
    const minInsideTarget = shortWide ? 0.9 : vw < 420 || vh < 460 ? 0.94 : 0.97;

    for (let iter = 0; iter < 28; iter++) {
      const screen = chartCompositeScreenBounds();
      if (!screen) return;
      const meshBounds = chartMeshScreenBounds();

      let dx = 0;
      if (screen.left < pad) dx += pad - screen.left;
      if (screen.right > vw - pad) dx -= screen.right - (vw - pad);
      const topEdge =
        slide.type === "bar-race" && meshBounds ? meshBounds.top : screen.top;
      let dy = 0;
      if (topEdge < topPad) dy += topPad - topEdge;
      if (screen.bottom > vh - pad) dy -= screen.bottom - (vh - pad);

      const margins = chartHudMargins(
        getViewportInfo(vw, vh, window.devicePixelRatio),
        chartHudLayoutFor(slide, rendering.largeLaptopPie),
      );
      const cov = projectedCoverage(screen, { width: vw, height: vh }, margins);
      const edgesOk =
        screen.left >= pad - 1 &&
        screen.right <= vw - pad + 1 &&
        topEdge >= topPad - 1 &&
        screen.bottom <= vh - pad + 1;

      if (
        Math.abs(dx) < 0.75 &&
        Math.abs(dy) < 0.75 &&
        edgesOk &&
        cov.insideViewportFrac >= minInsideTarget
      ) {
        return;
      }

      stop.chartMount.updateWorldMatrix(true, false);
      _chartPanFwd.set(1, 0, 0).transformDirection(stop.chartMount.matrixWorld).normalize();
      _chartPanUp.set(0, 1, 0).transformDirection(stop.chartMount.matrixWorld).normalize();
      const panScale =
        slide.type === "bar-race"
          ? vw < 420
            ? 0.0075
            : shortWide
              ? 0.0038
              : 0.0034
          : vw < 420
            ? 0.0055
            : shortWide
              ? 0.0022
              : 0.0015;
      const panBoost = Math.max(1, Math.abs(dx) / 80, Math.abs(dy) / 80);
      pose.target.addScaledVector(_chartPanFwd, dx * panScale * panBoost);
      pose.target.addScaledVector(_chartPanUp, -dy * panScale * panBoost);

      const dir = pose.position.clone().sub(pose.target);
      const dist = dir.length();
      if (dist > 0.01) {
        dir.normalize();
        if (!piePhone && (!edgesOk || cov.insideViewportFrac < minInsideTarget)) {
          const clipX = screen.left < pad || screen.right > vw - pad;
          const clipY = topEdge < topPad || screen.bottom > vh - pad;
          let zoom = 0.98;
          if (clipX || clipY) {
            const wideRaceTiny =
              slide.type === "bar-race" &&
              shortWide &&
              screen.height < vh * 0.12;
            if (wideRaceTiny) zoom = 0.93;
            else if (slide.type === "bar-race" && topEdge < topPad) zoom = 1.14;
            else if (clipX && screen.left < pad) zoom = 1.07;
            else zoom = 1.055;
          }
          pose.position.copy(pose.target).addScaledVector(dir, dist * zoom);
        }
      }

      poses[slideIndex] = {
        position: pose.position.clone(),
        target: pose.target.clone(),
        fov: pose.fov,
        roll: pose.roll,
      };
      applyCameraPose(camera, pose);
      scene.updateMatrixWorld(true);
    }
  }

  function resetChartPoseFromLayout(
    index = slideIndex,
    opts?: { chartScale?: number },
  ) {
    const vp = getViewportInfo(window.innerWidth, window.innerHeight, window.devicePixelRatio);
    if (opts?.chartScale != null) {
      stops[index]?.chartMount?.scale.setScalar(opts.chartScale);
    } else {
      applyChartMountScale(vp);
    }
    const slide = deck.slides[index]!;
    const stop = stops[index];
    if (
      stop?.chartMount &&
      isChartSlide(slide) &&
      slide.type === "timeline" &&
      vp.width > vp.height &&
      vp.height < 440
    ) {
      stop.chartMount.scale.setScalar(0.48 * 0.9);
    }
    const chartRoot = chartHosts[index]?.getRoot();
    let result = cameraForStop(index);
    if (stop?.chartMount && chartRoot && isChartSlide(slide)) {
      result = computeChartCameraForContent(
        stop.chartMount,
        chartRoot,
        vp,
        chartHudLayoutFor(slide, rendering.largeLaptopPie),
      );
    }
    poses[index] = {
      position: result.pose.position.clone(),
      target: result.pose.target.clone(),
      fov: result.pose.fov,
      roll: result.pose.roll,
    };
    worldScales[index] = result.worldScale;
    if (index === slideIndex) {
      applyCameraPose(camera, poses[index]!);
    }
  }

  function fitChartValueLabelsInFrame() {
    const vh = window.innerHeight;
    const pose = poses[slideIndex];
    if (!pose) return;
    for (let i = 0; i < 10; i++) {
      labelRenderer.render(scene, camera);
      let needDown = 0;
      let needUp = 0;
      document.querySelectorAll<HTMLElement>(".chart-3d-label-value").forEach((el) => {
        const r = el.getBoundingClientRect();
        const cy = (r.top + r.bottom) / 2;
        if (cy < 10) needDown++;
        if (cy > vh - 10) needUp++;
      });
      if (needDown === 0 && needUp === 0) return;
      const dir = pose.position.clone().sub(pose.target);
      let dist = dir.length();
      if (dist > 0.01) {
        dir.normalize();
        if (needDown > 0) {
          dist *= 1.06;
          pose.position.copy(pose.target).addScaledVector(dir, dist);
        } else if (needUp > 0) {
          dist *= 0.95;
          pose.position.copy(pose.target).addScaledVector(dir, dist);
        }
      }
      poses[slideIndex] = {
        position: pose.position.clone(),
        target: pose.target.clone(),
        fov: pose.fov,
        roll: pose.roll,
      };
      applyCameraPose(camera, pose);
      scene.updateMatrixWorld(true);
    }
  }

  function chartBarContrastOk(chartRoot: THREE.Object3D): boolean {
    const grass =
      deck.meta.world === "golf" ? worldMod.chartPalette?.grassBackground : undefined;
    if (grass !== undefined) {
      return chartSeriesSeparateFromGrass(chartRoot, grass).ok;
    }
    let lum = 0;
    let n = 0;
    chartRoot.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !o.userData.chartBar) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!(m instanceof THREE.MeshStandardMaterial)) continue;
        const c =
          m.emissiveIntensity > 0.05
            ? m.emissive
            : m.color;
        lum += 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
        n++;
      }
    });
    const bg = 0.04;
    return n > 0 && lum / n - bg >= 0.2;
  }

  function chartTerrainOcclusionOk(): boolean {
    const stop = stops[slideIndex];
    if (!stop?.chartMount) return true;
    scene.updateMatrixWorld(true);
    const root = chartHosts[slideIndex]?.getRoot();
    if (roomView && root) return barCentres(root).every(sightClear);
    return sightClear(_chartRayCenter.set(0, 0.55, 0).applyMatrix4(stop.chartMount.matrixWorld));
  }

  function barCentres(root: THREE.Object3D): THREE.Vector3[] {
    const centres: THREE.Vector3[] = [];
    root.traverseVisible((o) => {
      if (!(o instanceof THREE.Mesh) || !o.userData.chartBar || o.userData.excludeBounds) return;
      centres.push(new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()));
    });
    return centres;
  }

  /** True when no ground or tree stands between the camera and the point. */
  function sightClear(point: THREE.Vector3): boolean {
    _chartRayCenter.copy(point);
    _chartRayDir.copy(_chartRayCenter).sub(camera.position);
    const dist = _chartRayDir.length();
    if (dist < 0.4) return true;
    _chartRayDir.multiplyScalar(1 / dist);
    _terrainRaycaster.set(camera.position, _chartRayDir);
    _terrainRaycaster.far = dist - 0.2;
    const hits = _terrainRaycaster.intersectObjects(scene.children, true);
    for (const h of hits) {
      if (h.object.userData.golfTerrain || h.object.userData.golfTree || h.object.userData.chartFloor) return false;
    }
    return true;
  }

  function chartMeshWidthFrac(): number {
    const mesh = chartMeshScreenBounds();
    const vw = window.innerWidth;
    if (!mesh || vw <= 0) return 0;
    return mesh.width / vw;
  }

  const _pieRingVert = new THREE.Vector3();
  const _pieRingPoints: THREE.Vector3[] = [];

  function collectPieRingWorldVerts(out: THREE.Vector3[]): number {
    const pie = chartHosts[slideIndex]?.getRoot()?.getObjectByName("pie-geometry");
    return pie ? collectBarWorldVerts(pie, out) : 0;
  }

  function collectBarWorldVerts(root: THREE.Object3D, out: THREE.Vector3[]): number {
    scene.updateMatrixWorld(true);
    root.updateMatrixWorld(true);
    out.length = 0;
    root.traverseVisible((o) => {
      if (!(o instanceof THREE.Mesh) || !o.userData.chartBar) return;
      const pos = o.geometry.getAttribute("position");
      if (!pos) return;
      for (let i = 0; i < pos.count; i++) {
        _pieRingVert.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        out.push(_pieRingVert.clone());
      }
    });
    return out.length;
  }

  /** Projected horizontal span of pie slice mesh vertices (true outer ring width, not labels). */
  function chartPieRingMeshWidthFrac(): number {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const slide = deck.slides[slideIndex]!;
    if (slide.type !== "pie") return chartMeshWidthFrac();
    if (!collectPieRingWorldVerts(_pieRingPoints)) return 0;
    const proj = projectPointsBounds(_pieRingPoints, camera, { width: vw, height: vh });
    return proj.width / Math.max(vw, 1);
  }

  /** Screen extents of each visible race bar and its labels, at the final standings. */
  function measureRaceBars(): RaceBarReport[] {
    const root = chartHosts[slideIndex]?.getRoot();
    if (!root || deck.slides[slideIndex]!.type !== "bar-race") return [];
    settleChartForLayout(slideIndex, { layoutMeasure: true });
    scene.updateMatrixWorld(true);
    labelRenderer.render(scene, camera);
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const bars: RaceBarReport[] = [];
    const points: THREE.Vector3[] = [];
    root.traverseVisible((o) => {
      if (typeof o.userData.raceBar !== "string") return;
      collectBarWorldVerts(o, points);
      const bar = projectPointsBounds(points, camera, viewport);
      const span = (kind: "category" | "value") => {
        const label = o.children.find(
          (c): c is CSS2DObject => c instanceof CSS2DObject && c.element.classList.contains(`chart-3d-label-${kind}`),
        );
        const r = label?.element.getBoundingClientRect();
        return { left: r?.left ?? NaN, right: r?.right ?? NaN, text: label?.element.textContent ?? "" };
      };
      bars.push({ label: o.userData.raceBar, top: bar.top, left: bar.left, right: bar.right, name: span("category"), value: span("value") });
    });
    return bars.sort((a, b) => a.top - b.top);
  }

  /** True width of the race bars themselves, without the padded fit box. */
  function raceBarsWidthFrac(): number {
    const bars = measureRaceBars();
    if (!bars.length) return 0;
    return (Math.max(...bars.map((b) => b.right)) - Math.min(...bars.map((b) => b.left))) / window.innerWidth;
  }

  function chartWidthGateFrac(): number {
    const slide = deck.slides[slideIndex]!;
    if (slide.type === "pie") return chartPieRingMeshWidthFrac();
    if (slide.type === "bar-race") return raceBarsWidthFrac();
    return chartMeshWidthFrac();
  }

  /** Phone pie: dolly in only until true ring width is ~45–50% of the viewport. */
  function refinePhonePieRingDollyIn() {
    const slide = deck.slides[slideIndex]!;
    if (slide.type !== "pie" || window.innerWidth >= 420) return;
    const minW = 0.45;
    const maxW = 0.5;
    let pose = poses[slideIndex];
    if (!pose) return;
    for (let i = 0; i < 28; i++) {
      applyCameraPose(camera, pose);
      scene.updateMatrixWorld(true);
      labelRenderer.render(scene, camera);
      let w = chartPieRingMeshWidthFrac();
      let cq = measureChartQuality();
      if (w >= minW && w <= maxW && cq.chartOk && cq.labelsOk) {
        poses[slideIndex] = {
          position: pose.position.clone(),
          target: pose.target.clone(),
          fov: pose.fov,
          roll: pose.roll,
        };
        return;
      }
      if (w >= maxW) break;
      if (w < minW) {
        fitChartValueLabelsInFrame();
        fitChartContentInFrame();
        labelRenderer.render(scene, camera);
        w = chartPieRingMeshWidthFrac();
        cq = measureChartQuality();
        if (w >= minW && w <= maxW && cq.chartOk && cq.labelsOk) {
          poses[slideIndex] = {
            position: pose.position.clone(),
            target: pose.target.clone(),
            fov: pose.fov,
            roll: pose.roll,
          };
          return;
        }
        const dist = pose.position.distanceTo(pose.target);
        if (dist < 0.12) break;
        const dir = pose.position.clone().sub(pose.target).normalize();
        pose.position.copy(pose.target).addScaledVector(dir, dist * 0.91);
        poses[slideIndex] = {
          position: pose.position.clone(),
          target: pose.target.clone(),
          fov: pose.fov,
          roll: pose.roll,
        };
      } else {
        break;
      }
    }
    if (poses[slideIndex]) {
      applyCameraPose(camera, poses[slideIndex]!);
      fitChartValueLabelsInFrame();
      fitChartContentInFrame();
      labelRenderer.render(scene, camera);
    }
  }

  /** Open-stage bar/waterfall/etc.: dolly in only until mesh width ≥ 55% (never zoom out). */
  function refineGolfNonPieChartDollyIn() {
    if (!openStage) return;
    const slide = deck.slides[slideIndex]!;
    if (!isChartSlide(slide) || slide.type === "pie") return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (vh < 460 && vw > vh * 1.05) return;
    const min = 0.55;
    let pose = poses[slideIndex];
    if (!pose) return;
    for (let i = 0; i < 24; i++) {
      applyCameraPose(camera, pose);
      scene.updateMatrixWorld(true);
      labelRenderer.render(scene, camera);
      const widthFrac = chartWidthGateFrac();
      const cq = measureChartQuality();
      if (widthFrac >= min && cq.chartOk && cq.labelsOk) {
        poses[slideIndex] = {
          position: pose.position.clone(),
          target: pose.target.clone(),
          fov: pose.fov,
          roll: pose.roll,
        };
        return;
      }
      if (widthFrac >= min) break;
      const dist = pose.position.distanceTo(pose.target);
      if (dist < 0.12) break;
      const dir = pose.position.clone().sub(pose.target).normalize();
      pose.position.copy(pose.target).addScaledVector(dir, dist * 0.93);
      poses[slideIndex] = {
        position: pose.position.clone(),
        target: pose.target.clone(),
        fov: pose.fov,
        roll: pose.roll,
      };
    }
    if (poses[slideIndex]) applyCameraPose(camera, poses[slideIndex]!);
  }

  /** Highest course surface below the chart's bars, sampled on a grid over their footprint. */
  function highestTerrainUnder(chartRoot: THREE.Object3D): number {
    const terrain: THREE.Object3D[] = [];
    scene.traverse((o) => {
      if (o.userData.golfTerrain || o.userData.chartFloor) terrain.push(o);
    });
    const footprint = new THREE.Box3();
    chartRoot.traverse((o) => {
      if (o instanceof THREE.Mesh && o.userData.chartBar === true) footprint.expandByObject(o);
    });
    let top = -Infinity;
    if (footprint.isEmpty()) return top;
    const steps = 4;
    _chartRayDir.set(0, -1, 0);
    _terrainRaycaster.far = Infinity;
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; j <= steps; j++) {
        _chartRayCenter.set(
          THREE.MathUtils.lerp(footprint.min.x, footprint.max.x, i / steps),
          // Start at the chart, so floors above it in a building do not count as ground.
          rendering.openStage ? footprint.min.y + 1 : 50,
          THREE.MathUtils.lerp(footprint.min.z, footprint.max.z, j / steps),
        );
        _terrainRaycaster.set(_chartRayCenter, _chartRayDir);
        const hit = _terrainRaycaster.intersectObjects(terrain, false)[0];
        if (hit) top = Math.max(top, hit.point.y);
      }
    }
    return top;
  }

  function measurePieLeadersOnSlices(): boolean {
    const pie = chartHosts[slideIndex]?.getRoot()?.getObjectByName("pie-geometry");
    if (!pie) return false;
    scene.updateMatrixWorld(true);
    const slices = pie.children.filter((o) => o.userData.pieSlice !== undefined);
    const leaders = pie.children.filter((o): o is THREE.Line => o.userData.pieLeader !== undefined);
    _terrainRaycaster.far = Infinity;
    return (
      leaders.length === slices.length &&
      leaders.every((leader) => {
        _chartRayCenter
          .fromBufferAttribute(leader.geometry.getAttribute("position") as THREE.BufferAttribute, 0)
          .applyMatrix4(leader.matrixWorld);
        _chartRayCenter.y += 20;
        _terrainRaycaster.set(_chartRayCenter, _chartRayDir.set(0, -1, 0));
        const hit = _terrainRaycaster.intersectObjects(slices, false)[0];
        return hit?.object.userData.pieSlice === leader.userData.pieLeader;
      })
    );
  }

  function measureGolfChartMeshGroundClearance() {
    const root = chartHosts[slideIndex]?.getRoot();
    const stop = stops[slideIndex];
    if (!openStage || !root || !stop?.chartStop) {
      return { minMeshWorldY: Infinity, referenceY: GOLF_CHART_DISC_TOP_Y, ok: true };
    }
    scene.updateMatrixWorld(true);
    const groundTop = Math.max(GOLF_CHART_DISC_TOP_Y, highestTerrainUnder(root));
    const slide = deck.slides[slideIndex]!;
    let minY = Infinity;
    const groundMesh = (o: THREE.Object3D): o is THREE.Mesh =>
      o instanceof THREE.Mesh && o.userData.chartBar === true;
    if (slide.type === "waterfall") {
      root.traverse((o) => {
        if (!groundMesh(o) || !o.userData.waterfallSubtotal) return;
        const box = new THREE.Box3().setFromObject(o);
        minY = Math.min(minY, box.min.y);
      });
    } else {
      root.traverse((o) => {
        if (!groundMesh(o)) return;
        const box = new THREE.Box3().setFromObject(o);
        minY = Math.min(minY, box.min.y);
      });
    }
    if (!Number.isFinite(minY)) {
      return { minMeshWorldY: Infinity, referenceY: groundTop, ok: true };
    }
    const slack = 0.04;
    return {
      minMeshWorldY: minY,
      referenceY: groundTop,
      ok: minY >= groundTop - slack,
    };
  }

  function measureChartGrassColorSeparation() {
    const grass =
      deck.meta.world === "golf" ? worldMod.chartPalette?.grassBackground : undefined;
    const root = chartHosts[slideIndex]?.getRoot();
    if (!grass || !root) {
      return { ok: true, worst: 1, minRequired: CHART_GRASS_SEPARATION_MIN };
    }
    const result = chartSeriesSeparateFromGrass(root, grass);
    return { ...result, minRequired: CHART_GRASS_SEPARATION_MIN };
  }

  function measureRendererStats() {
    scene.updateMatrixWorld(true);
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
    return {
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
    };
  }

  function measureFrameFps(sampleMs = 2500): Promise<number> {
    return new Promise((resolve) => {
      const t0 = performance.now();
      let frames = 0;
      const step = () => {
        frames++;
        if (performance.now() - t0 >= sampleMs) {
          resolve((frames * 1000) / (performance.now() - t0));
          return;
        }
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  function measureGolfChartGates() {
    scene.updateMatrixWorld(true);
    const stop = stops[slideIndex];
    const vw = window.innerWidth;
    const chartWidthFrac = chartWidthGateFrac();
    const pieRingWidthFrac = chartPieRingMeshWidthFrac();
    let chartCenter: { x: number; y: number } | null = null;
    if (stop?.chartMount) {
      _chartRayCenter.set(0, 0.55, 0).applyMatrix4(stop.chartMount.matrixWorld);
      _chartRayCenter.project(camera);
      chartCenter = {
        x: (_chartRayCenter.x * 0.5 + 0.5) * vw,
        y: (-_chartRayCenter.y * 0.5 + 0.5) * window.innerHeight,
      };
    }
    return {
      chartWidthFrac,
      pieRingWidthFrac,
      terrainOcclusionOk: chartTerrainOcclusionOk(),
      chartCenter,
    };
  }

  function chartHoloOcclusionOk(): boolean {
    const slide = deck.slides[slideIndex]!;
    if (!isChartSlide(slide)) return true;
    const holoR = holo.element.getBoundingClientRect();
    if (!holo.object.visible || holo.element.style.display === "none") {
      return holoR.width * holoR.height < 80;
    }
    if (holoR.width * holoR.height < 80) return true;
    const screen = chartCompositeScreenBounds();
    if (!screen) return true;
    const il = Math.max(holoR.left, screen.left);
    const ir = Math.min(holoR.right, screen.right);
    const it = Math.max(holoR.top, screen.top);
    const ib = Math.min(holoR.bottom, screen.bottom);
    const inter = Math.max(0, ir - il) * Math.max(0, ib - it);
    const chartArea = Math.max(screen.width * screen.height, 1);
    return inter / chartArea < 0.035;
  }

  function measureChartQuality(): {
    chartOk: boolean;
    labelsOk: boolean;
    overflowOk: boolean;
    visibilityOk: boolean;
    worldVisibleOk: boolean;
    chartAreaFrac: number;
    chartInsideFrac: number;
    chartAvailableAreaFrac: number;
    chartContrastOk: boolean;
    chartWidthFrac: number;
    terrainOcclusionOk: boolean;
    minFontPx: number;
    _screen?: MeasureReport["_screen"];
  } {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const slide = deck.slides[slideIndex]!;
    if (!isChartSlide(slide)) {
      return {
        chartOk: false,
        labelsOk: false,
        overflowOk: false,
        visibilityOk: false,
        worldVisibleOk: false,
        chartAreaFrac: 0,
        chartInsideFrac: 0,
        chartAvailableAreaFrac: 0,
        chartContrastOk: false,
        chartWidthFrac: 0,
        terrainOcclusionOk: true,
        minFontPx: 0,
      };
    }
    labelRenderer.render(scene, camera);
    const chartRoot = chartHosts[slideIndex]?.getRoot();
    if (!chartRoot) {
      return {
        chartOk: false,
        labelsOk: false,
        overflowOk: false,
        visibilityOk: false,
        worldVisibleOk: false,
        chartAreaFrac: 0,
        chartInsideFrac: 0,
        chartAvailableAreaFrac: 0,
        chartContrastOk: false,
        chartWidthFrac: 0,
        terrainOcclusionOk: true,
        minFontPx: 0,
      };
    }
    let screen = chartCompositeScreenBounds();
    const piePhoneQa = slide.type === "pie" && vw < 420;
    if (piePhoneQa && collectPieRingWorldVerts(_pieRingPoints)) {
      const ringScreen = projectPointsBounds(_pieRingPoints, camera, { width: vw, height: vh });
      labelRenderer.render(scene, camera);
      screen = unionDomLabelBounds(
        ringScreen,
        { width: vw, height: vh },
        ".chart-pie-label",
      );
    }
    const meshScreen = chartMeshScreenBounds();
    if (!screen) {
      return {
        chartOk: false,
        labelsOk: false,
        overflowOk: false,
        visibilityOk: false,
        worldVisibleOk: false,
        chartAreaFrac: 0,
        chartInsideFrac: 0,
        chartAvailableAreaFrac: 0,
        chartContrastOk: false,
        chartWidthFrac: 0,
        terrainOcclusionOk: true,
        minFontPx: 0,
      };
    }
    const vis = visibleViewportFraction(screen, { width: vw, height: vh });
    const chartAreaFrac = vis.areaFrac;
    const margins = chartHudMargins(getViewportInfo(vw, vh, window.devicePixelRatio), chartHudLayoutFor(slide, rendering.largeLaptopPie));
    const cov = projectedCoverage(screen, { width: vw, height: vh }, margins);
    const chartInsideFrac = cov.insideViewportFrac;
    const chartAvailableAreaFrac = cov.availableAreaFrac;
    const chartContrastOk = chartBarContrastOk(chartRoot);
    const shortViewport = vh < 460 || vw < 460;
    const shortWide = vh < 460 && vw > vh * 1.05;
    const edgePad = vw < 420 ? 8 : shortWide ? 6 : 10;
    const edgeSlack = shortWide ? 12 : vw < 420 ? 2 : 0;
    const edgeVert = meshScreen && meshScreen.bottom <= vh + 4 ? meshScreen : screen;
    let frameTopOk = edgeVert.top >= edgePad - edgeSlack;
    if (slide.type === "bar-race") {
      if (shortWide) {
        frameTopOk =
          screen.top >= edgePad - edgeSlack &&
          edgeVert.bottom <= vh - edgePad + edgeSlack;
      } else if (openStage) {
        frameTopOk =
          edgeVert.top >= edgePad - edgeSlack &&
          edgeVert.bottom <= vh - edgePad + edgeSlack;
      } else {
        const heroBottom = chartHeroBandBottom();
        const heroSlack = Math.max(edgeSlack, 6);
        frameTopOk =
          screen.top >= heroBottom - heroSlack &&
          edgeVert.bottom <= vh - edgePad + edgeSlack &&
          edgeVert.top >= edgePad - edgeSlack;
      }
    }
    const frameEdgesOk =
      screen.left >= edgePad - edgeSlack &&
      screen.right <= vw - edgePad + edgeSlack &&
      frameTopOk &&
      edgeVert.bottom <= vh - edgePad + edgeSlack;
    const slideType = slide.type;
    const minAvail =
      slideType === "timeline" && shortViewport
        ? 0.34
        : shortViewport
          ? 0.38
          : 0.42;
    const minInside =
      slideType === "bar-race" && shortWide
        ? 0.72
        : slideType === "timeline"
          ? shortWide
            ? 0.84
            : shortViewport
              ? 0.86
              : 0.84
          : shortWide
            ? 0.9
            : shortViewport
              ? 0.94
              : 0.97;
    const minChartArea =
      slideType === "bar-race" && shortWide
        ? 0.17
        : slideType === "bar-race"
          ? 0.2
          : 0.22;
    const chartWidthFrac = chartWidthGateFrac();
    const terrainOcclusionOk =
      openStage ? chartTerrainOcclusionOk() : true;
    const pieRingGateOk =
      piePhoneQa && chartWidthFrac >= 0.45 && chartWidthFrac <= 0.505;
    const areaGateOk =
      pieRingGateOk ||
      (chartInsideFrac >= minInside &&
        chartAvailableAreaFrac >= minAvail &&
        chartAreaFrac >= minChartArea);
    const chartOk =
      vis.onScreen &&
      frameEdgesOk &&
      areaGateOk &&
      chartContrastOk &&
      terrainOcclusionOk;


    const labelSel =
      ".chart-3d-label-value, .chart-3d-label-category, .chart-hero-title, .chart-hero-value, .chart-race-period, .chart-side-panel td, .chart-side-panel th";
    let minFontPx = 999;
    let offScreenValueLabels = 0;
    document.querySelectorAll<HTMLElement>(labelSel).forEach((el) => {
      if (getComputedStyle(el).visibility === "hidden") return;
      const r = el.getBoundingClientRect();
      const on =
        r.right > 4 && r.bottom > 4 && r.left < vw - 4 && r.top < vh - 4 && r.width > 2 && r.height > 2;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      const countsForMin =
        el.classList.contains("chart-3d-label-value") ||
        el.classList.contains("chart-3d-label-category");
      if (on && !Number.isNaN(fs) && countsForMin) minFontPx = Math.min(minFontPx, fs);
      if (el.classList.contains("chart-3d-label-value")) {
        const intersects =
          r.right > 2 && r.bottom > 2 && r.left < vw - 2 && r.top < vh - 2 && r.width > 1;
        if (!intersects) offScreenValueLabels++;
      }
    });
    if (minFontPx > 200) minFontPx = 14;
    const minRequired = vw < 420 ? 13 : 16;
    const visible3d = [...document.querySelectorAll<HTMLElement>(".chart-3d-label-value, .chart-3d-label-category")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2 && r.bottom > 0 && r.right > 0 && r.left < vw && r.top < vh;
    }).length;
    const overlapCap = vh < 480 ? 12 : 6;
    const maxOffScreenValues = vw < 420 ? 2 : vh < 460 ? 2 : 0;
    const labelsOk =
      countHeavyLabelOverlaps(".chart-3d-label-value") <= overlapCap &&
      minFontPx >= minRequired &&
      visible3d >= 1 &&
      offScreenValueLabels <= maxOffScreenValues;

    const hudRoot = chartHudEl.querySelector(".chart-hud-inner");
    const hudOverflowSlack = slide.type === "bar-race" ? 16 : 4;
    const overflowOk = hudRoot
      ? hudRoot.scrollWidth <= chartHudEl.clientWidth + hudOverflowSlack &&
        hudRoot.scrollHeight <= chartHudEl.clientHeight + hudOverflowSlack
      : true;

    return {
      chartOk,
      labelsOk,
      overflowOk,
      visibilityOk: chartOk,
      worldVisibleOk: chartOk,
      chartAreaFrac,
      chartInsideFrac,
      chartAvailableAreaFrac,
      chartContrastOk,
      chartWidthFrac,
      terrainOcclusionOk,
      minFontPx,
      _screen: testMode
        ? {
            onScreen: vis.onScreen,
            centered: chartInsideFrac >= 0.98 && chartAvailableAreaFrac >= 0.45,
            centerX: vis.centerX,
            centerY: vis.centerY,
            left: screen.left,
            top: screen.top,
            right: screen.right,
            bottom: screen.bottom,
          }
        : undefined,
    };
  }

  /** Screen boxes of the chart's bars, one per mesh. */
  function barRects(root: THREE.Object3D): NamedRect[] {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const rects: NamedRect[] = [];
    const points: THREE.Vector3[] = [];
    root.traverseVisible((o) => {
      if (!(o instanceof THREE.Mesh) || !o.userData.chartBar || o.userData.excludeBounds) return;
      const pos = o.geometry.getAttribute("position");
      points.length = 0;
      for (let i = 0; i < pos.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
      rects.push({ name: "a bar", rect: projectPointsBounds(points, camera, viewport) });
    });
    return rects;
  }

  /** True when the cut edge of a floor or ceiling covers part of the chart or its text. */
  function floorEdgeCrosses(area: ReturnType<typeof projectBoxBounds>): boolean {
    const edges: THREE.Object3D[] = [];
    scene.traverse((o) => {
      if (o.userData.floorEdge) edges.push(o);
    });
    const steps = 8;
    _terrainRaycaster.far = Infinity;
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; j <= steps; j++) {
        const x = THREE.MathUtils.lerp(area.left, area.right, i / steps) / window.innerWidth;
        const y = THREE.MathUtils.lerp(area.top, area.bottom, j / steps) / window.innerHeight;
        _terrainRaycaster.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), camera);
        if (_terrainRaycaster.intersectObjects(edges, false).length) return true;
      }
    }
    return false;
  }

  function measureLayoutIssues(): string[] {
    const slide = deck.slides[slideIndex]!;
    const chips = hudChips();
    if (!isChartSlide(slide)) {
      const panel: NamedRect = { name: "the text panel", rect: holo.element.getBoundingClientRect() };
      return [...panelOverflow(holo.element), ...collisions([panel], chips)];
    }
    const root = chartHosts[slideIndex]?.getRoot();
    if (!root) return ["the chart is missing"];
    settleChartForLayout(slideIndex, { layoutMeasure: true });
    scene.updateMatrixWorld(true);
    labelRenderer.render(scene, camera);
    const boxes = [...chartHudEl.querySelectorAll<HTMLElement>(".chart-race-period, .chart-race-progress, .chart-race-replay, .chart-side-panel")]
      .map((el): NamedRect => ({ name: `.${el.className}`, rect: el.getBoundingClientRect() }));
    // The headline paints nothing but its text.
    const headline = [...chartHudEl.querySelectorAll(".chart-hero")].flatMap(textLines);
    const blocks = [...headline, ...boxes];
    const shown = [...document.querySelectorAll<HTMLElement>(CHART_TEXT)].filter((el) => el.checkVisibility());
    const text = (els: HTMLElement[]) => els.flatMap((el) => textLines(el));
    const labels = text(shown);
    const bars = barRects(root);
    const issues = [
      ...collisions(blocks, chips),
      ...collisions(labels, chips),
      ...collisions(bars, chips),
      ...collisions(labels, blocks),
      ...collisions(bars, blocks),
      ...collisions(headline, boxes),
      ...boxes.flatMap((box, i) => collisions([box], boxes.slice(i + 1))),
      ...[...chartHudEl.querySelectorAll<HTMLElement>(".chart-side-panel")].flatMap(panelOverflow),
    ];
    // Race names stand on their bars, and pie labels hang over the corners of a round ring's box.
    if (slide.type === "bar" || slide.type === "waterfall" || slide.type === "funnel" || slide.type === "line-area") {
      issues.push(...collisions(text(shown.filter((el) => el.classList.contains("chart-3d-label-category"))), bars));
    }
    if (roomFramesChart(window.innerWidth, window.innerHeight)) {
      scene.traverse((o) => {
        if (o.userData.chartBoard !== slideIndex) return;
        const viewport = { width: window.innerWidth, height: window.innerHeight };
        const corners: THREE.Vector3[] = [];
        o.traverse((part) => {
          if (!(part instanceof THREE.Mesh)) return;
          const pos = part.geometry.getAttribute("position");
          for (let i = 0; i < pos.count; i++) corners.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(part.matrixWorld));
        });
        const board: NamedRect = { name: "the chart's frame", rect: projectPointsBounds(corners, camera, viewport) };
        const { left, top, right, bottom } = board.rect;
        if (left < 0 || top < 0 || right > viewport.width || bottom > viewport.height) issues.push(`${board.name} runs off the screen`);
        issues.push(...collisions([board], [...chips, ...blocks]));
      });
    }
    const area = chartCompositeScreenBounds();
    if (area && floorEdgeCrosses(area)) issues.push("the edge of a floor crosses the chart");
    return [...new Set(issues)];
  }

  type MeasureReportExt = MeasureReport & {
    holoOcclusionOk?: boolean;
  };

  function measureDom(): MeasureReportExt {
    const slide = deck.slides[slideIndex]!;
    if (flightProgress >= 1) {
      if (isChartSlide(slide) && poses[slideIndex]) {
        applyCameraPose(camera, poses[slideIndex]!);
      } else {
        applyStopCamera(slideIndex);
      }
    }
    const onChart = isChartSlide(slide);
    const mount = stops[slideIndex]?.panelMount;
    if (mount && !onChart) {
      orientPanel(mount, flightProgress, flightProgress < 1);
      holo.setReveal(flightProgress, flightProgress < 1, reducedMotion || testMode);
      renderPanelLayer();
    }
    if (onChart) {
      settleChartForLayout(slideIndex, { layoutMeasure: true });
      scene.updateMatrixWorld(true);
      labelRenderer.render(scene, camera);
      const cq = measureChartQuality();
      const holoOk = chartHoloOcclusionOk();
      return {
        slideId: slideId(slide, slideIndex),
        overflowOk: cq.overflowOk,
        labelsOk: cq.labelsOk,
        visibilityOk: cq.visibilityOk && holoOk,
        worldVisibleOk: cq.worldVisibleOk && holoOk,
        chartOk: cq.chartOk,
        holoOcclusionOk: holoOk,
        panelWidthFrac: 0,
        panelAreaFrac: cq.chartAreaFrac,
        chartAreaFrac: cq.chartAreaFrac,
        chartInsideFrac: cq.chartInsideFrac,
        chartAvailableAreaFrac: cq.chartAvailableAreaFrac,
        chartContrastOk: cq.chartContrastOk,
        chartWidthFrac: cq.chartWidthFrac,
        terrainOcclusionOk: cq.terrainOcclusionOk,
        minFontPx: cq.minFontPx,
        has3d: true,
        _screen: cq._screen,
      };
    }

    const cssPx = holo.getPanelCssPx();
    const pw = holo.inner.clientWidth || cssPx.width;
    const ph = holo.inner.clientHeight || cssPx.height;
    const vis = measureVisibility();
    if (pw < 40 || ph < 40) {
      return {
        slideId: slideId(slide, slideIndex),
        overflowOk: false,
        labelsOk: true,
        visibilityOk: false,
        worldVisibleOk: false,
        chartOk: true,
        panelWidthFrac: vis.panelWidthFrac,
        panelAreaFrac: vis.panelAreaFrac,
        chartAreaFrac: 0,
        minFontPx: vis.minFontPx,
        has3d: true,
      };
    }
    registerPanelLayoutRects();
    const m = layoutManager.measure(pw, ph, null);
    const innerOverflow =
      holo.inner.scrollWidth > pw + 4 || holo.inner.scrollHeight > ph + 4 || (!flying() && panelOverflow(holo.element).length > 0);

    return {
      slideId: slideId(slide, slideIndex),
      overflowOk: !innerOverflow && holo.inner.textContent.trim().length > 0 && !m.overflow,
      labelsOk: !m.overlaps,
      visibilityOk: vis.visibilityOk && vis.worldVisibleOk,
      worldVisibleOk: vis.worldVisibleOk,
      chartOk: true,
      panelWidthFrac: vis.panelWidthFrac,
      panelAreaFrac: vis.panelAreaFrac,
      chartAreaFrac: 0,
      minFontPx: vis.minFontPx,
      has3d: true,
    };
  }

  function goTo(index: number, frag = 99) {
    const clamped = Math.max(0, Math.min(deck.slides.length - 1, index));
    if (clamped !== slideIndex) {
      const fromIdx = slideIndex;
      if (flying() && !testMode && departingSlideIndex >= 0 && departingSlideIndex !== fromIdx) {
        stackedDeparting = {
          index: departingSlideIndex,
          interruptProgress: flightProgress,
        };
      } else if (!flying()) {
        stackedDeparting = null;
      }
      if (flying() && !testMode && isChartSlide(deck.slides[fromIdx]!)) {
        ensureChartBuilt(fromIdx);
        chartHosts[fromIdx]?.setMountVisible(true);
        chartHosts[fromIdx]?.setFade(1);
      }
      departingSlideIndex = testMode ? -1 : fromIdx;
      if (testMode && fromIdx !== clamped) {
        chartHosts[fromIdx]?.release();
      }
      fragmentStep = Math.min(frag, maxFragmentSteps(deck.slides[clamped]!));
      startFlight(fromIdx, clamped);
      slideIndex = clamped;
      updateSlideDom();
      if (testMode) {
        applyStopCamera(slideIndex);
        if (!isChartSlide(deck.slides[slideIndex]!)) {
          const mount = stops[slideIndex]?.panelMount;
          if (mount) orientPanel(mount, 1, false);
          renderPanelLayer();
        }
      }
      // Framing the chart takes time; leave it out of the flight's first step.
      clock.getDelta();
    } else {
      fragmentStep = Math.min(frag, maxFragmentSteps(deck.slides[slideIndex]!));
      updateSlideDom();
    }
  }

  function next() {
    const slide = deck.slides[slideIndex]!;
    const maxFrag = maxFragmentSteps(slide);
    if (fragmentStep < maxFrag) {
      fragmentStep++;
      updateSlideDom();
      return;
    }
    if (slideIndex < deck.slides.length - 1) goTo(slideIndex + 1, 0);
  }

  function prev() {
    if (fragmentStep > 0) {
      fragmentStep--;
      updateSlideDom();
      return;
    }
    if (slideIndex > 0) {
      const prevSlide = deck.slides[slideIndex - 1]!;
      goTo(slideIndex - 1, maxFragmentSteps(prevSlide));
    }
  }

  window.__LIVE_DECK__ = {
    get totalSlides() {
      return deck.slides.length;
    },
    get currentIndex() {
      return slideIndex;
    },
    get flightProgress() {
      return flightProgress;
    },
    get flying() {
      return flying();
    },
    goTo,
    next,
    prev,
    measureSlide: measureDom,
    measureGolfChartGates,
    measureRaceBars,
    cameraPose: () => ({
      position: camera.position.toArray(),
      quaternion: camera.quaternion.toArray(),
      fov: camera.fov,
    }),
    measurePieRingWidthFrac: () => chartPieRingMeshWidthFrac(),
    measurePieLeadersOnSlices,
    measureChartLabelOverlaps: (selectors: string) => countHeavyLabelOverlaps(selectors),
    measureGolfChartMeshGroundClearance: () => measureGolfChartMeshGroundClearance(),
    measureChartGrassColorSeparation,
    measureLayoutIssues,
    measureRendererStats,
    measureFrameFps,
    setFlightScrubPaused(paused: boolean) {
      flightScrubPaused = paused;
    },
    scrubFlight,
    sampleTransitionFrame,
    chartCategoryScreenXs,
    chartNumericAxisScreenXs,
    chartCategoryScreenYs,
  };

  window.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight" || e.key === " " || e.key === "PageDown") {
      e.preventDefault();
      next();
    } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
      e.preventDefault();
      prev();
    } else if (e.key === "Home") {
      e.preventDefault();
      goTo(0, 0);
    } else if (e.key === "End") {
      e.preventDefault();
      goTo(deck.slides.length - 1, 99);
    } else if (e.key === "n" && e.altKey) {
      presenterPanel.classList.toggle("visible");
    } else if (e.key === "f") {
      if (!document.fullscreenElement) void document.documentElement.requestFullscreen();
      else void document.exitFullscreen();
    }
  });

  let touchX = 0;
  window.addEventListener("touchstart", (e) => {
    touchX = e.changedTouches[0]?.clientX ?? 0;
  }, { passive: true });
  window.addEventListener("touchend", (e) => {
    const dx = (e.changedTouches[0]?.clientX ?? 0) - touchX;
    if (Math.abs(dx) > 50) {
      if (dx < 0) next();
      else prev();
    }
  }, { passive: true });

  document.getElementById("tap-next")?.addEventListener("click", next);
  document.getElementById("tap-back")?.addEventListener("click", prev);
  document.getElementById("notes-toggle")?.addEventListener("click", () => {
    presenterPanel.classList.toggle("visible");
  });


  function animate() {
    requestAnimationFrame(animate);
    const deltaMs = clock.getDelta() * 1000;
    const elapsed = clock.getElapsedTime() * 1000;
    idleTimeMs = elapsed;

    camera.getWorldDirection(camForward);

  if (flightProgress < 1 && fromPose && toPose) {
      const duration = flightMode === "warp" ? WARP_DURATION_MS : FLY_DURATION_MS;
      const prevProgress = flightProgress;
      if (!flightScrubPaused) {
        flightProgress = Math.min(1, flightProgress + deltaMs / duration);
      }
      if (prevProgress < 1 && flightProgress >= 1) finishFlightLanding();

      const pose = cameraPoseAtFlightProgress(flightProgress);
      if (flightMode === "warp" && bloom) {
        const wfx = warpIntensity(flightProgress);
        bloom.strength = bloomBase.strength + wfx.bloomFlash * 0.95;
        renderer.toneMappingExposure = bloomBase.exposure + wfx.bloomFlash * 0.45;
      } else {
        if (bloom) bloom.strength = bloomBase.strength;
        renderer.toneMappingExposure = bloomBase.exposure;
      }
      applyCameraPose(camera, pose);
      currentPose = pose;
      syncChartsForSlide();
      syncChartHudDom();
    } else {
      if (bloom) bloom.strength += (bloomBase.strength - bloom.strength) * 0.12;
      renderer.toneMappingExposure += (bloomBase.exposure - renderer.toneMappingExposure) * 0.12;
      if (resizeTween < 1 && resizeFromPose && poses[slideIndex]) {
        resizeTween = Math.min(1, resizeTween + deltaMs / RESIZE_TWEEN_MS);
        const e = easeInOutCubic(resizeTween);
        const tweened = lerpCamera(resizeFromPose, poses[slideIndex]!, e);
        applyCameraPose(camera, tweened);
        currentPose = tweened;
      } else {
        resizeTween = 1;
        applyStopCamera(slideIndex, elapsed);
      }
    }

    const wfx = flightMode === "warp" && flying() ? warpIntensity(flightProgress) : null;
    const activeSlide = deck.slides[slideIndex]!;
    worldMod.tick?.(elapsed, stops, {
      cameraPosition: camera.position,
      cameraForward: camForward,
      activeIndex: slideIndex,
      flying: flying(),
      flightProgress,
      transition: flightMode,
      warp: wfx ? { progress: flightProgress, streak: wfx.streak } : undefined,
      chartStageActive: isChartSlide(activeSlide),
      scatterStageActive: activeSlide.type === "scatter",
    });

    const mount = stops[slideIndex]?.panelMount;
    const onChartFrame = isChartSlide(deck.slides[slideIndex]!);
    if (mount && !onChartFrame) {
      orientPanel(mount, flightProgress, flying());
      if (!flying()) {
        holo.element.style.opacity = "1";
        holo.setReveal(1, false, reducedMotion || testMode);
      } else {
        holo.setReveal(flightProgress, true, reducedMotion || testMode);
      }
    }

    tickChartHostsForFrame(testMode ? 1_000_000 : elapsed);
    if (
      !testMode &&
      activeSlide.type === "bar-race" &&
      flightProgress >= 1 &&
      elapsed - lastRaceLabelRefresh > 200
    ) {
      lastRaceLabelRefresh = elapsed;
      syncChartHudDom();
    }

    renderWebGL();
    renderPanelLayer();
    labelRenderer.setSize(window.innerWidth, window.innerHeight);
    labelRenderer.render(scene, camera);
  }

  recomputePoses();
  window.addEventListener("resize", resize);
  resize();
  flightProgress = 1;
  if (isChartSlide(deck.slides[0]!)) {
    bakeChartPoseForStop(0);
  }
  applyCameraPose(camera, poses[0]!);
  currentPose = clonePose(poses[0]!);
  ensureChartBuilt(0);
  chartHosts[0]?.setMountVisible(true);
  chartHosts[0]?.setFade(1);
  holo.setReveal(1, false, reducedMotion || testMode);
  animate();
}

function hashSeed(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h >>> 0;
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => void boot());
} else {
  void boot();
}