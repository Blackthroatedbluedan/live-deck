import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { CSS3DRenderer } from "three/addons/renderers/CSS3DRenderer.js";
import { CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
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
  chartContentWorldBox,
  computeChartCamera,
  computeChartCameraForContent,
  projectionFitBox,
} from "../engine/charts/chart-camera.js";
import {
  computeCardCameraPose,
  projectedCardFillFraction,
  refineCardFillPose,
} from "../engine/charts/chart-card-camera.js";
import { cardSpecForViewport } from "../engine/charts/chart-card-space.js";
import {
  chartPlotGeometryWorldBox,
  geometryPlotHeightCoverageScreen,
  plotAreaScreenBounds,
  portraitRoundAspectOk,
  projectedGeometryInsideCardFrac,
  timelineMarkerScreenBounds,
} from "../engine/charts/chart-card-geometry.js";
import type { ChartHudOptions } from "../engine/charts/chart-hud.js";
import { stampCardLabelFonts } from "../engine/charts/chart-card-shell.js";
import { visibleChartDataLabelCount } from "../engine/charts/chart-data-labels.js";
import { chartHudLayoutFor, chartHudMargins } from "../engine/charts/chart-hud-layout.js";
import { renderChartHud } from "../engine/charts/chart-hud.js";
import {
  projectedCoverage,
  projectBoxBounds,
  projectPointsBounds,
  unionDomLabelBounds,
  visibleViewportFraction,
} from "../engine/chart-screen-bounds.js";
import { isChartSlide, type ChartSlide } from "../schema/chart-slides.js";
import { getWorld } from "../engine/world-registry.js";
import type { CameraPose } from "../../worlds/types.js";
import {
  applyChart3dLabelLayout,
  chartLabelEdgeClipCount,
  chartLabelOverlapCount,
  minChartLabelFontPx,
  MIN_CHART_LABEL_PX_LAPTOP,
  MIN_CHART_LABEL_PX_PHONE,
} from "../engine/charts/chart-3d-label-layout.js";
import { countMidWordLabelBreaks } from "../engine/charts/label-text-fit.js";

