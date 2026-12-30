import * as THREE from "three";
import type { z } from "zod";
import type { barRaceChartSchema } from "../../schema/chart-slides.js";
import { colorAt, easeOut, emissiveMat } from "./theme.js";
import type { ChartBuildResult, LabelPlacement } from "./types.js";

type BarRaceSlide = z.infer<typeof barRaceChartSchema>;

const SLOT_H = 0.42;
const CHART_W = 4.2;
const RACE_TOP = 1.05;

interface BarSlot {
  label: string;
  color: number;
  mesh: THREE.Mesh;
  valueMesh: THREE.Mesh;
  display: number;
  targetY: number;
  currentY: number;
  rank: number;
}

export function buildBarRace(slide: BarRaceSlide, accent: number, testMode: boolean): ChartBuildResult {
  const root = new THREE.Group();
  const slots = new Map<string, BarSlot>();
  const labelParts: LabelPlacement[] = [];

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(CHART_W + 0.5, 2.8),
    new THREE.MeshStandardMaterial({ color: 0x060612, opacity: 0.6, transparent: true, roughness: 0.9 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.35;
  root.add(floor);

  const frames = slide.frames;
  const colorByLabel = new Map<string, number>();
  frames[0]!.entries.forEach((e, i) => colorByLabel.set(e.label, colorAt(i, e.color, accent)));

  function ensureSlot(label: string): BarSlot {
    let slot = slots.get(label);
    if (slot) return slot;
    const color = colorByLabel.get(label) ?? accent;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.02, SLOT_H * 0.82, 0.28), emissiveMat(color, 1.35));
    const val = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.08), emissiveMat(0xffffff, 0.9));
    val.position.set(CHART_W / 2 - 0.35, 0, 0.18);
    bar.add(val);
    bar.position.set(-CHART_W / 2, 0, 0);
    root.add(bar);
    slot = {
      label,
      color,
      mesh: bar,
      valueMesh: val,
      display: 0,
      targetY: 0,
      currentY: 0,
      rank: 0,
    };
    slots.set(label, slot);
    return slot;
  }

  const maxVal = () =>
    Math.max(...frames.flatMap((f) => f.entries.map((e) => e.value)), 1);

  function applyFrame(frameIndex: number) {
    const f0 = frames[Math.floor(frameIndex)]!;
    const f1 = frames[Math.min(Math.ceil(frameIndex), frames.length - 1)]!;
    const t = frameIndex - Math.floor(frameIndex);
    const map = new Map<string, number>();
    for (const e of f0.entries) map.set(e.label, e.value);
    for (const e of f1.entries) {
      const prev = map.get(e.label) ?? e.value;
      map.set(e.label, prev + (e.value - prev) * (f1 === f0 ? 0 : t));
    }
    const ranked = [...map.entries()].sort((a, b) => b[1] - a[1]);
    const max = maxVal();
    ranked.forEach(([label, value], rank) => {
      const slot = ensureSlot(label);
      slot.rank = rank;
      slot.display = value;
      slot.targetY = RACE_TOP - rank * SLOT_H;
      const w = Math.max(0.08, (value / max) * (CHART_W - 0.9));
      slot.mesh.scale.x = w;
      slot.mesh.position.x = -CHART_W / 2 + w / 2;
      valText(slot, value);
    });
    syncRaceLabels(ranked, f1.time, labelParts);
  }

  let startMs = 0;
  const duration = testMode || slide.autoplay === false ? 0 : slide.durationMs;
  applyFrame(frames.length - 1);

  const tick = (elapsedMs: number, arrival: number) => {
    const a = easeOut(arrival);
    if (duration <= 0) {
      applyFrame(frames.length - 1);
    } else {
      if (!startMs) startMs = elapsedMs;
      const prog = Math.min(1, (elapsedMs - startMs) / duration);
      const framePos = prog * (frames.length - 1);
      applyFrame(framePos);
    }
    for (const slot of slots.values()) {
      slot.currentY += (slot.targetY - slot.currentY) * 0.14;
      slot.mesh.position.y = -0.2 + slot.currentY * a;
      slot.mesh.scale.y = Math.max(0.01, a);
    }
    root.rotation.y = Math.sin(elapsedMs * 0.00028) * 0.06;
  };

  return {
    root,
    labels: labelParts,
    tick,
    dispose: () => {
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          if (!Array.isArray(o.material)) o.material.dispose();
        }
      });
    },
  };
}

function valText(slot: BarSlot, value: number) {
  slot.valueMesh.scale.x = 1 + Math.log10(Math.max(value, 1)) * 0.05;
}

function syncRaceLabels(ranked: [string, number][], timeLabel: string, out: LabelPlacement[]) {
  out.length = 0;
  const rows = ranked.slice(0, 5);
  const ySpan = rows.length <= 1 ? 0 : 0.62 / (rows.length - 1);
  rows.forEach(([label, value], i) => {
    const y = 0.16 + i * ySpan;
    out.push({
      id: `race-name-${i}`,
      text: label,
      x: 0.1,
      y,
      role: "category",
      priority: 8,
    });
    out.push({
      id: `race-val-${i}`,
      text: String(Math.round(value)),
      x: 0.88,
      y,
      role: "value",
      priority: 8,
    });
  });
  out.push({ id: "race-time", text: timeLabel, x: 0.42, y: 0.08, role: "title", priority: 10 });
}