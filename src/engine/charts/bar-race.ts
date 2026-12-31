import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { z } from "zod";
import type { barRaceChartSchema } from "../../schema/chart-slides.js";
import { colorAt, easeOut } from "./theme.js";
import type { ChartBuildOptions, ChartBuildResult } from "./types.js";
import {
  CHART_FLOOR_Y,
  CHART_PLOT_H,
  CHART_W,
  make3dLabel,
  makeBarMesh,
} from "./chart-scene.js";
import type { CardSpec } from "./chart-card-space.js";
import {
  addCardLights,
  cardBoundsBox,
  chartCardContentRoot,
  countCardDataLabels,
  createChartCardRoot,
  centerPlotContentVertically,
  clampLegacyPlotToPlotBand,
  fitLegacyPlotIntoCard,
  stampCardLabelFonts,
} from "./chart-card-shell.js";

type BarRaceSlide = z.infer<typeof barRaceChartSchema>;

const RACE_PLOT_H = CHART_PLOT_H * 0.88;
const RACE_BASE_Y = CHART_FLOOR_Y + 0.08;
/** Left edge of every bar — common baseline at stage left. */
const LEFT_BASE = -CHART_W / 2 + 0.06;
const TRACK_W = CHART_W - 0.12;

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

function tagLargeLabel(el: HTMLElement | undefined) {
  if (el) el.classList.add("chart-3d-label-lg");
}

export function buildBarRace(
  slide: BarRaceSlide,
  accent: number,
  testMode: boolean,
  spec: CardSpec,
  viewport: ChartBuildOptions,
): ChartBuildResult {
  const cardRoot = createChartCardRoot(spec, accent);
  addCardLights(cardRoot);
  const content = chartCardContentRoot(cardRoot);
  const root = new THREE.Group();
  const slots = new Map<string, BarSlot>();

  const frames = slide.frames;
  const labelSet = new Set<string>();
  frames.forEach((f) => f.entries.forEach((e) => labelSet.add(e.label)));
  const orderedLabels = [...labelSet].sort((a, b) => a.localeCompare(b));
  const raceRows = Math.max(orderedLabels.length, 1);
  const slotH = RACE_PLOT_H / raceRows;
  const slotIndexByLabel = new Map(orderedLabels.map((l, i) => [l, i]));
  const colorByLabel = new Map<string, number>();
  frames[0]!.entries.forEach((e, i) => colorByLabel.set(e.label, colorAt(i, e.color, accent)));

  const raceState = { period: frames[0]!.time, progress: 0 };
  const barDepth = 0.72;
  const barH = slotH * 0.86;

  function fixedSlotY(label: string): number {
    const idx = slotIndexByLabel.get(label) ?? 0;
    return RACE_BASE_Y + (raceRows - 1 - idx) * slotH + slotH / 2;
  }

  function ensureSlot(label: string): BarSlot {
    let slot = slots.get(label);
    if (slot) return slot;
    const color = colorByLabel.get(label) ?? accent;
    const bar = makeBarMesh(0.4, barH, barDepth, color);
    const y0 = fixedSlotY(label);
    bar.position.set(LEFT_BASE + 0.2, y0, 0);
    root.add(bar);
    const nameLabel = make3dLabel(label, "category", 11);
    tagLargeLabel(nameLabel.element);
    nameLabel.center.set(0, 0.5);
    nameLabel.position.set(0.42, 0, barDepth / 2 + 0.06);
    bar.add(nameLabel);
    const valueLabel = make3dLabel("0", "value", 11);
    tagLargeLabel(valueLabel.element);
    valueLabel.center.set(1, 0.5);
    valueLabel.position.set(0, 0, barDepth / 2 + 0.06);
    bar.add(valueLabel);
    slot = {
      label,
      color,
      mesh: bar,
      nameLabel,
      valueLabel,
      display: 0,
      targetY: y0,
      currentY: y0,
    };
    slots.set(label, slot);
    return slot;
  }

  for (const label of orderedLabels) ensureSlot(label);

  const maxVal = () => Math.max(...frames.flatMap((f) => f.entries.map((e) => e.value)), 1);

  function layoutSlot(slot: BarSlot, value: number) {
    const max = maxVal();
    const w = Math.max(0.65, (value / max) * TRACK_W);
    slot.mesh.geometry.dispose();
    slot.mesh.geometry = new THREE.BoxGeometry(w, barH, barDepth);
    slot.mesh.position.x = LEFT_BASE + w / 2;
    slot.nameLabel.position.set(Math.min(w * 0.22, 0.85), 0, barDepth / 2 + 0.06);
    slot.valueLabel.position.set(w / 2 - 0.28, 0, barDepth / 2 + 0.06);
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
    const ranked = [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    ranked.forEach(([label, value], rank) => {
      const slot = ensureSlot(label);
      slot.display = value;
      slot.targetY = RACE_BASE_Y + (raceRows - 1 - rank) * slotH + slotH / 2;
      layoutSlot(slot, value);
      slot.mesh.visible = true;
    });
    for (const slot of slots.values()) {
      const inFrame = map.has(slot.label);
      slot.mesh.visible = inFrame;
      if (!inFrame) {
        slot.mesh.position.y = fixedSlotY(slot.label);
        slot.currentY = slot.mesh.position.y;
      }
    }
  }

  function syncRaceBarYs() {
    for (const slot of slots.values()) {
      slot.currentY = slot.targetY;
      slot.mesh.position.y = slot.targetY;
    }
  }

  let startMs = 0;
  const duration = testMode || slide.autoplay === false ? 0 : slide.durationMs;
  applyFrame(frames.length - 1);
  syncRaceBarYs();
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

  const RACE_HOLD_MS = 1800;

  const tick = (elapsedMs: number, arrival: number) => {
    const a = easeOut(arrival);
    if (duration <= 0 || elapsedMs >= LAYOUT_SNAP_MS) {
      snapToFinalFrame(a >= 1 ? 1 : a);
      return;
    }
    if (elapsedMs < RACE_HOLD_MS) {
      snapToFinalFrame(a);
      return;
    }
    if (!startMs) startMs = RACE_HOLD_MS;
    const prog = Math.min(1, (elapsedMs - startMs) / duration);
    applyFrame(prog * (frames.length - 1));
    for (const slot of slots.values()) {
      slot.currentY += (slot.targetY - slot.currentY) * 0.16;
      slot.mesh.position.y = slot.currentY * a + (1 - a) * slot.mesh.position.y;
      slot.mesh.scale.y = Math.max(0.01, a);
    }
  };

  fitLegacyPlotIntoCard(content, root, spec, "bar-race");
  if (spec.portrait) {
    clampLegacyPlotToPlotBand(content, root, spec);
  } else {
    centerPlotContentVertically(content, spec);
  }
  stampCardLabelFonts(cardRoot, spec, viewport);

  return {
    root: cardRoot,
    cardSpec: spec,
    expectedDataLabelCount: countCardDataLabels(cardRoot),
    labels: [],
    tick,
    getBounds: () => cardBoundsBox(cardRoot),
    getRaceState: () => ({ ...raceState }),
    dispose: () => {
      cardRoot.traverse((o) => {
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