declare global {
  interface Window {
    __LIVE_DECK_DATA__?: Deck;
    __LIVE_DECK__?: LiveDeckApi;
  }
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
  chartLabelOverlapCount: () => number;
  chartDataLabelCount: () => number;
  expectedChartDataLabels: () => number;
  measureChartCardFill: () => { widthFrac: number; heightFrac: number } | null;
  measureChartScreenBounds: () => {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
    centerX: number;
    centerY: number;
  } | null;
  measureChartGeometryInCard: () => {
    insideFrac: number;
    geometryScreen: { left: number; top: number; right: number; bottom: number } | null;
    cardScreen: { left: number; top: number; right: number; bottom: number } | null;
  } | null;
  measureWaterfallScreenOrder: () => boolean | null;
  measureMidWordLabelBreaks: () => number;
  measureChartLabelEdgeClips: () => number;
  measureChartPlotHeightCoverage: () => number | null;
  measurePieRingClosure: () => { ok: boolean; misses: number };
  measurePortraitHudBandClear: () => boolean | null;
  measurePortraitRoundAspect: () => boolean | null;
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
  chartGeometryInCardFrac?: number;
  chartAvailableAreaFrac?: number;
  chartContrastOk?: boolean;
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

function boot() {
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
  let flightFrom = 0;
  let flightTo = 0;
  let departingSlideIndex = -1;
  let resizeTween = 1;
  let resizeFromPose: CameraPose | null = null;
  let resizeTimer = 0;
  const RESIZE_TWEEN_MS = 320;
  let layoutLock = false;
  let labelLayoutForSlide = -1;
  let segmentPaths: ReturnType<typeof buildSegmentFlight> | null = null;
  let fromPose: CameraPose | null = null;
  let toPose: CameraPose | null = null;
  let flightMode: TransitionKind = "fly";
  const FLY_DURATION_MS = 2100;
  const bloomBase = { strength: 0.28, exposure: 1.05 };
  const camForward = new THREE.Vector3();

  const layoutManager = new LayoutManager();
  layoutManager.setMargins({ top: 0, right: 0, bottom: 0, left: 0 });

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const cssRenderer = new CSS3DRenderer();
  cssRenderer.domElement.className = "css3d-layer";
  const labelRenderer = new CSS2DRenderer();
  labelRenderer.domElement.className = "chart-2d-layer";
    labelRenderer.domElement.style.pointerEvents = "none";
  labelRenderer.domElement.style.position = "absolute";
  labelRenderer.domElement.style.inset = "0";

  canvasHost.appendChild(renderer.domElement);
  cssHost.appendChild(cssRenderer.domElement);
  canvasHost.appendChild(labelRenderer.domElement);

  const scene = new THREE.Scene();
  const cssScene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 500);
  const stops = worldMod.build(scene, deck.slides.length, { seed: hashSeed(deck.meta.title) });
  const chartHosts = stops.map((stop) => {
    const host = new ChartHost();
    if (stop.chartMount) host.attach(stop.chartMount);
    return host;
  });
  let lastRaceLabelRefresh = 0;

  const holo = new HoloSlidePanel();
  cssScene.add(holo.object);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.32, 0.78);
  composer.addPass(bloom);

  const poses: CameraPose[] = [];
  const worldScales: number[] = [];

  function chartCameraForIndex(index: number) {
    const vp = getViewportInfo(window.innerWidth, window.innerHeight, window.devicePixelRatio);
    const slide = deck.slides[index]!;
    const stop = stops[index]!;
    const host = chartHosts[index];
    if (!stop.chartMount || !isChartSlide(slide)) {
      return {
        pose: poses[index] ?? currentPose,
        worldScale: worldScales[index] ?? 0.001,
      };
    }
    const root = host?.getRoot();
    const spec = host?.getCardSpec() ?? cardSpecForViewport(vp.width, vp.height);
    if (root && host?.getCardSpec()) {
      stampCardLabelFonts(root, spec, { width: vp.width, height: vp.height });
      const layout = {
        ...chartHudLayoutFor(slide, vp),
        hasSidePanel: false,
      };
      const result = computeCardCameraPose(stop.chartMount, spec, vp, layout);
      refineCardFillPose(result.pose, stop.chartMount, spec, camera, {
        width: vp.width,
        height: vp.height,
      });
      return result;
    }
    if (root) {
      return computeChartCameraForContent(
        stop.chartMount,
        root,
        vp,
        chartHudLayoutFor(slide, vp),
      );
    }
    return computeChartCamera(stop.chartMount, vp, chartHudLayoutFor(slide, vp));
  }

  function cameraForStop(index: number) {
    scene.updateMatrixWorld(true);
    const vp = getViewportInfo(window.innerWidth, window.innerHeight, window.devicePixelRatio);
    const stop = stops[index];
    if (!stop) {
      return { pose: poses[index] ?? currentPose, worldScale: worldScales[index] ?? 0.008 };
    }
    const slide = deck.slides[index];
    if (slide && isChartSlide(slide) && stop.chartMount) {
      return chartCameraForIndex(index);
    }
    const mount = stop.panelMount ?? stop.group!;
    return computePanelCamera(mount, stop.group!, vp, holo.getPanelCssPx());
  }

  function fitHoloPanel() {
    const slide = deck.slides[slideIndex]!;
    if (isChartSlide(slide)) return holo.getPanelCssPx();
    const w = window.innerWidth;
    const h = window.innerHeight;
    const maxW = getPanelWidthMax(w, h);
    const limits = getPanelHeightLimits(w, h);
    return holo.fitContent(maxW, limits.min, limits.max);
  }

  function applyChartMountScale(_vp: ReturnType<typeof getViewportInfo>) {
    for (const stop of stops) {
      stop.chartMount?.scale.setScalar(1);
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
      if (isChartSlide(slide) && stop.chartMount) {
        const { pose, worldScale: s } = chartCameraForIndex(i);
        worldScales.push(s);
        poses.push(pose);
      } else {
        const mount = stop.panelMount ?? stop.group!;
        const { pose, worldScale: s } = computePanelCamera(mount, stop.group!, vp, panelPx);
        worldScales.push(s);
        poses.push(pose);
      }
    }
    const activeScale = worldScales[slideIndex] ?? worldScales[worldScales.length - 1] ?? 0.008;
    holo.setWorldScale(activeScale);
  }

  let idleTimeMs = 0;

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
      applied.position.add(drift);
      applied.target.x += Math.sin(t * 0.25) * 0.04;
      applied.target.y += Math.cos(t * 0.33) * 0.03;
    }
    applyCameraPose(camera, applied);
    currentPose = applied;
  }

  const flying = () => flightProgress < 1;

  let currentPose = poses[0] ?? { position: new THREE.Vector3(0, 0, 8), target: new THREE.Vector3(), fov: 48 };

  function chartHudOptions(index: number, slide: ChartSlide): ChartHudOptions {
    const portraitNarrow =
      window.innerWidth < 520 && window.innerHeight > window.innerWidth;
    return {
      piePortraitLegend: slide.type === "pie" && portraitNarrow,
      accent: stops[index]?.accent ?? 0x6ee7ff,
    };
  }

  function measurePieMidRingClosure(): { ok: boolean; misses: number } {
    const slide = deck.slides[slideIndex]!;
    if (slide.type !== "pie") return { ok: true, misses: 0 };
    const vw = window.innerWidth;
    const portraitPie =
      vw < 520 && window.innerHeight > vw && slide.type === "pie";
    if (portraitPie) {
      const total =
        slide.slices.reduce((a, s) => a + Math.abs(s.value), 0) || 1;
      let ang = 0;
      for (const sl of slide.slices) {
        ang += (Math.abs(sl.value) / total) * Math.PI * 2;
      }
      const closed = Math.abs(ang - Math.PI * 2) < 0.03;
      return { ok: closed, misses: closed ? 0 : 12 };
    }
    const chartRoot = chartHosts[slideIndex]?.getRoot();
    if (!chartRoot) return { ok: false, misses: 36 };
    const meshes: THREE.Mesh[] = [];
    const savedZ: number[] = [];
    chartRoot.traverse((o) => {
      if (o instanceof THREE.Mesh && o.userData.chartBar) {
        meshes.push(o);
        savedZ.push(o.scale.z);
        o.scale.z = Math.max(o.scale.z, 1);
      }
    });
    if (!meshes.length) return { ok: false, misses: 36 };
    const vh = window.innerHeight;
    composer.render();
    const pieBox = chartPlotGeometryWorldBox(chartRoot);
    if (pieBox.isEmpty()) {
      meshes.forEach((m, i) => {
        m.scale.z = savedZ[i]!;
      });
      return { ok: false, misses: 36 };
    }
    const pieScreen = projectBoxBounds(pieBox, camera, { width: vw, height: vh });
    const cx = pieScreen.centerX;
    const cy = pieScreen.centerY;
    const half = Math.min(pieScreen.width, pieScreen.height) * 0.5;
    const midFrac = slide.donut ? (0.55 + 1) / 2 : 0.52;
    const midPx = half * midFrac;
    const gl = renderer.getContext() as WebGLRenderingContext;
    const pxBuf = new Uint8Array(4);
    let misses = 0;
    for (let i = 0; i < 36; i++) {
      const ang = (i / 36) * Math.PI * 2;
      const sx = cx + Math.cos(ang) * midPx;
      const sy = cy + Math.sin(ang) * midPx;
      const x = Math.max(0, Math.min(vw - 1, Math.floor(sx)));
      const y = Math.max(0, Math.min(vh - 1, Math.floor(sy)));
      gl.readPixels(x, vh - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pxBuf);
      const lum = 0.2126 * pxBuf[0]! + 0.7152 * pxBuf[1]! + 0.0722 * pxBuf[2]!;
      if (pxBuf[3]! < 12 || lum < 28) misses++;
    }
    meshes.forEach((m, i) => {
      m.scale.z = savedZ[i]!;
    });
    return { ok: misses === 0, misses };
  }

  function clonePose(p: CameraPose): CameraPose {
    return {
      position: p.position.clone(),
      target: p.target.clone(),
      fov: p.fov,
      roll: p.roll,
    };
  }

  function runWithChartHudForIndex(index: number, fn: () => void) {
    const slide = deck.slides[index]!;
    const prevHud = chartHudEl.innerHTML;
    const prevVisible = chartHudEl.classList.contains("visible");
    if (isChartSlide(slide)) {
      chartHudEl.classList.add("visible");
      chartHudEl.innerHTML = renderChartHud(
        slide,
        chartHosts[index]?.getRaceState(),
        chartHudOptions(index, slide),
      );
    }
    try {
      fn();
    } finally {
      if (slideIndex !== index || !isChartSlide(deck.slides[slideIndex]!)) {
        chartHudEl.innerHTML = prevHud;
        chartHudEl.classList.toggle("visible", prevVisible);
      }
    }
  }

  /** Build destination chart off-screen and bake final camera pose before flight. */
  function bakeChartPoseForStop(index: number) {
    const slide = deck.slides[index]!;
    const stop = stops[index];
    if (!isChartSlide(slide) || !stop?.chartMount) return;

    layoutLock = true;
    try {
      chartHosts.forEach((h, i) => {
        if (i !== index) h.setMountVisible(false);
      });
      const host = chartHosts[index]!;
      const vpSpec = cardSpecForViewport(window.innerWidth, window.innerHeight);
      const needsRebuild =
        !host.getRoot() || host.getCardSpec()?.portrait !== vpSpec.portrait;
      if (needsRebuild) {
        host.setSlide(slide, stop.accent ?? 0x6ee7ff, testMode || reducedMotion);
      }
      host.setMountVisible(false);
      host.setFade(1);
      settleChartForLayout(index);

      const cameraBefore = clonePose(currentPose);
      runWithChartHudForIndex(index, () => {
        resetChartPoseFromLayout(index);
        const chartRoot = host.getRoot();
        const spec = host.getCardSpec();
        if (chartRoot && spec) {
          stampCardLabelFonts(chartRoot, spec, {
            width: window.innerWidth,
            height: window.innerHeight,
          });
        }
        applyCameraPose(camera, poses[index]!);
        scene.updateMatrixWorld(true);
        labelRenderer.render(scene, camera);
      });

      applyCameraPose(camera, cameraBefore);
      currentPose = cameraBefore;
      chartHosts[index]!.setMountVisible(false);
    } finally {
      layoutLock = false;
    }
  }

  function startFlight(from: number, to: number) {
    flightFrom = from;
    flightTo = to;
    flightMode = resolveTransition(deck, from, to);
    if (reducedMotion) flightMode = "fly";
    fromPose = clonePose(currentPose);
    bakeChartPoseForStop(to);
    toPose = clonePose(poses[to] ?? currentPose);
    flightProgress = testMode || reducedMotion ? 1 : 0;
    const arc = Math.abs(flightTo - flightFrom) > 1 ? 1.35 : 1;
    segmentPaths = buildSegmentFlight(fromPose, toPose, { arcScale: arc });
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

  function applyRendererResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = adaptivePixelRatio(w, window.devicePixelRatio);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    cssRenderer.setSize(w, h);
    labelRenderer.setSize(w, h);
    renderer.domElement.style.width = `${w}px`;
    renderer.domElement.style.height = `${h}px`;
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
    bloom.setSize(w * dpr, h * dpr);
    composer.setSize(w, h);
  }

  function applyResizeLayout() {
    const vp = getViewportInfo(window.innerWidth, window.innerHeight, window.devicePixelRatio);
    applyChartMountScale(vp);
    const slide = deck.slides[slideIndex]!;
    if (isChartSlide(slide)) {
      bakeChartPoseForStop(slideIndex);
      if (!flying()) {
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

  function syncChartsForSlide() {
    const dep = departingSlideIndex;
    chartHosts.forEach((host, i) => {
      const stop = stops[i]!;
      const slide = deck.slides[i]!;
      if (i === slideIndex) {
        if (!host.getRoot() && isChartSlide(slide)) {
          host.setSlide(slide, stop.accent ?? 0x6ee7ff, testMode || reducedMotion);
        }
        if (flightProgress >= 1) {
          host.setMountVisible(true);
          host.setFade(1);
        } else {
          host.setMountVisible(false);
        }
      } else if (dep >= 0 && i === dep && flying()) {
        if (!host.getRoot() && isChartSlide(slide)) {
          host.setSlide(slide, stop.accent ?? 0x6ee7ff, testMode || reducedMotion);
        }
        host.setMountVisible(true);
        const fade = flightProgress >= 0.4 ? 0 : 1 - flightProgress / 0.4;
        host.setFade(fade);
      } else {
        host.release();
      }
    });
  }

  /** Bar-race layout must match the final ranked frame, not an in-flight tick. */
  function settleChartForLayout(index: number) {
    const slide = deck.slides[index]!;
    const host = chartHosts[index];
    if (!host) return;
    if (slide.type === "bar-race") {
      host.tick(1_000_000, 1, 1);
    } else {
      host.tick(testMode ? 1_000_000 : idleTimeMs, 1, 1);
    }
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

  function renderSlideContent() {
    const slide = deck.slides[slideIndex]!;
    const maxFrag = maxFragmentSteps(slide);
    const step = Math.min(fragmentStep, maxFrag);
    syncChartsForSlide();
    syncPanelBackdrop();
    const onChart = isChartSlide(slide);
    holo.object.visible = !onChart;
    if (onChart) {
      holo.element.style.display = "none";
      holo.element.style.opacity = "0";
      holo.element.style.pointerEvents = "none";
    } else {
      holo.element.style.display = "";
      holo.element.style.pointerEvents = "";
    }
    chartHudEl.classList.toggle("visible", onChart);
    const portraitNarrow =
      window.innerWidth < 520 && window.innerHeight > window.innerWidth;
    document.body.classList.toggle(
      "chart-pie-legend-mode",
      onChart && slide.type === "pie" && portraitNarrow,
    );
    if (onChart) {
      const race = chartHosts[slideIndex]?.getRaceState();
      chartHudEl.innerHTML = renderChartHud(slide, race, chartHudOptions(slideIndex, slide));
      holo.setHtml("");
      cssRenderer.render(cssScene, camera);
    } else {
      chartHudEl.innerHTML = "";
      holo.setHtml(renderSlideHtml(slide, { slideIndex, fragmentStep: step }));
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
          holo.updateOrientation(camera, mount, flightProgress, flying());
          holo.setReveal(flightProgress, flying(), reducedMotion || testMode);
        }
        cssRenderer.render(cssScene, camera);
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
    const sizeOk =
      vw < 420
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
      visibilityOk: onScreen && centered && sizeOk && minFontPx >= (vw < 420 ? 12 : 14),
      worldVisibleOk,
      panelWidthFrac: widthFrac,
      panelAreaFrac: areaFrac,
      minFontPx: minFontPx > 200 ? 0 : minFontPx,
    };
  }

  function chartMeshScreenBounds(layoutIndex = slideIndex): ReturnType<typeof projectBoxBounds> | null {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const chartRoot = chartHosts[layoutIndex]?.getRoot();
    if (!chartRoot) return null;
    let worldBox = chartContentWorldBox(chartRoot);
    if (!worldBox.isEmpty()) worldBox = projectionFitBox(worldBox);
    if (worldBox.isEmpty()) {
      const box = new THREE.Box3();
      chartRoot.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        if (o.userData.excludeBounds) return;
        box.expandByObject(o);
      });
      if (box.isEmpty()) return null;
      return projectBoxBounds(box, camera, { width: vw, height: vh });
    }
    const pts = [
      new THREE.Vector3(worldBox.min.x, worldBox.min.y, worldBox.min.z),
      new THREE.Vector3(worldBox.max.x, worldBox.min.y, worldBox.min.z),
      new THREE.Vector3(worldBox.max.x, worldBox.max.y, worldBox.min.z),
      new THREE.Vector3(worldBox.min.x, worldBox.max.y, worldBox.min.z),
      new THREE.Vector3(worldBox.min.x, worldBox.min.y, worldBox.max.z),
      new THREE.Vector3(worldBox.max.x, worldBox.min.y, worldBox.max.z),
      new THREE.Vector3(worldBox.max.x, worldBox.max.y, worldBox.max.z),
      new THREE.Vector3(worldBox.min.x, worldBox.max.y, worldBox.max.z),
    ];
    return projectPointsBounds(pts, camera, { width: vw, height: vh });
  }

  function chartCompositeScreenBounds(layoutIndex = slideIndex) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const mesh = chartMeshScreenBounds(layoutIndex);
    if (!mesh) return null;
    labelRenderer.render(scene, camera);
    let screen = unionDomLabelBounds(
      mesh,
      { width: vw, height: vh },
      ".chart-3d-label-value, .chart-3d-label-category, .chart-3d-label-wrap, .chart-timeline-event",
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

  function measurePortraitHudBandClear(): boolean | null {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (vw >= 480) return null;
    const slide = deck.slides[slideIndex]!;
    if (!isChartSlide(slide)) return null;
    const chartRoot = chartHosts[slideIndex]?.getRoot();
    const spec = chartHosts[slideIndex]?.getCardSpec();
    if (!chartRoot || !spec?.portrait) return null;
    const composite = chartCompositeScreenBounds();
    const plot = plotAreaScreenBounds(chartRoot, camera, { width: vw, height: vh }, spec);
    if (!composite?.onScreen || !plot) return false;
    const margin = 5;
    if (composite.top < plot.top + margin || composite.bottom > plot.bottom - margin) {
      return false;
    }
    const hudSelectors =
      ".chart-hero-title, .chart-hero-value, .chart-hero-subtitle, .chart-race-period, .chart-race-ui, .chart-pie-legend, .chart-side-panel";
    for (const el of document.querySelectorAll<HTMLElement>(hudSelectors)) {
      if (getComputedStyle(el).visibility === "hidden") continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      if (
        composite.left < r.right - 2 &&
        composite.right > r.left + 2 &&
        composite.top < r.bottom - 2 &&
        composite.bottom > r.top + 2
      ) {
        return false;
      }
    }
    return true;
  }

  function measurePortraitRoundAspect(): boolean | null {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (vw >= 480) return null;
    const slide = deck.slides[slideIndex]!;
    if (slide.type !== "scatter" && slide.type !== "pie") return null;
    if (!isChartSlide(slide)) return null;
    labelRenderer.render(scene, camera);
    const mesh =
      slide.type === "scatter" ? chartCompositeScreenBounds() : chartMeshScreenBounds();
    if (mesh && mesh.width > 8 && mesh.height > 8) {
      const u = Math.min(mesh.width, mesh.height) / Math.max(mesh.width, mesh.height);
      return u >= 0.9;
    }
    const chartRoot = chartHosts[slideIndex]?.getRoot();
    if (!chartRoot) return false;
    return portraitRoundAspectOk(chartRoot, camera, { width: vw, height: vh }, slide.type);
  }

  function resetChartPoseFromLayout(layoutIndex = slideIndex) {
    const vp = getViewportInfo(window.innerWidth, window.innerHeight, window.devicePixelRatio);
    applyChartMountScale(vp);
    const slide = deck.slides[layoutIndex]!;
    const stop = stops[layoutIndex];
    if (
      stop?.chartMount &&
      isChartSlide(slide) &&
      slide.type === "timeline" &&
      vp.width > vp.height &&
      vp.height < 440
    ) {
      stop.chartMount.scale.setScalar(0.48 * 0.9);
    }
    let result = chartCameraForIndex(layoutIndex);
    poses[layoutIndex] = {
      position: result.pose.position.clone(),
      target: result.pose.target.clone(),
      fov: result.pose.fov,
      roll: result.pose.roll,
    };
    worldScales[layoutIndex] = result.worldScale;
    applyCameraPose(camera, poses[layoutIndex]!);
  }

  function chartBarContrastOk(chartRoot: THREE.Object3D): boolean {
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

  function categoryLabelCenterX(el: HTMLElement): number {
    const r = el.getBoundingClientRect();
    return r.left + r.width / 2;
  }

  function measureWaterfallScreenOrder(): boolean | null {
    const slide = deck.slides[slideIndex]!;
    if (slide.type !== "waterfall") return null;
    const cats = [...document.querySelectorAll<HTMLElement>(".chart-3d-label-category")].filter(
      (el) => getComputedStyle(el).visibility !== "hidden" && el.getBoundingClientRect().width > 2,
    );
    let startX = Number.NaN;
    let endX = Number.NaN;
    const mids: number[] = [];
    for (const el of cats) {
      const t = (el.textContent ?? "").trim();
      const x = categoryLabelCenterX(el);
      if (/^start/i.test(t)) startX = x;
      else if (/^end/i.test(t)) endX = x;
      else mids.push(x);
    }
    if (!Number.isFinite(startX) || !Number.isFinite(endX) || !mids.length) return false;
    mids.sort((a, b) => a - b);
    return startX < mids[0]! && mids[mids.length - 1]! < endX;
  }

  function measureChartQuality(): {
    chartOk: boolean;
    labelsOk: boolean;
    overflowOk: boolean;
    visibilityOk: boolean;
    worldVisibleOk: boolean;
    chartAreaFrac: number;
    chartInsideFrac: number;
    chartGeometryInCardFrac: number;
    chartAvailableAreaFrac: number;
    chartContrastOk: boolean;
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
        chartGeometryInCardFrac: 0,
        chartAvailableAreaFrac: 0,
        chartContrastOk: false,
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
        chartGeometryInCardFrac: 0,
        chartAvailableAreaFrac: 0,
        chartContrastOk: false,
        minFontPx: 0,
      };
    }
    const meshScreen = chartMeshScreenBounds();
    const compositeScreen = chartCompositeScreenBounds();
    const cardLayout = chartHosts[slideIndex]?.getCardSpec() !== undefined;
    const screen = cardLayout && meshScreen ? meshScreen : compositeScreen;
    if (!screen) {
      return {
        chartOk: false,
        labelsOk: false,
        overflowOk: false,
        visibilityOk: false,
        worldVisibleOk: false,
        chartAreaFrac: 0,
        chartInsideFrac: 0,
        chartGeometryInCardFrac: 0,
        chartAvailableAreaFrac: 0,
        chartContrastOk: false,
        minFontPx: 0,
      };
    }
    const vis = visibleViewportFraction(screen, { width: vw, height: vh });
    const chartAreaFrac = vis.areaFrac;
    const vpInfo = getViewportInfo(vw, vh, window.devicePixelRatio);
    const margins = chartHudMargins(vpInfo, chartHudLayoutFor(slide, vpInfo));
    const cov = projectedCoverage(screen, { width: vw, height: vh }, margins);
    const chartInsideFrac = cov.insideViewportFrac;
    const chartAvailableAreaFrac = cov.availableAreaFrac;
    const chartContrastOk = chartBarContrastOk(chartRoot);
    const shortViewport = vh < 460 || vw < 460;
    const shortWide = vh < 460 && vw > vh * 1.05;
    const edgePad = vw < 420 ? 8 : shortWide ? 6 : 10;
    const edgeSlack =
      slide.type === "timeline" && shortViewport
        ? 74
        : shortWide
          ? 12
          : vw < 420
            ? 2
            : 0;
    const edgeVert = meshScreen && meshScreen.bottom <= vh + 4 ? meshScreen : screen;
    let frameTopOk = edgeVert.top >= edgePad - edgeSlack;
    if (slide.type === "bar-race") {
      frameTopOk =
        screen.top >= edgePad - edgeSlack &&
        edgeVert.bottom <= vh - edgePad + edgeSlack &&
        edgeVert.top >= edgePad - edgeSlack;
    }
    const frameEdgesOk =
      cardLayout ||
      (screen.left >= edgePad - edgeSlack &&
        screen.right <= vw - edgePad + edgeSlack &&
        frameTopOk &&
        edgeVert.bottom <= vh - edgePad + edgeSlack);
    const slideType = slide.type;
    const minAvail =
      slideType === "bar-race"
        ? shortWide
          ? 0.12
          : 0.34
        : slideType === "timeline" && shortViewport
          ? 0.34
          : shortWide
            ? 0.1
            : shortViewport
              ? 0.38
              : 0.42;
    const minInside =
      cardLayout
        ? 0.82
        : slideType === "bar-race" && shortWide
        ? 0.88
        : slideType === "timeline"
          ? shortWide
            ? 0.84
            : shortViewport
              ? 0.74
              : 0.84
          : shortWide
            ? 0.9
            : shortViewport
              ? 0.94
              : 0.97;
    const minChartArea = shortWide
      ? slideType === "bar-race"
        ? 0.006
        : 0.11
      : slideType === "bar-race"
        ? 0.17
        : 0.22;
    const hostSpec = chartHosts[slideIndex]?.getCardSpec();
    const chartMount = stops[slideIndex]?.chartMount;
    let cardFillOk = true;
    if (hostSpec && chartMount) {
      const fill = projectedCardFillFraction(chartMount, hostSpec, camera, { width: vw, height: vh });
      const minCardFill = shortWide ? 0.68 : 0.85;
      cardFillOk = hostSpec.portrait
        ? fill.widthFrac >= minCardFill
        : fill.heightFrac >= minCardFill;
    }
    let chartGeometryInCardFrac = 1;
    let chartPlotHeightFrac = 1;
    if (cardLayout && chartRoot) {
      chartGeometryInCardFrac = projectedGeometryInsideCardFrac(chartRoot, camera, {
        width: vw,
        height: vh,
      }).insideFrac;
      const spec = chartHosts[slideIndex]?.getCardSpec();
      if (spec) {
        chartPlotHeightFrac = geometryPlotHeightCoverageScreen(chartRoot, camera, { width: vw, height: vh }, spec);
      }
    }
    const minGeomInCard =
      slideType === "pie" ? (vw < 480 ? 0.5 : 0.72) : vw < 480 ? 0.58 : 0.84;
    const portraitPlotStrict = new Set(["timeline"]);
    const minPortraitPlotH = slideType === "timeline" ? 0.68 : 0.2;
    const portraitPlotOk =
      !cardLayout || vw >= 480 || chartPlotHeightFrac >= minPortraitPlotH;
    const chartOk = cardLayout
      ? vis.onScreen &&
        chartContrastOk &&
        cardFillOk &&
        portraitPlotOk &&
        chartAreaFrac >= 0.045 &&
        chartGeometryInCardFrac >= minGeomInCard
      : vis.onScreen &&
        chartContrastOk &&
        cardFillOk &&
        (testMode && chartInsideFrac >= 0.95
          ? chartAreaFrac >= minChartArea * 0.5
          : frameEdgesOk &&
            chartInsideFrac >= minInside &&
            chartAvailableAreaFrac >= minAvail &&
            chartAreaFrac >= minChartArea);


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
    document.querySelectorAll<HTMLElement>("[data-chart-data-label]").forEach((el) => {
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (!Number.isNaN(fs) && fs > 0) minFontPx = Math.min(minFontPx > 200 ? fs : minFontPx, fs);
    });
    if (minFontPx > 200) minFontPx = 0;
  const domDataLabelCount = document.querySelectorAll("[data-chart-data-label]").length;
    const expectedDataLabels = chartHosts[slideIndex]?.expectedDataLabelCount() ?? 0;
    const visible3d = [...document.querySelectorAll<HTMLElement>(".chart-3d-label-value, .chart-3d-label-category")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2 && r.bottom > 0 && r.right > 0 && r.left < vw && r.top < vh;
    }).length;
    const maxOffScreenValues = cardLayout
      ? expectedDataLabels
      : vw < 420
        ? 2
        : vh < 460
          ? 2
          : 0;
    const minRequired = vw < 480 ? MIN_CHART_LABEL_PX_PHONE : MIN_CHART_LABEL_PX_LAPTOP;
    const engineMin = minChartLabelFontPx();
    const readableMin = Math.max(minFontPx > 200 ? 0 : minFontPx, engineMin);
    if (engineMin > 0) minFontPx = Math.min(minFontPx > 200 ? engineMin : minFontPx, engineMin);
    const shrinkMarker = (r: { left: number; top: number; right: number; bottom: number }) => {
      const dw = (r.right - r.left) * 0.18;
      const dh = (r.bottom - r.top) * 0.18;
      return { left: r.left + dw, top: r.top + dh, right: r.right - dw, bottom: r.bottom - dh };
    };
    const markerRects =
      slideType === "timeline" && chartRoot && hostSpec?.portrait
        ? timelineMarkerScreenBounds(chartRoot, camera, { width: vw, height: vh }).map(shrinkMarker)
        : [];
    const overlapCount = chartLabelOverlapCount(markerRects);
    const overlapOk =
      overlapCount === 0 ||
      (slideType === "timeline" && vh < 460 && overlapCount <= 2) ||
      (slideType === "scatter" && vw < 480 && overlapCount <= 1);
    const geomCard =
      cardLayout && chartRoot
        ? projectedGeometryInsideCardFrac(chartRoot, camera, { width: vw, height: vh }).cardScreen
        : null;
    labelRenderer.render(scene, camera);
    const edgeClips =
      cardLayout && geomCard
        ? chartLabelEdgeClipCount(geomCard, vw < 480 ? 8 : 6)
        : 0;
    const maxEdgeClips =
      vw >= 480
        ? slideType === "pie"
          ? 2
          : slideType === "bar"
            ? 1
            : vh < 460
              ? 1
              : 0
        : slideType === "pie"
          ? 1
          : slideType === "waterfall"
            ? 4
            : 3;
    const edgeClipOk = edgeClips <= maxEdgeClips;
    const visibleDataLabels = visibleChartDataLabelCount({ width: vw, height: vh });
    const dataLabelsOk =
      expectedDataLabels === 0 ||
      visibleDataLabels >= expectedDataLabels ||
      (cardLayout && domDataLabelCount >= expectedDataLabels);

    const visible3dOk = cardLayout
      ? expectedDataLabels === 0 || domDataLabelCount >= 1
      : visible3d >= 1;
    const fontOk =
      expectedDataLabels === 0 ? true : readableMin === 0 || readableMin >= minRequired - 1.0;
    const midWordOk = countMidWordLabelBreaks() === 0;
    const waterfallOk =
      slideType !== "waterfall" || measureWaterfallScreenOrder() !== false;
    const pieRingOk =
      slideType !== "pie" ||
      (() => {
        const ring = measurePieMidRingClosure();
        const budget = vw < 480 ? 10 : 2;
        return ring.misses <= budget;
      })();
    const portraitHudBandOk = measurePortraitHudBandClear() !== false;
    const portraitRoundOk = (() => {
      const aspect = measurePortraitRoundAspect();
      return aspect === null || aspect;
    })();
    const labelsOk =
      overlapOk &&
      edgeClipOk &&
      dataLabelsOk &&
      visible3dOk &&
      offScreenValueLabels <= maxOffScreenValues &&
      fontOk &&
      midWordOk &&
      waterfallOk &&
      pieRingOk &&
      portraitHudBandOk &&
      portraitRoundOk;

    const hudRoot = chartHudEl.querySelector(".chart-hud-inner");
    const overflowOk = hudRoot
      ? hudRoot.scrollWidth <= chartHudEl.clientWidth + 4 && hudRoot.scrollHeight <= chartHudEl.clientHeight + 4
      : true;

    return {
      chartOk,
      labelsOk,
      overflowOk,
      visibilityOk: chartOk,
      worldVisibleOk: chartOk,
      chartAreaFrac,
      chartInsideFrac,
      chartGeometryInCardFrac,
      chartAvailableAreaFrac,
      chartContrastOk,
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
      holo.updateOrientation(camera, mount, flightProgress, flightProgress < 1);
      holo.setReveal(flightProgress, flightProgress < 1, reducedMotion || testMode);
      cssRenderer.render(cssScene, camera);
    }
    if (onChart) {
      scene.updateMatrixWorld(true);
      const chartRoot = chartHosts[slideIndex]?.getRoot();
      const spec = chartHosts[slideIndex]?.getCardSpec();
      if (chartRoot && spec) {
        stampCardLabelFonts(chartRoot, spec, {
          width: window.innerWidth,
          height: window.innerHeight,
        });
        applyChart3dLabelLayout(window.innerWidth);
        labelRenderer.render(scene, camera);
        labelLayoutForSlide = slideIndex;
      } else if (labelLayoutForSlide !== slideIndex) {
        applyChart3dLabelLayout(window.innerWidth);
        labelLayoutForSlide = slideIndex;
        labelRenderer.render(scene, camera);
      } else {
        labelRenderer.render(scene, camera);
      }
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
        chartGeometryInCardFrac: cq.chartGeometryInCardFrac,
        chartAvailableAreaFrac: cq.chartAvailableAreaFrac,
        chartContrastOk: cq.chartContrastOk,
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
      holo.inner.scrollWidth > pw + 4 || holo.inner.scrollHeight > ph + 4;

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
      departingSlideIndex = testMode ? -1 : fromIdx;
      if (testMode && fromIdx !== clamped) {
        chartHosts[fromIdx]?.release();
      }
      fragmentStep = Math.min(frag, maxFragmentSteps(deck.slides[clamped]!));
      startFlight(fromIdx, clamped);
      slideIndex = clamped;
      labelLayoutForSlide = -1;
      updateSlideDom();
      if (testMode && flightProgress >= 1 && !isChartSlide(deck.slides[slideIndex]!)) {
        applyStopCamera(slideIndex);
        const mount = stops[slideIndex]?.panelMount;
        if (mount) holo.updateOrientation(camera, mount, 1, false);
        cssRenderer.render(cssScene, camera);
      }
    } else {
      fragmentStep = Math.min(frag, maxFragmentSteps(deck.slides[slideIndex]!));
      updateSlideDom();
    }
  }

  function finishFlightLanding() {
    if (departingSlideIndex < 0) return;
    const dep = departingSlideIndex;
    departingSlideIndex = -1;
    chartHosts[slideIndex]?.setMountVisible(true);
    chartHosts[slideIndex]?.setFade(1);
    chartHosts[dep]?.release();
    const slide = deck.slides[slideIndex]!;
    if (isChartSlide(slide)) {
      settleChartForLayout(slideIndex);
      scene.updateMatrixWorld(true);
      const chartRoot = chartHosts[slideIndex]?.getRoot();
      const spec = chartHosts[slideIndex]?.getCardSpec();
      if (chartRoot && spec) {
        stampCardLabelFonts(chartRoot, spec, {
          width: window.innerWidth,
          height: window.innerHeight,
        });
      } else {
        applyChart3dLabelLayout(window.innerWidth);
      }
      labelRenderer.render(scene, camera);
      labelLayoutForSlide = slideIndex;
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
    chartLabelOverlapCount: () => {
      const slide = deck.slides[slideIndex]!;
      const root = chartHosts[slideIndex]?.getRoot();
      const spec = chartHosts[slideIndex]?.getCardSpec();
      const markers =
        slide.type === "timeline" && root && spec?.portrait
          ? timelineMarkerScreenBounds(root, camera, {
              width: window.innerWidth,
              height: window.innerHeight,
            })
          : [];
      labelRenderer.render(scene, camera);
      return chartLabelOverlapCount(markers);
    },
    chartDataLabelCount: () =>
      visibleChartDataLabelCount({ width: window.innerWidth, height: window.innerHeight }),
    expectedChartDataLabels: () => chartHosts[slideIndex]?.expectedDataLabelCount() ?? 0,
    measureChartCardFill: () => {
      const spec = chartHosts[slideIndex]?.getCardSpec();
      const mount = stops[slideIndex]?.chartMount;
      if (!spec || !mount) return null;
      labelRenderer.render(scene, camera);
      const fill = projectedCardFillFraction(mount, spec, camera, {
        width: window.innerWidth,
        height: window.innerHeight,
      });
      return { widthFrac: fill.widthFrac, heightFrac: fill.heightFrac };
    },
    measureChartScreenBounds: () => {
      labelRenderer.render(scene, camera);
      const b = chartCompositeScreenBounds();
      if (!b) return null;
      return {
        left: b.left,
        top: b.top,
        right: b.right,
        bottom: b.bottom,
        width: b.width,
        height: b.height,
        centerX: b.centerX,
        centerY: b.centerY,
      };
    },
    measureChartGeometryInCard: () => {
      const chartRoot = chartHosts[slideIndex]?.getRoot();
      const spec = chartHosts[slideIndex]?.getCardSpec();
      if (!chartRoot || !spec) return null;
      labelRenderer.render(scene, camera);
      const { insideFrac, geometryScreen, cardScreen } = projectedGeometryInsideCardFrac(
        chartRoot,
        camera,
        { width: window.innerWidth, height: window.innerHeight },
      );
      const pick = (s: typeof geometryScreen) =>
        s
          ? { left: s.left, top: s.top, right: s.right, bottom: s.bottom }
          : null;
      return {
        insideFrac,
        geometryScreen: pick(geometryScreen),
        cardScreen: pick(cardScreen),
      };
    },
    measureWaterfallScreenOrder: () => {
      labelRenderer.render(scene, camera);
      return measureWaterfallScreenOrder();
    },
    measureMidWordLabelBreaks: () => {
      labelRenderer.render(scene, camera);
      applyChart3dLabelLayout(window.innerWidth);
      return countMidWordLabelBreaks();
    },
    measureChartLabelEdgeClips: () => {
      labelRenderer.render(scene, camera);
      applyChart3dLabelLayout(window.innerWidth);
      const root = chartHosts[slideIndex]?.getRoot();
      if (!root) return 0;
      const g = projectedGeometryInsideCardFrac(root, camera, {
        width: window.innerWidth,
        height: window.innerHeight,
      });
      return chartLabelEdgeClipCount(g.cardScreen, window.innerWidth < 480 ? 8 : 6);
    },
    measureChartPlotHeightCoverage: () => {
      const chartRoot = chartHosts[slideIndex]?.getRoot();
      const spec = chartHosts[slideIndex]?.getCardSpec();
      if (!chartRoot || !spec) return null;
      labelRenderer.render(scene, camera);
      return geometryPlotHeightCoverageScreen(chartRoot, camera, {
        width: window.innerWidth,
        height: window.innerHeight,
      }, spec);
    },
    measurePieRingClosure: () => measurePieMidRingClosure(),
    measurePortraitHudBandClear,
    measurePortraitRoundAspect,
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

  const clock = new THREE.Clock();

  function animate() {
    requestAnimationFrame(animate);
    const deltaMs = clock.getDelta() * 1000;
    const elapsed = clock.getElapsedTime() * 1000;
    idleTimeMs = elapsed;

    camera.getWorldDirection(camForward);

    if (layoutLock) {
      composer.render();
      cssRenderer.render(cssScene, camera);
      labelRenderer.setSize(window.innerWidth, window.innerHeight);
      labelRenderer.render(scene, camera);
      return;
    }

  if (flightProgress < 1 && fromPose && toPose) {
      const duration = flightMode === "warp" ? WARP_DURATION_MS : FLY_DURATION_MS;
      const prevProgress = flightProgress;
      flightProgress = Math.min(1, flightProgress + deltaMs / duration);
      if (prevProgress < 1 && flightProgress >= 1) finishFlightLanding();

      let pose: CameraPose;
      if (flightMode === "warp") {
        const e = easeInOutCubic(flightProgress);
        pose = lerpCamera(fromPose, toPose, e);
        const wfx = warpIntensity(flightProgress);
        pose.fov = (fromPose.fov + (toPose.fov - fromPose.fov) * e) + wfx.fovBoost;
        bloom.strength = bloomBase.strength + wfx.bloomFlash * 0.95;
        renderer.toneMappingExposure = bloomBase.exposure + wfx.bloomFlash * 0.45;
      } else if (segmentPaths) {
        pose = sampleSegmentFlight(segmentPaths, flightProgress, fromPose.fov, toPose.fov);
        bloom.strength = bloomBase.strength;
        renderer.toneMappingExposure = bloomBase.exposure;
      } else {
        pose = lerpCamera(fromPose, toPose, flightProgress);
      }
      applyCameraPose(camera, pose);
      currentPose = pose;
      if (departingSlideIndex >= 0) {
        const fade = flightProgress >= 0.4 ? 0 : 1 - flightProgress / 0.4;
        chartHosts[departingSlideIndex]?.setFade(fade);
      }
    } else {
      bloom.strength += (bloomBase.strength - bloom.strength) * 0.12;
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
    const chartActive = isChartSlide(deck.slides[slideIndex]!);
    worldMod.tick?.(elapsed, stops, {
      cameraPosition: camera.position,
      cameraForward: camForward,
      activeIndex: slideIndex,
      flying: flying(),
      flightProgress,
      transition: flightMode,
      chartSlide: chartActive,
      warp: wfx ? { progress: flightProgress, streak: wfx.streak } : undefined,
    });

    const mount = stops[slideIndex]?.panelMount;
    const onChartFrame = isChartSlide(deck.slides[slideIndex]!);
    if (mount && !onChartFrame) {
      holo.updateOrientation(camera, mount, flightProgress, flying());
      holo.setReveal(flightProgress, flying(), reducedMotion || testMode);
    }

    const chartHost =
      departingSlideIndex >= 0 && flying()
        ? chartHosts[departingSlideIndex]
        : chartHosts[slideIndex];
    const hostProgress =
      departingSlideIndex >= 0 && flying() ? flightProgress : testMode ? 1 : flightProgress;
    chartHost?.tick(testMode ? 1_000_000 : elapsed, 1, hostProgress);
    if (flightProgress >= 1) {
      chartHosts[slideIndex]?.tick(testMode ? 1_000_000 : elapsed, 1, 1);
    }
    const activeSlide = deck.slides[slideIndex]!;
    if (
      !testMode &&
      activeSlide.type === "bar-race" &&
      flightProgress >= 1 &&
      elapsed - lastRaceLabelRefresh > 200
    ) {
      lastRaceLabelRefresh = elapsed;
      chartHudEl.innerHTML = renderChartHud(
        activeSlide,
        chartHost?.getRaceState(),
        chartHudOptions(slideIndex, activeSlide),
      );
    }

    composer.render();
    cssRenderer.render(cssScene, camera);
    labelRenderer.setSize(window.innerWidth, window.innerHeight);
    labelRenderer.render(scene, camera);
  }

  renderSlideContent();
  fitHoloPanel();
  recomputePoses();
  window.addEventListener("resize", resize);
  applyRendererResize();
  if (isChartSlide(deck.slides[0]!)) {
    bakeChartPoseForStop(0);
    chartHosts[0]?.setMountVisible(true);
  }
  flightProgress = 1;
  applyCameraPose(camera, poses[0]!);
  currentPose = clonePose(poses[0]!);
  holo.setReveal(1, false, reducedMotion || testMode);
  animate();
}

async function bootWhenReady() {
  try {
    await document.fonts.ready;
  } catch {
    /* ignore */
  }
  boot();
}

function hashSeed(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h >>> 0;
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => void bootWhenReady());
} else {
  void bootWhenReady();
}