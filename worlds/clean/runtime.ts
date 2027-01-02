import * as THREE from "three";
import type { Deck } from "../../src/schema/deck.js";
import { isChartSlide } from "../../src/schema/chart-slides.js";
import { resolveChartPalette } from "../../src/engine/charts/chart-palette.js";
import type { SegmentFlightPaths } from "../../src/engine/camera-flight.js";
import type { ViewportInfo, WorldStop } from "../types.js";
import { applyPose, easeInOut, REST_DISTANCE, screenBounds, type Rect, type StudioPose, type View } from "./camera.js";
import { el, inside, overlaps, rectOf, union } from "./dom.js";
import { aimGrid, cleanWorld, GLIDE_MS, GRID_Y, nextStopX } from "./index.js";
import { buildSlide, slideTitle, type SlideView } from "./slides.js";
import { disposeTree } from "./solids.js";

const GROW_MS = 700;
/** Share of the glide after which the incoming chart starts to grow. */
const GROW_FROM = 0.45;

interface Live {
  index: number;
  view: SlideView;
  pose: StudioPose;
  x: number;
  grow: number;
  alpha: number;
}

const ICON = {
  prev: '<path d="M14.5 6l-6 6 6 6"/>',
  next: '<path d="M9.5 6l6 6-6 6"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  exit: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  play: '<path d="M8 5.5v13l10-6.5z" fill="currentColor"/>',
  pause: '<path d="M8.5 6v12M15.5 6v12"/>',
  replay: '<path d="M5 12a7 7 0 1 0 2.2-5.1M5 4v4h4"/>',
};
const icon = (k: keyof typeof ICON) =>
  `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;

function shift(p: StudioPose, dx: number): StudioPose {
  return { ...p, position: p.position.clone().setX(p.position.x + dx), target: p.target.clone().setX(p.target.x + dx) };
}

async function boot() {
  const g = globalThis as unknown as { __LIVE_DECK_DATA__: Deck; __LIVE_DECK__: unknown };
  const deck = g.__LIVE_DECK_DATA__;
  const params = new URLSearchParams(location.search);
  const testMode = params.get("test") === "1";
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const instant = testMode || reduced;
  const palette = resolveChartPalette(cleanWorld.chartPalette);

  const app = document.getElementById("app")!;
  const canvasHost = document.getElementById("canvas-host")!;
  const host = document.getElementById("css-host")!;
  const notes = document.getElementById("presenter-panel")!;
  for (const id of ["chart-hud", "progress", "hud", "nav-tap", "controls-help", "notes-toggle"]) document.getElementById(id)?.remove();
  document.body.classList.add("clean-studio");
  if (params.get("presenter") === "1" || params.get("notes") === "1") notes.classList.add("visible");

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  await cleanWorld.load?.(renderer);
  canvasHost.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const stops: WorldStop[] = cleanWorld.build(scene, deck.slides.length, { chartStopMask: deck.slides.map(isChartSlide) });

  // ---- navigation pill
  const nav = el("nav", "cl-nav", undefined, app);
  nav.setAttribute("aria-label", "Slides");
  const button = (cls: string, label: string, k: keyof typeof ICON, parent: HTMLElement) => {
    const b = el("button", cls, undefined, parent);
    b.type = "button";
    b.setAttribute("aria-label", label);
    b.innerHTML = icon(k);
    return b;
  };
  const prevBtn = button("cl-round cl-prev", "Previous slide", "prev", nav);
  const nextBtn = button("cl-round cl-next", "Next slide", "next", nav);
  const count = el("span", "cl-count", "", nav);
  const navTitle = el("span", "cl-nav-title", "", nav);
  const fullBtn = button("cl-round cl-full", "Full screen", "full", app);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  };
  document.addEventListener("fullscreenchange", () => (fullBtn.innerHTML = icon(document.fullscreenElement ? "exit" : "full")));

  // ---- state
  let view: View = { width: innerWidth, height: innerHeight };
  let pixelRatio = 1;
  let current: Live;
  let leaving: Live | null = null;
  let frag = 0;
  let flight = 1;
  let paths: SegmentFlightPaths | null = null;
  let fromPose: StudioPose;
  let pose: StudioPose;
  let scrubbing = false;
  let direction = 1;
  let raf = 0;
  let last = 0;
  let frames = 0;
  let playing = false;

  const vpInfo = (): ViewportInfo => ({ ...view, devicePixelRatio: pixelRatio, panelPx: { width: view.width, height: view.height } });
  const maxFrag = (i: number) => {
    const s = deck.slides[i]!;
    return s.type === "bullets" && s.fragment ? s.bullets.length - 1 : 0;
  };

  function resizeCanvas() {
    view = { width: innerWidth, height: innerHeight };
    pixelRatio = Math.min(devicePixelRatio || 1, cleanWorld.rendering?.maxPixelRatio ?? 2);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(view.width, view.height);
  }

  function setCamera(p: StudioPose) {
    pose = p;
    applyPose(camera, p, view);
    // Fade the grid out around the patch of floor in view; looking down, keep it tighter.
    const dir = p.target.clone().sub(p.position).normalize();
    const steep = Math.max(0, -dir.y);
    const ahead = steep > 0.3 ? Math.min(REST_DISTANCE * 1.5, p.position.y / steep) : REST_DISTANCE;
    const focus = p.position.clone().addScaledVector(dir, ahead).setY(GRID_Y);
    aimGrid(focus, REST_DISTANCE * (1.25 - Math.min(0.75, steep * 1.3)), 2, pixelRatio);
  }

  function render() {
    renderer.render(scene, camera);
    frames++;
  }

  function make(index: number, x: number): Live {
    const v = buildSlide(deck.slides[index]!, host, view, palette);
    const stop = stops[index]!;
    stop.focus.set(x, 0, 0);
    stop.group!.position.set(x, 0, 0);
    let p: StudioPose;
    if (v.chart) {
      stop.chartMount!.add(v.chart.root);
      p = shift(v.chart.pose, x);
    } else p = cleanWorld.getCameraPose(stop, vpInfo());
    const live: Live = { index, view: v, pose: p, x, grow: 1, alpha: 1 };
    wireRace(live);
    return live;
  }

  function drop(l: Live | null) {
    if (!l) return;
    l.view.root.remove();
    if (l.view.chart) {
      l.view.chart.root.removeFromParent();
      disposeTree(l.view.chart.root);
    }
  }

  function paint(l: Live, dx: number, labelAlpha: number) {
    l.view.content.style.opacity = l.alpha >= 1 ? "" : l.alpha.toFixed(3);
    l.view.content.style.transform = Math.abs(dx) < 0.05 ? "" : `translateX(${dx.toFixed(1)}px)`;
    l.view.labelRoot.style.opacity = labelAlpha >= 1 ? "" : labelAlpha.toFixed(3);
    l.view.chart?.setGrow(l.grow);
  }

  // ---- bar race
  function syncRace(l: Live) {
    const ui = l.view.race;
    const race = l.view.chart?.race;
    if (!ui || !race) return;
    const end = race.frames.length - 1;
    const period = race.frames[Math.round(race.at)]!;
    if (ui.period.textContent !== period) ui.period.textContent = period;
    ui.range.value = String(race.at);
    ui.range.setAttribute("aria-valuetext", period);
    ui.range.style.setProperty("--fill", `${(race.at / end) * 100}%`);
    const state = playing && l === current ? "pause" : race.at >= end ? "replay" : "play";
    if (ui.play.dataset.state !== state) {
      ui.play.dataset.state = state;
      ui.play.innerHTML = icon(state);
      ui.play.setAttribute("aria-label", state === "pause" ? "Pause" : state === "replay" ? "Replay" : "Play");
    }
  }

  function wireRace(l: Live) {
    const ui = l.view.race;
    const race = l.view.chart?.race;
    if (!ui || !race) return;
    ui.range.addEventListener("input", () => {
      playing = false;
      race.seek(Number(ui.range.value));
      syncRace(l);
      render();
    });
    ui.range.addEventListener("change", () => {
      race.seek(Math.round(race.at));
      syncRace(l);
      render();
    });
    ui.range.addEventListener("pointerup", () => ui.range.blur());
    ui.play.addEventListener("pointerup", () => ui.play.blur());
    ui.play.addEventListener("click", () => {
      if (!playing && race.at >= race.frames.length - 1) race.seek(0);
      playing = !playing;
      syncRace(l);
      render();
      wake();
    });
  }

  function startRace(l: Live, autoplay: boolean) {
    const s = deck.slides[l.index]!;
    const race = l.view.chart?.race;
    playing = false;
    if (s.type !== "bar-race" || !race) return;
    playing = autoplay && s.autoplay && !instant;
    race.seek(playing ? 0 : race.frames.length - 1);
    syncRace(l);
  }

  // ---- chrome
  function syncChrome() {
    const i = current.index;
    const s = deck.slides[i]!;
    count.textContent = `${i + 1} / ${deck.slides.length}`;
    const title = slideTitle(s);
    navTitle.textContent = title.length > 48 ? `${title.slice(0, 46).trimEnd()}…` : title;
    prevBtn.disabled = i === 0 && frag === 0;
    nextBtn.disabled = i === deck.slides.length - 1 && frag >= maxFrag(i);
    current.view.bullets.forEach((b, k) => b.classList.toggle("cl-pending", maxFrag(i) > 0 && k > frag));
    document.getElementById("presenter-notes")!.textContent = s.notes ?? "(No notes for this slide)";
    const nx = deck.slides[i + 1];
    document.getElementById("presenter-next")!.textContent = nx ? `Next: ${slideTitle(nx)}` : "End of deck";
  }

  // ---- transitions
  function applyFlight(t: number) {
    flight = t;
    if (t >= 1 || !paths) {
      setCamera(current.pose);
    } else {
      const e = easeInOut(t);
      setCamera({
        position: paths.segment.getPoint(e),
        target: paths.target.getPoint(e),
        fov: fromPose.fov + (current.pose.fov - fromPose.fov) * e,
        shiftX: THREE.MathUtils.lerp(fromPose.shiftX ?? 0, current.pose.shiftX ?? 0, e),
        shiftY: THREE.MathUtils.lerp(fromPose.shiftY ?? 0, current.pose.shiftY ?? 0, e),
      });
    }
    const slide = Math.min(40, view.width * 0.04) * direction;
    if (leaving) {
      const k = Math.min(1, t / 0.45);
      leaving.alpha = (1 - k) * leaveAlpha;
      leaving.grow = leaveGrow * (1 - easeInOut(k));
      paint(leaving, -slide * easeInOut(k), leaving.alpha);
    }
    const k = Math.max(0, Math.min(1, (t - 0.3) / 0.6));
    current.alpha = easeInOut(k);
    current.grow = Math.max(0, ((t - GROW_FROM) * GLIDE_MS) / GROW_MS);
    paint(current, slide * (1 - easeInOut(k)), labelAlpha(current.grow));
  }
  let leaveAlpha = 1;
  let leaveGrow = 1;
  const labelAlpha = (grow: number) => Math.max(0, Math.min(1, (grow - 0.55) / 0.4));

  function land(settle: boolean) {
    flight = 1;
    paths = null;
    drop(leaving);
    leaving = null;
    setCamera(current.pose);
    current.alpha = 1;
    if (settle) current.grow = 1;
    paint(current, 0, labelAlpha(current.grow));
  }

  function goTo(index: number, step = 99) {
    const to = Math.max(0, Math.min(deck.slides.length - 1, Math.round(index)));
    frag = Math.max(0, Math.min(step, maxFrag(to)));
    if (to === current.index) return syncChrome();
    drop(leaving);
    leaving = null;
    direction = Math.sign(to - current.index);
    const dist = pose.position.distanceTo(pose.target);
    const from = current;
    from.view.sheet?.set(false);
    from.view.root.classList.add("cl-leaving");
    fromPose = pose;
    // The next slide's layout and final camera pose are fixed here, before anything moves.
    current = make(to, nextStopX(from.x, direction, dist));
    startRace(current, !scrubbing);
    syncChrome();
    if (instant && !scrubbing) {
      drop(from);
      land(true);
      render();
      return;
    }
    leaving = from;
    leaveAlpha = from.alpha;
    leaveGrow = from.grow;
    paths = cleanWorld.buildSegmentFlight!(fromPose, current.pose, stops[from.index]!, stops[to]!);
    applyFlight(0);
    render();
    wake();
  }

  const next = () => {
    if (frag < maxFrag(current.index)) {
      frag++;
      syncChrome();
    } else if (current.index < deck.slides.length - 1) goTo(current.index + 1, 0);
  };
  const prev = () => {
    if (frag > 0) {
      frag--;
      syncChrome();
    } else if (current.index > 0) goTo(current.index - 1, maxFrag(current.index - 1));
  };

  // ---- render on demand: the loop stops as soon as nothing moves
  function wake() {
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }

  function tick() {
    raf = 0;
    const now = performance.now();
    const dt = Math.min(100, Math.max(0, now - last));
    last = now;
    let busy = false;
    if (flight < 1) {
      if (scrubbing) return;
      const t = flight + dt / GLIDE_MS;
      applyFlight(Math.min(1, t));
      if (t >= 1) land(false);
      busy = t < 1 || current.grow < 1 || playing;
    } else {
      if (current.grow < 1) {
        current.grow = Math.min(1, current.grow + dt / GROW_MS);
        paint(current, 0, labelAlpha(current.grow));
        busy = current.grow < 1;
      }
      const s = deck.slides[current.index]!;
      const race = current.view.chart?.race;
      if (playing && race && s.type === "bar-race") {
        const end = race.frames.length - 1;
        race.seek(race.at + (dt / s.durationMs) * end);
        if (race.at >= end) playing = false;
        syncRace(current);
        busy = busy || playing;
      }
    }
    render();
    if (busy) raf = requestAnimationFrame(tick);
  }

  function relayout() {
    if (innerWidth === view.width && innerHeight === view.height) return;
    const at = current.view.chart?.race?.at;
    const wasPlaying = playing;
    resizeCanvas();
    drop(leaving);
    leaving = null;
    const { index, x } = current;
    drop(current);
    current = make(index, x);
    if (at !== undefined) {
      playing = wasPlaying;
      current.view.chart?.race?.seek(at);
      syncRace(current);
    }
    syncChrome();
    land(true);
    render();
  }

  // ---- input
  prevBtn.addEventListener("click", prev);
  nextBtn.addEventListener("click", next);
  fullBtn.addEventListener("click", toggleFull);
  for (const b of [prevBtn, nextBtn, fullBtn]) b.addEventListener("pointerup", () => b.blur());

  addEventListener("keydown", (e) => {
    if (e.altKey && e.code === "KeyN") {
      e.preventDefault();
      notes.classList.toggle("visible");
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target as HTMLElement;
    if (t instanceof HTMLInputElement && e.key.startsWith("Arrow")) return;
    if (t instanceof HTMLButtonElement && (e.key === " " || e.key === "Enter")) return;
    switch (e.key) {
      case "ArrowRight": case "ArrowDown": case "PageDown": case " ":
        e.preventDefault(); next(); break;
      case "ArrowLeft": case "ArrowUp": case "PageUp":
        e.preventDefault(); prev(); break;
      case "Home": e.preventDefault(); goTo(0, 0); break;
      case "End": e.preventDefault(); goTo(deck.slides.length - 1); break;
      case "Escape": current.view.sheet?.set(false); break;
      case "f": toggleFull(); break;
    }
  });

  let touch: { x: number; y: number } | null = null;
  addEventListener("touchstart", (e) => {
    const t = e.target as Element;
    const p = e.touches[0];
    touch = p && e.touches.length === 1 && !t.closest("input, .cl-scroll, .cl-sheet, #presenter-panel") ? { x: p.clientX, y: p.clientY } : null;
  }, { passive: true });
  addEventListener("touchend", (e) => {
    const p = e.changedTouches[0];
    if (!touch || !p) return;
    const dx = p.clientX - touch.x;
    const dy = p.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx < 0 ? next : prev)();
  }, { passive: true });
  let resizeTimer = 0;
  addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(relayout, 120);
  });

  // ---- measurement for tests
  function chartGeometry() {
    const chart = current.view.chart;
    if (!chart) return null;
    const keep = current.grow;
    chart.setGrow(1);
    scene.updateMatrixWorld(true);
    const pts: THREE.Vector3[] = [];
    let minY = Infinity;
    chart.root.traverseVisible((o) => {
      if (!(o instanceof THREE.Mesh) || o.userData.decor) return;
      const pos = o.geometry.getAttribute("position");
      const stride = Math.max(1, Math.floor(pos.count / 400));
      const box = new THREE.Box3().setFromObject(o, true);
      minY = Math.min(minY, box.min.y);
      for (let i = 0; i < pos.count; i += stride) pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
    });
    chart.setGrow(keep);
    return pts.length ? { rect: screenBounds(pts, camera, view), minY } : null;
  }

  const visibleLabels = () => [...current.view.labelRoot.querySelectorAll<HTMLElement>(".cl-label")].filter((n) => !n.hidden);
  const blocks = () => [...current.view.content.children].filter((n): n is HTMLElement => n instanceof HTMLElement && !n.hidden && n.getBoundingClientRect().height > 0);

  function countOverlaps(rs: Rect[]) {
    let n = 0;
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) if (overlaps(rs[i]!, rs[j]!, -0.5)) n++;
    return n;
  }

  /** The floor counts as visible when a ray through the lower part of the screen meets it. */
  function gridInView() {
    const ray = new THREE.Vector3(0, -0.8, 0.5).unproject(camera).sub(camera.position);
    return camera.position.y > GRID_Y && ray.y < 0;
  }

  function measureSlide() {
    const s = deck.slides[current.index]!;
    const screen = { left: 0, top: 0, right: view.width, bottom: view.height };
    const ls = visibleLabels();
    const lr = ls.map(rectOf);
    const br = blocks().map(rectOf);
    const chrome = [rectOf(nav), rectOf(fullBtn)];
    const geo = chartGeometry();
    const all = [...lr, ...br];
    const overflowOk = all.length > 0 && all.every((r) => inside(r, screen, 1));
    const labelsOk = countOverlaps(lr) === 0 && !all.some((r) => chrome.some((c) => overlaps(r, c, -0.5)));
    const area = (r: Rect) => ((r.right - r.left) * (r.bottom - r.top)) / (view.width * view.height);
    const content = union(geo ? [geo.rect, ...lr] : br.length ? br : [screen]);
    const chartOk = !current.view.chart || (!!geo && inside(geo.rect, screen, 2) && geo.minY >= GRID_Y - 1e-3);
    const fonts = [...current.view.root.querySelectorAll<HTMLElement>(".cl-label:not([hidden]), h1, p, li, td")].map((n) => parseFloat(getComputedStyle(n).fontSize));
    return {
      slideId: s.id ?? `slide-${current.index + 1}`,
      overflowOk,
      labelsOk,
      visibilityOk: overflowOk && chartOk,
      worldVisibleOk: gridInView(),
      chartOk,
      panelWidthFrac: (content.right - content.left) / view.width,
      panelAreaFrac: area(content),
      chartAreaFrac: geo ? area(content) : 0,
      minFontPx: fonts.length ? Math.min(...fonts) : 16,
      has3d: true,
    };
  }

  resizeCanvas();
  current = make(0, 0);
  frag = testMode ? maxFrag(0) : 0;
  startRace(current, true);
  syncChrome();
  land(instant);
  if (!instant) {
    current.grow = 0;
    paint(current, 0, current.view.chart ? 0 : 1);
  }
  render();
  wake();

  g.__LIVE_DECK__ = {
    world: cleanWorld.id,
    theme: cleanWorld.themeId,
    get totalSlides() { return deck.slides.length; },
    get currentIndex() { return current.index; },
    get flightProgress() { return flight; },
    get flying() { return flight < 1; },
    /** True once the camera, the chart and its labels have all come to rest. */
    get settled() { return flight >= 1 && current.grow >= 1; },
    get transition() { return "fly"; },
    glideMs: GLIDE_MS,
    goTo,
    next,
    prev,
    measureSlide,
    measureRaceBars: () => current.view.chart?.race?.bars() ?? [],
    measureChart: () => {
      const geo = chartGeometry();
      return geo && { rect: geo.rect, plot: current.view.plot, minY: geo.minY, gridY: GRID_Y };
    },
    measureChartLabelOverlaps: (sel = ".cl-label") =>
      countOverlaps([...current.view.root.querySelectorAll<HTMLElement>(sel)].filter((n) => !n.hidden).map(rectOf)),
    cameraPose: () => ({ position: camera.position.toArray(), quaternion: camera.quaternion.toArray(), fov: camera.fov }),
    measureRendererStats: () => ({ drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, frames }),
    setFlightScrubPaused(p: boolean) {
      scrubbing = p;
      if (!p) wake();
    },
    scrubFlight(t: number) {
      if (!paths) return;
      applyFlight(Math.max(0, Math.min(1, t)));
      if (t >= 1) land(true);
      render();
    },
  };
}

void boot();
