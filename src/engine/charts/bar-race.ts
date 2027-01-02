import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { z } from "zod";
import type { barRaceChartSchema } from "../../schema/chart-slides.js";
import type { WorldChartPalette } from "./chart-palette.js";
import { chartMeshPaletteOpts, resolveChartPalette } from "./chart-palette.js";
import { colorAt, easeOut } from "./theme.js";
import type { ChartBuildResult } from "./types.js";
import {
  CHART_FLOOR_Y,
  CHART_PLOT_H,
  CHART_W,
  createChartStage,
  make3dLabel,
  makeBarMesh,
} from "./chart-scene.js";

type BarRaceSlide = z.infer<typeof barRaceChartSchema>;

const RACE_ROWS = 5;
/** How fast a bar glides to its new row, per second. */
const ROW_GLIDE = 10.5;
const RACE_PLOT_H = CHART_PLOT_H * 0.78;
const SLOT_H = RACE_PLOT_H / RACE_ROWS;
const RACE_BASE_Y = CHART_FLOOR_Y + 0.12;
/** The mount faces the camera, so chart +x is screen left and bars grow toward -x. */
const BASELINE_X = CHART_W / 2 - 0.38;
const TRACK_W = CHART_W - 0.85;
/** On the face toward the camera, so perspective does not shift labels off the bar. */
const LABEL_Z = -0.2;
/** Shorter bars have no room for the name and the value, so the value sits past the end. */
const MIN_W_FOR_INNER_VALUE = 2.6;

interface BarSlot {
  label: string;
  color: number;
  mesh: THREE.Mesh;
  nameLabel: CSS2DObject;
  valueLabel: CSS2DObject;
  display: number;
  targetY: number;
  currentY: number;
}

export function buildBarRace(
  slide: BarRaceSlide,
  accent: number,
  testMode: boolean,
  viewport?: { width: number; height: number },
  palette?: WorldChartPalette,
): ChartBuildResult {
  const chartPal = resolveChartPalette(palette);
  const meshPal = chartMeshPaletteOpts(palette);
  const narrow = (viewport?.width ?? 1440) < 420;
  const root = new THREE.Group();
  root.position.y = -0.55;
  root.add(createChartStage(accent));
  const slots = new Map<string, BarSlot>();

  const frames = slide.frames;
  const colorByLabel = new Map<string, number>();
  frames[0]!.entries.forEach((e, i) =>
    colorByLabel.set(e.label, colorAt(i, e.color, accent, chartPal)),
  );

  const raceState = { period: frames[0]!.time, progress: 0 };
  const barDepth = 0.4;
  const barH = SLOT_H * 0.76;

  function ensureSlot(label: string): BarSlot {
    let slot = slots.get(label);
    if (slot) return slot;
    const color = colorByLabel.get(label) ?? accent;
    const bar = makeBarMesh(0.4, barH, barDepth, color, meshPal);
    bar.userData.raceBar = label;
    bar.position.set(BASELINE_X - 0.2, RACE_BASE_Y + SLOT_H / 2, 0);
    root.add(bar);
    const nameLabel = make3dLabel(label, "category", 9);
    bar.add(nameLabel);
    const valueLabel = make3dLabel("0", "value", 9);
    bar.add(valueLabel);
    slot = {
      label,
      color,
      mesh: bar,
      nameLabel,
      valueLabel,
      display: 0,
      targetY: 0,
      currentY: 0,
    };
    slots.set(label, slot);
    return slot;
  }

  const maxVal = () => Math.max(...frames.flatMap((f) => f.entries.map((e) => e.value)), 1);

  function layoutSlot(slot: BarSlot, value: number) {
    const max = maxVal();
    const w = Math.max(0.55, (value / max) * TRACK_W);
    slot.mesh.geometry.dispose();
    slot.mesh.geometry = new THREE.BoxGeometry(w, barH, barDepth);
    slot.mesh.position.x = BASELINE_X - w / 2;
    slot.nameLabel.center.set(0, 0.5);
    slot.nameLabel.position.set(w / 2 - 0.16, 0, LABEL_Z);
    const valueOutside = narrow || w < MIN_W_FOR_INNER_VALUE;
    slot.valueLabel.center.set(valueOutside ? 0 : 1, 0.5);
    slot.valueLabel.position.set(-w / 2 + (valueOutside ? -0.1 : 0.16), 0, LABEL_Z);
    const el = slot.valueLabel.element;
    if (el) el.textContent = String(Math.round(value));
  }

  function applyFrame(frameIndex: number) {
    const f0 = frames[Math.floor(frameIndex)]!;
    const f1 = frames[Math.min(Math.ceil(frameIndex), frames.length - 1)]!;
    const t = frameIndex - Math.floor(frameIndex);
    raceState.period = t > 0.5 ? f1.time : f0.time;
    raceState.progress = frameIndex / Math.max(frames.length - 1, 1);
    const map = new Map<string, number>();
    for (const e of f0.entries) map.set(e.label, e.value);
    for (const e of f1.entries) {
      const prev = map.get(e.label) ?? e.value;
      map.set(e.label, prev + (e.value - prev) * (f1 === f0 ? 0 : t));
    }
    const ranked = [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, RACE_ROWS);
    ranked.forEach(([label, value], rank) => {
      const slot = ensureSlot(label);
      slot.display = value;
      slot.targetY = RACE_BASE_Y + (RACE_ROWS - 1 - rank) * SLOT_H + SLOT_H / 2;
      layoutSlot(slot, value);
      slot.mesh.visible = true;
    });
    for (const slot of slots.values()) {
      if (!ranked.find(([l]) => l === slot.label)) slot.mesh.visible = false;
    }
  }

  let startMs = 0;
  let lastMs = 0;
  const duration = testMode || slide.autoplay === false ? 0 : slide.durationMs;
  applyFrame(frames.length - 1);
  raceState.progress = 1;
  raceState.period = frames[frames.length - 1]!.time;

  const LAYOUT_SNAP_MS = 900_000;

  const snapToFinalFrame = (scale: number) => {
    applyFrame(frames.length - 1);
    for (const slot of slots.values()) {
      slot.currentY = slot.targetY;
      slot.mesh.position.y = slot.targetY;
      slot.mesh.scale.y = Math.max(0.01, scale);
    }
  };

  const tick = (elapsedMs: number, arrival: number) => {
    const a = easeOut(arrival);
    if (duration <= 0 || elapsedMs >= LAYOUT_SNAP_MS) {
      snapToFinalFrame(a >= 1 ? 1 : a);
      return;
    }
    if (!startMs || elapsedMs < startMs) startMs = lastMs = elapsedMs;
    const glide = 1 - Math.exp((-ROW_GLIDE * (elapsedMs - lastMs)) / 1000);
    lastMs = elapsedMs;
    const prog = Math.min(1, (elapsedMs - startMs) / duration);
    applyFrame(prog * (frames.length - 1));
    for (const slot of slots.values()) {
      slot.currentY += (slot.targetY - slot.currentY) * glide;
      slot.mesh.position.y = slot.currentY * a + (1 - a) * slot.mesh.position.y;
      slot.mesh.scale.y = Math.max(0.01, a);
    }
  };

  return {
    root,
    labels: [],
    tick,
    getBounds: () => new THREE.Box3().setFromObject(root),
    getRaceState: () => ({ ...raceState }),
    dispose: () => {
      root.traverse((o) => {
        if (o instanceof CSS2DObject) {
          o.element.remove();
          return;
        }
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          if (!Array.isArray(o.material)) o.material.dispose();
        }
      });
    },
  };
}