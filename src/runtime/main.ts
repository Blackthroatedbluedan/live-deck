import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import type { Deck } from "../schema/deck.js";
import { buildFlightPath, sampleFlight } from "../engine/camera-flight.js";
import { lerpCamera } from "../engine/camera-fit.js";
import { collectLayoutRects, LayoutManager } from "../engine/layout-manager.js";
import {
  maxFragmentSteps,
  renderSlideHtml,
  slideId,
} from "../engine/slide-renderer.js";
import { applyTextPanelLayout, getViewportInfo } from "../engine/viewport.js";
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

function boot() {
  const deck = getDeck();
  const worldMod = getWorld(deck.meta.world ?? "dark-space");
  const testMode = new URLSearchParams(location.search).get("test") === "1";
  const presenter =
    new URLSearchParams(location.search).get("presenter") === "1" ||
    new URLSearchParams(location.search).get("notes") === "1";

  const canvasHost = document.getElementById("canvas-host")!;
  const panel = document.getElementById("slide-panel")!;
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
  const layoutManager = new LayoutManager();

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  canvasHost.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
  const stops = worldMod.build(scene, deck.slides.length, { seed: hashSeed(deck.meta.title) });

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.35, 0.15);
  composer.addPass(bloom);

  const poses: CameraPose[] = [];
  function recomputePoses() {
    const vp = getViewportInfo(window.innerWidth, window.innerHeight, window.devicePixelRatio);
    poses.length = 0;
    for (const stop of stops) {
      poses.push(worldMod.getCameraPose(stop, vp));
    }
  }
  recomputePoses();

  let flightPaths = buildFlightPath(poses);
  let currentPose = poses[0]!;

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    applyTextPanelLayout(panel, w, h);

    const portrait = h >= w;
    const frac = portrait ? 0.42 : 0.36;
    const viewW = portrait ? w : w * (1 - frac);
    const viewH = portrait ? h * (1 - frac) : h;

    renderer.setSize(viewW, viewH, false);
    renderer.domElement.style.position = "absolute";
    renderer.domElement.style.left = "0";
    renderer.domElement.style.top = "0";
    if (portrait) {
      renderer.domElement.style.width = `${viewW}px`;
      renderer.domElement.style.height = `${viewH}px`;
    } else {
      renderer.domElement.style.width = `${viewW}px`;
      renderer.domElement.style.height = `${h}px`;
    }

    camera.aspect = viewW / Math.max(viewH, 1);
    camera.updateProjectionMatrix();
    bloom.setSize(viewW * renderer.getPixelRatio(), viewH * renderer.getPixelRatio());
    composer.setSize(viewW, viewH);

    recomputePoses();
    flightPaths = buildFlightPath(poses);
    applyCamera(poses[slideIndex] ?? currentPose);
    updateSlideDom();
  }

  function applyCamera(pose: CameraPose) {
    camera.position.copy(pose.position);
    camera.fov = pose.fov;
    camera.updateProjectionMatrix();
    camera.lookAt(pose.target);
    currentPose = pose;
  }

  function startFlight(to: number) {
    flightFrom = slideIndex;
    flightTo = to;
    flightProgress = 0;
    if (prefersReducedMotion()) flightProgress = 1;
  }

  function renderSlideContent() {
    const slide = deck.slides[slideIndex]!;
    const maxFrag = maxFragmentSteps(slide);
    const step = Math.min(fragmentStep, maxFrag);
    panel.innerHTML = renderSlideHtml(slide, { slideIndex, fragmentStep: step });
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
    requestAnimationFrame(measureDom);
  }

  function measureDom(): MeasureReport {
    const slide = deck.slides[slideIndex]!;
    const panelRect = panel.getBoundingClientRect();
    layoutManager.clear();
    const rects = collectLayoutRects(panel);
    rects.forEach((r) => layoutManager.register(r));
    const m = layoutManager.measure(window.innerWidth, window.innerHeight, panelRect);

    // Panel itself should not overflow horizontally
    const panelOverflow =
      panel.scrollWidth > panel.clientWidth + 2 || panel.scrollHeight > panel.clientHeight + 2;

    return {
      slideId: slideId(slide, slideIndex),
      overflowOk: !m.overflow && !panelOverflow,
      labelsOk: !m.overlaps,
      has3d: true,
    };
  }

  function goTo(index: number, frag = 99) {
    const clamped = Math.max(0, Math.min(deck.slides.length - 1, index));
    if (clamped !== slideIndex) {
      slideIndex = clamped;
      fragmentStep = Math.min(frag, maxFragmentSteps(deck.slides[slideIndex]!));
      startFlight(clamped);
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
  window.addEventListener(
    "touchstart",
    (e) => {
      touchX = e.changedTouches[0]?.clientX ?? 0;
    },
    { passive: true },
  );
  window.addEventListener(
    "touchend",
    (e) => {
      const dx = (e.changedTouches[0]?.clientX ?? 0) - touchX;
      if (Math.abs(dx) > 50) {
        if (dx < 0) next();
        else prev();
      }
    },
    { passive: true },
  );

  document.getElementById("tap-next")?.addEventListener("click", next);
  document.getElementById("tap-back")?.addEventListener("click", prev);
  document.getElementById("notes-toggle")?.addEventListener("click", () => {
    presenterPanel.classList.toggle("visible");
  });

  const clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    const elapsed = clock.getElapsedTime() * 1000;
    worldMod.tick?.(elapsed, slideIndex, stops);

    if (flightProgress < 1) {
      const speed = prefersReducedMotion() ? 1 : 0.018;
      flightProgress = Math.min(1, flightProgress + speed);
      const pose = sampleFlight(flightPaths, flightFrom, flightTo, flightProgress, deck.slides.length);
      applyCamera(pose);
    } else {
      const target = poses[slideIndex] ?? poses[0]!;
      applyCamera(lerpCamera(currentPose, target, 0.08));
    }

    composer.render();
  }

  window.addEventListener("resize", resize);
  resize();
  if (!testMode) animate();
  else {
    // Let tests position slides without animation loop cost
    applyCamera(poses[slideIndex]!);
    composer.render();
    const loop = () => {
      requestAnimationFrame(loop);
      worldMod.tick?.(performance.now(), slideIndex, stops);
      composer.render();
    };
    loop();
  }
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