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
import { computeChartCamera } from "../engine/charts/chart-camera.js";
import { renderChartHud } from "../engine/charts/chart-hud.js";
import { projectBoxBounds, visibleViewportFraction } from "../engine/chart-screen-bounds.js";
import { isChartSlide, type ChartSlide } from "../schema/chart-slides.js";
import { getWorld } from "../engine/world-registry.js";
import type { CameraPose } from "../../worlds/types.js";

declare global {
  interface Window {
    __LIVE_DECK_DATA__?: Deck;
    __LIVE_DECK__?: LiveDeckApi;
  }
}

export interface LiveDeckApi {
  totalSlides: number;
  currentIndex: number;
  goTo: (index: number, fragmentStep?: number) => void;
  next: () => void;
  prev: () => void;
  measureSlide: () => MeasureReport;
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

/** Smaller span → closer camera → chart fills more of the viewport. */
function chartSpanFor(slide: ChartSlide, vp: { width: number; height: number }): number {
  const aspect = vp.width / Math.max(vp.height, 1);
  let span: number;
  switch (slide.type) {
    case "bar-race":
      span = 2.85;
      break;
    case "gauge":
      span = aspect > 1.15 ? 2.5 : 3.05;
      break;
    case "pie":
      span = 3.05;
      break;
    case "table":
    case "timeline":
      span = 3.05;
      break;
    case "process":
      span = 3.1;
      break;
    case "scatter":
    case "line-area":
    case "waterfall":
      span = 4.0;
      break;
    default:
      span = 4.2;
  }
  if (aspect < 0.72) span *= 0.7;
  else if (aspect > 1.85) span *= 0.86;
  return span;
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

  function cameraForStop(index: number) {
    scene.updateMatrixWorld(true);
    const vp = getViewportInfo(window.innerWidth, window.innerHeight, window.devicePixelRatio);
    const stop = stops[index];
    if (!stop) {
      return { pose: poses[index] ?? currentPose, worldScale: worldScales[index] ?? 0.008 };
    }
    const slide = deck.slides[index];
    if (slide && isChartSlide(slide) && stop.chartMount) {
      return computeChartCamera(stop.chartMount, vp, chartSpanFor(slide, vp));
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

  function recomputePoses() {
    scene.updateMatrixWorld(true);
    const vp = getViewportInfo(window.innerWidth, window.innerHeight, window.devicePixelRatio);
    fitHoloPanel();
    const panelPx = holo.getPanelCssPx();
    poses.length = 0;
    worldScales.length = 0;
    for (let i = 0; i < stops.length; i++) {
      const stop = stops[i]!;
      const slide = deck.slides[i]!;
      if (isChartSlide(slide) && stop.chartMount) {
        const { pose, worldScale: s } = computeChartCamera(stop.chartMount, vp, chartSpanFor(slide, vp));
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

  function startFlight(from: number, to: number) {
    flightFrom = from;
    flightTo = to;
    flightMode = resolveTransition(deck, from, to);
    if (reducedMotion) flightMode = "fly";
    flightProgress = testMode || reducedMotion ? 1 : 0;
    fromPose = poses[flightFrom] ?? currentPose;
    toPose = poses[flightTo] ?? currentPose;
    const arc = Math.abs(flightTo - flightFrom) > 1 ? 1.35 : 1;
    segmentPaths = buildSegmentFlight(fromPose, toPose, { arcScale: arc });
  }

  function resize() {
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

    recomputePoses();
    if (flightProgress >= 1) {
      applyCameraPose(camera, poses[slideIndex] ?? currentPose);
    }
    updateSlideDom();
  }

  function syncChartsForSlide() {
    chartHosts.forEach((host, i) => {
      if (i === slideIndex) {
        host.show();
        const stop = stops[i]!;
        host.setSlide(deck.slides[i]!, stop.accent ?? 0x6ee7ff, testMode || reducedMotion);
      } else {
        host.hide();
      }
    });
  }

  function renderSlideContent() {
    const slide = deck.slides[slideIndex]!;
    const maxFrag = maxFragmentSteps(slide);
    const step = Math.min(fragmentStep, maxFrag);
    syncChartsForSlide();
    const onChart = isChartSlide(slide);
    holo.object.visible = !onChart;
    chartHudEl.classList.toggle("visible", onChart);
    if (onChart) {
      const race = chartHosts[slideIndex]?.getRaceState();
      chartHudEl.innerHTML = renderChartHud(slide, race);
      holo.setHtml("");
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

  function screenLabelsOverlap(selectors: string): boolean {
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
        if (inter / minArea > 0.42) return true;
      }
    }
    return false;
  }

  function chartMeshScreenBounds(): ReturnType<typeof projectBoxBounds> | null {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const chartRoot = chartHosts[slideIndex]?.getRoot();
    if (!chartRoot) return null;
    const box = new THREE.Box3();
    chartRoot.updateWorldMatrix(true, true);
    chartRoot.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      if (o.userData.excludeBounds) return;
      box.expandByObject(o);
    });
    if (box.isEmpty()) box.setFromObject(chartRoot);
    else box.expandByScalar(0.06);
    return projectBoxBounds(box, camera, { width: vw, height: vh });
  }

  function chartVisibleAreaFrac(): number {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const screen = chartMeshScreenBounds();
    if (!screen) return 0;
    return visibleViewportFraction(screen, { width: vw, height: vh }).areaFrac;
  }

  function resetChartPoseFromLayout() {
    const { pose, worldScale } = cameraForStop(slideIndex);
    poses[slideIndex] = {
      position: pose.position.clone(),
      target: pose.target.clone(),
      fov: pose.fov,
      roll: pose.roll,
    };
    worldScales[slideIndex] = worldScale;
    applyCameraPose(camera, poses[slideIndex]!);
  }

  function fitChartValueLabelsInFrame() {
    const vw = window.innerWidth;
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

  function nudgeChartCameraToView() {
    const vw = window.innerWidth;
    const pose = poses[slideIndex];
    if (!pose || vw > 520) return;
    const screen = chartMeshScreenBounds();
    if (!screen) return;
    const vis = visibleViewportFraction(screen, { width: vw, height: window.innerHeight });
    const errX = vis.centerX - vw * 0.5;
    if (Math.abs(errX) < 10) return;
    const pan = errX * 0.0045;
    pose.target.x -= pan;
    pose.position.x -= pan;
    poses[slideIndex] = {
      position: pose.position.clone(),
      target: pose.target.clone(),
      fov: pose.fov,
      roll: pose.roll,
    };
    applyCameraPose(camera, pose);
  }

  function fitChartCameraForMeasure() {
    resetChartPoseFromLayout();
    const pose = poses[slideIndex];
    if (!pose) return;
    const dir = pose.position.clone().sub(pose.target);
    let dist = dir.length();
    if (dist < 0.01) return;
    dir.normalize();
    const initialDist = dist;
    const minDist = initialDist * 0.52;
    const maxDist = initialDist * 2.35;
    for (let i = 0; i < 16; i++) {
      applyCameraPose(camera, pose);
      chartHosts[slideIndex]?.tick(idleTimeMs, 1, 1);
      scene.updateMatrixWorld(true);
      const screen = chartMeshScreenBounds();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const sane =
        screen &&
        screen.width > 24 &&
        screen.height > 24 &&
        screen.width < vw * 1.35 &&
        screen.height < vh * 1.35;
      const area = sane ? chartVisibleAreaFrac() : 0;
      const slideType = deck.slides[slideIndex]?.type;
      const maxA = slideType === "bar-race" ? 0.86 : 0.81;
      if (sane && area >= 0.54 && area <= maxA) return;
      if (!sane) dist = Math.min(maxDist, dist * 1.12);
      else if (area > 0.8) dist = Math.min(maxDist, dist * 1.07);
      else if (area < 0.55) dist = Math.max(minDist, dist * 0.92);
      else return;
      dist = Math.min(maxDist, Math.max(minDist, dist));
      pose.position.copy(pose.target).addScaledVector(dir, dist);
      poses[slideIndex] = {
        position: pose.position.clone(),
        target: pose.target.clone(),
        fov: pose.fov,
        roll: pose.roll,
      };
    }
  }

  function measureChartQuality(): {
    chartOk: boolean;
    labelsOk: boolean;
    overflowOk: boolean;
    visibilityOk: boolean;
    worldVisibleOk: boolean;
    chartAreaFrac: number;
    minFontPx: number;
    _screen?: MeasureReport["_screen"];
  } {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const slide = deck.slides[slideIndex]!;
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
        minFontPx: 0,
      };
    }
    const screen = chartMeshScreenBounds();
    if (!screen) {
      return {
        chartOk: false,
        labelsOk: false,
        overflowOk: false,
        visibilityOk: false,
        worldVisibleOk: false,
        chartAreaFrac: 0,
        minFontPx: 0,
      };
    }
    const vis = visibleViewportFraction(screen, { width: vw, height: vh });
    const chartAreaFrac = vis.areaFrac;
    const hudBand = vw < 420 ? 0.2 : 0.16;
    const centered =
      vis.centerX >= vw * 0.16 &&
      vis.centerX <= vw * 0.84 &&
      vis.centerY >= vh * hudBand &&
      vis.centerY <= vh * 0.88;
    const slideType = slide.type;
    let minArea = vw < 420 || vh < 460 ? 0.33 : 0.45;
    if (slideType === "gauge" || slideType === "pie") minArea = 0.34;
    const maxArea = slideType === "bar-race" ? 0.86 : 0.81;
    const chartOk =
      vis.onScreen && centered && chartAreaFrac >= minArea && chartAreaFrac <= maxArea;

    const labelSel =
      ".chart-3d-label, .chart-hero-title, .chart-hero-value, .chart-race-period, .chart-side-panel td, .chart-side-panel th";
    let minFontPx = 999;
    let offScreenValueLabels = 0;
    document.querySelectorAll<HTMLElement>(labelSel).forEach((el) => {
      if (getComputedStyle(el).visibility === "hidden") return;
      const r = el.getBoundingClientRect();
      const on =
        r.right > 4 && r.bottom > 4 && r.left < vw - 4 && r.top < vh - 4 && r.width > 2 && r.height > 2;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (on && !Number.isNaN(fs)) minFontPx = Math.min(minFontPx, fs);
      if (el.classList.contains("chart-3d-label-value")) {
        const intersects =
          r.right > 2 && r.bottom > 2 && r.left < vw - 2 && r.top < vh - 2 && r.width > 1;
        if (!intersects) offScreenValueLabels++;
      }
    });
    if (minFontPx > 200) minFontPx = 14;
    const minRequired = 11.5;
    const visible3d = [...document.querySelectorAll<HTMLElement>(".chart-3d-label")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2 && r.bottom > 0 && r.right > 0 && r.left < vw && r.top < vh;
    }).length;
    const overlapCap = vh < 480 ? 12 : 6;
    const valueLabelCount = document.querySelectorAll(".chart-3d-label-value").length;
    const maxOffScreenValues = vw < 420 ? 4 : vh < 460 ? 3 : 0;
    const labelsOk =
      countHeavyLabelOverlaps(".chart-3d-label-value") <= overlapCap &&
      minFontPx >= minRequired &&
      visible3d >= 1 &&
      offScreenValueLabels <= maxOffScreenValues;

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
      minFontPx,
      _screen: testMode
        ? {
            onScreen: vis.onScreen,
            centered,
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

  function measureDom(): MeasureReport {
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
      chartHosts[slideIndex]?.tick(idleTimeMs, 1, 1);
      scene.updateMatrixWorld(true);
      labelRenderer.render(scene, camera);
      const cq = measureChartQuality();
      return {
        slideId: slideId(slide, slideIndex),
        overflowOk: cq.overflowOk,
        labelsOk: cq.labelsOk,
        visibilityOk: cq.visibilityOk,
        worldVisibleOk: cq.worldVisibleOk,
        chartOk: cq.chartOk,
        panelWidthFrac: 0,
        panelAreaFrac: cq.chartAreaFrac,
        chartAreaFrac: cq.chartAreaFrac,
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
      slideIndex = clamped;
      fragmentStep = Math.min(frag, maxFragmentSteps(deck.slides[slideIndex]!));
      startFlight(fromIdx, clamped);
      if (testMode) {
        flightProgress = 1;
        applyStopCamera(slideIndex);
        const mount = stops[slideIndex]?.panelMount;
        if (mount) holo.updateOrientation(camera, mount, 1, false);
        cssRenderer.render(cssScene, camera);
      }
      updateSlideDom();
      if (isChartSlide(deck.slides[slideIndex]!)) {
        chartHosts[slideIndex]?.tick(idleTimeMs, 1, 1);
        scene.updateMatrixWorld(true);
        for (let f = 0; f < 16; f++) fitChartCameraForMeasure();
        for (let n = 0; n < 5; n++) nudgeChartCameraToView();
        fitChartValueLabelsInFrame();
        labelRenderer.render(scene, camera);
      }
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
    goTo,
    next,
    prev,
    measureSlide: measureDom,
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

  if (flightProgress < 1 && fromPose && toPose) {
      const duration = flightMode === "warp" ? WARP_DURATION_MS : FLY_DURATION_MS;
      flightProgress = Math.min(1, flightProgress + deltaMs / duration);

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
    } else {
      bloom.strength += (bloomBase.strength - bloom.strength) * 0.12;
      renderer.toneMappingExposure += (bloomBase.exposure - renderer.toneMappingExposure) * 0.12;
      applyStopCamera(slideIndex, elapsed);
    }

    const wfx = flightMode === "warp" && flying() ? warpIntensity(flightProgress) : null;
    worldMod.tick?.(elapsed, stops, {
      cameraPosition: camera.position,
      cameraForward: camForward,
      activeIndex: slideIndex,
      flying: flying(),
      flightProgress,
      transition: flightMode,
      warp: wfx ? { progress: flightProgress, streak: wfx.streak } : undefined,
    });

    const mount = stops[slideIndex]?.panelMount;
    if (mount) {
      holo.updateOrientation(camera, mount, flightProgress, flying());
      holo.setReveal(flightProgress, flying(), reducedMotion || testMode);
    }

    const chartHost = chartHosts[slideIndex];
    chartHost?.tick(elapsed, 1, flightProgress);
    const activeSlide = deck.slides[slideIndex]!;
    if (
      !testMode &&
      activeSlide.type === "bar-race" &&
      flightProgress >= 1 &&
      elapsed - lastRaceLabelRefresh > 200
    ) {
      lastRaceLabelRefresh = elapsed;
      chartHudEl.innerHTML = renderChartHud(activeSlide, chartHost?.getRaceState());
    }

    composer.render();
    if (!isChartSlide(activeSlide)) cssRenderer.render(cssScene, camera);
    labelRenderer.setSize(window.innerWidth, window.innerHeight);
    labelRenderer.render(scene, camera);
  }

  recomputePoses();
  window.addEventListener("resize", resize);
  resize();
  flightProgress = 1;
  applyCameraPose(camera, poses[0]!);
  holo.setReveal(1, false, reducedMotion || testMode);
  animate();
}

function hashSeed(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h >>> 0;
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}