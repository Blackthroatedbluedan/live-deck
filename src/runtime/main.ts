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
import { adaptivePixelRatio, getViewportInfo } from "../engine/viewport.js";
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
  const bloomBase = { strength: 0.62, exposure: 1.15 };
  const camForward = new THREE.Vector3();

  const layoutManager = new LayoutManager();
  layoutManager.setMargins({ top: 4, right: 4, bottom: 4, left: 4 });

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

  const holo = new HoloSlidePanel();
  cssScene.add(holo.object);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.62, 0.4, 0.12);
  composer.addPass(bloom);

  const poses: CameraPose[] = [];
  function recomputePoses() {
    const vp = getViewportInfo(window.innerWidth, window.innerHeight, window.devicePixelRatio);
    holo.setPixelSize(vp.panelPx.width, vp.panelPx.height, vp.width);
    poses.length = 0;
    for (const stop of stops) {
      poses.push(worldMod.getCameraPose(stop, vp));
    }
  }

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

  function renderSlideContent() {
    const slide = deck.slides[slideIndex]!;
    const maxFrag = maxFragmentSteps(slide);
    const step = Math.min(fragmentStep, maxFrag);
    holo.setHtml(renderSlideHtml(slide, { slideIndex, fragmentStep: step }));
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
    requestAnimationFrame(() => {
      cssRenderer.render(cssScene, camera);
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

  function measureDom(): MeasureReport {
    const slide = deck.slides[slideIndex]!;
    registerPanelLayoutRects();
    const pw = holo.inner.clientWidth || holo.element.clientWidth;
    const ph = holo.inner.clientHeight || holo.element.clientHeight;
    if (pw < 40 || ph < 40) {
      return {
        slideId: slideId(slide, slideIndex),
        overflowOk: testMode,
        labelsOk: true,
        has3d: true,
      };
    }
    const m = layoutManager.measure(pw, ph, null);
    const innerOverflow =
      holo.inner.scrollWidth > pw + 4 || holo.inner.scrollHeight > ph + 4;

    const panelBox = holo.element.getBoundingClientRect();
    const margin = 24;
    const panelOnScreen =
      testMode ||
      (panelBox.width > 20 &&
        panelBox.left >= -margin &&
        panelBox.top >= -margin &&
        panelBox.right <= window.innerWidth + margin &&
        panelBox.bottom <= window.innerHeight + margin);

    return {
      slideId: slideId(slide, slideIndex),
      overflowOk: !m.overflow && !innerOverflow && panelOnScreen && holo.inner.textContent.trim().length > 0,
      labelsOk: !m.overlaps,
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
        applyCameraPose(camera, poses[slideIndex]!);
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
  const flying = () => flightProgress < 1;

  function animate() {
    requestAnimationFrame(animate);
    const deltaMs = clock.getDelta() * 1000;
    const elapsed = clock.getElapsedTime() * 1000;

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
      const target = poses[slideIndex] ?? currentPose;
      const settled = lerpCamera(currentPose, target, 0.06);
      applyCameraPose(camera, settled);
      currentPose = settled;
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