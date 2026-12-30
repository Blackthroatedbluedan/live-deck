import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { CSS3DRenderer } from "three/addons/renderers/CSS3DRenderer.js";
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
import { layoutChartLabelsInStage } from "../engine/charts/chart-labels.js";
import { isChartSlide } from "../schema/chart-slides.js";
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
  panelWidthFrac: number;
  panelAreaFrac: number;
  minFontPx: number;
  has3d: boolean;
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

  canvasHost.appendChild(renderer.domElement);
  cssHost.appendChild(cssRenderer.domElement);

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
    const mount = stop.panelMount ?? stop.group!;
    return computePanelCamera(mount, stop.group!, vp, holo.getPanelCssPx());
  }

  function fitHoloPanel() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const short = Math.min(w, h);
    const maxW = getPanelWidthMax(w, h);
    const limits = getPanelHeightLimits(w, h);
    const slide = deck.slides[slideIndex]!;
    if (isChartSlide(slide)) {
      limits.max = Math.round(Math.min(h * 0.52, limits.max * 1.42));
      limits.min = Math.min(limits.min, Math.round(short * 0.26));
    }
    return holo.fitContent(maxW, limits.min, limits.max);
  }

  function recomputePoses() {
    scene.updateMatrixWorld(true);
    const vp = getViewportInfo(window.innerWidth, window.innerHeight, window.devicePixelRatio);
    fitHoloPanel();
    const panelPx = holo.getPanelCssPx();
    poses.length = 0;
    worldScales.length = 0;
    for (const stop of stops) {
      const mount = stop.panelMount ?? stop.group!;
      const { pose, worldScale: s } = computePanelCamera(mount, stop.group!, vp, panelPx);
      worldScales.push(s);
      poses.push(pose);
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
    if (!flying() && !reducedMotion && !testMode) {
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
    const labels = chartHosts[slideIndex]?.getLabels() ?? [];
    holo.setHtml(renderSlideHtml(slide, { slideIndex, fragmentStep: step }, labels));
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
      applyStopCamera(slideIndex, idleTimeMs);
      const mount = stops[slideIndex]?.panelMount;
      if (mount) {
        holo.updateOrientation(camera, mount, flightProgress, flying());
        holo.setReveal(flightProgress, flying(), reducedMotion || testMode);
      }
      cssRenderer.render(cssScene, camera);
      if (isChartSlide(deck.slides[slideIndex]!)) {
        const stage = holo.inner.querySelector<HTMLElement>(".chart-label-stage");
        layoutChartLabelsInStage(stage);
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
      shortFrac >= 0.26 &&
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
      visibilityOk: onScreen && centered && sizeOk && minFontPx >= 14,
      worldVisibleOk,
      panelWidthFrac: widthFrac,
      panelAreaFrac: areaFrac,
      minFontPx: minFontPx > 200 ? 0 : minFontPx,
    };
  }

  function measureDom(): MeasureReport {
    const slide = deck.slides[slideIndex]!;
    if (flightProgress >= 1) applyStopCamera(slideIndex);
    const mount = stops[slideIndex]?.panelMount;
    if (mount) {
      holo.updateOrientation(camera, mount, flightProgress, flightProgress < 1);
      holo.setReveal(flightProgress, flightProgress < 1, reducedMotion || testMode);
      cssRenderer.render(cssScene, camera);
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
        panelWidthFrac: vis.panelWidthFrac,
        panelAreaFrac: vis.panelAreaFrac,
        minFontPx: vis.minFontPx,
        has3d: true,
      };
    }
    const chartStage = isChartSlide(slide)
      ? holo.inner.querySelector<HTMLElement>(".chart-label-stage")
      : null;
    const chartLayout = chartStage ? layoutChartLabelsInStage(chartStage) : null;
    registerPanelLayoutRects();
    const m = layoutManager.measure(pw, ph, null);
    const innerOverflow =
      holo.inner.scrollWidth > pw + 4 || holo.inner.scrollHeight > ph + 4;

    const labelsOk = chartLayout ? !chartLayout.overlaps : !m.overlaps;
    const overflowOk =
      !innerOverflow && holo.inner.textContent.trim().length > 0 && !m.overflow;

    return {
      slideId: slideId(slide, slideIndex),
      overflowOk,
      labelsOk,
      visibilityOk: vis.visibilityOk && vis.worldVisibleOk,
      worldVisibleOk: vis.worldVisibleOk,
      panelWidthFrac: vis.panelWidthFrac,
      panelAreaFrac: vis.panelAreaFrac,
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
      elapsed - lastRaceLabelRefresh > 450
    ) {
      lastRaceLabelRefresh = elapsed;
      holo.setHtml(
        renderSlideHtml(
          activeSlide,
          { slideIndex, fragmentStep: Math.min(fragmentStep, maxFragmentSteps(activeSlide)) },
          chartHost?.getLabels() ?? [],
        ),
      );
      fitHoloPanel();
      layoutChartLabelsInStage(holo.inner.querySelector<HTMLElement>(".chart-label-stage"));
    }

    composer.render();
    cssRenderer.render(cssScene, camera);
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