import type { Slide } from "../../schema/deck.js";
import { isChartSlide } from "../../schema/chart-slides.js";
import type { ChartHost } from "./chart-host.js";

/** Outgoing chart HUD + mesh: full until mid-flight, then fade out. */
export function departingChartAlpha(flightProgress: number): number {
  if (flightProgress >= 0.58) return 0;
  if (flightProgress <= 0.08) return 1;
  return 1 - (flightProgress - 0.08) / 0.5;
}

/** Incoming chart: mount appears early, opacity ramps before landing (no pop-in). */
export function incomingChartAlpha(flightProgress: number): number {
  if (flightProgress <= 0.12) return 0;
  if (flightProgress >= 0.78) return 1;
  return (flightProgress - 0.12) / 0.66;
}

/** HUD only: outgoing copy gone by 40% so titles never stack. */
export function departingHudAlpha(flightProgress: number): number {
  if (flightProgress >= 0.4) return 0;
  if (flightProgress <= 0.08) return 1;
  return 1 - (flightProgress - 0.08) / 0.32;
}

export function incomingHudAlpha(flightProgress: number): number {
  if (flightProgress <= 0.4) return 0;
  if (flightProgress >= 0.78) return 1;
  return (flightProgress - 0.4) / 0.38;
}

/** Long flights with a wide shot in the middle keep that shot free of text. */
export function wideShotHudProgress(flightProgress: number): number {
  if (flightProgress < 0.3) return (flightProgress / 0.3) * 0.4;
  if (flightProgress < 0.68) return 0.4;
  return 0.4 + ((flightProgress - 0.68) / 0.32) * 0.6;
}

export function chartHudAlpha(
  flightProgress: number,
  role: "departing" | "incoming",
): number {
  return role === "departing"
    ? departingHudAlpha(flightProgress)
    : incomingHudAlpha(flightProgress);
}

export interface ChartStopRef {
  accent?: number;
}

export interface ChartFlightSyncContext {
  slides: Slide[];
  stops: ChartStopRef[];
  hosts: ChartHost[];
  activeIndex: number;
  departingIndex: number;
  flying: boolean;
  flightProgress: number;
  testMode: boolean;
  reducedMotion: boolean;
  ensureChartBuilt: (index: number) => void;
  /** Still fading after a mid-flight navigation interrupt — do not release yet. */
  preserveHostIndices?: number[];
  /** Fades a chart's labels while the camera is too far away to read them (1 = full). */
  labelAlpha?: (index: number) => number;
}

/** Keep outgoing geometry through mid-flight; stage incoming before landing. */
export function syncChartHostsForFlight(ctx: ChartFlightSyncContext): void {
  const { hosts, slides, activeIndex, departingIndex, flying, flightProgress, testMode } =
    ctx;

  hosts.forEach((host, i) => {
    const slide = slides[i];
    if (!slide || !isChartSlide(slide)) {
      host.release();
      return;
    }

    if (i === activeIndex) {
      ctx.ensureChartBuilt(i);
      if (!flying || testMode) {
        host.setMountVisible(true);
        host.setFade(1);
        return;
      }
      const a = incomingChartAlpha(flightProgress);
      host.setMountVisible(a > 0.02);
      host.setFade(a, a * (ctx.labelAlpha?.(i) ?? 1));
      return;
    }

    if (flying && departingIndex >= 0 && i === departingIndex) {
      ctx.ensureChartBuilt(i);
      host.setMountVisible(true);
      const a = departingChartAlpha(flightProgress);
      host.setFade(a, a * (ctx.labelAlpha?.(i) ?? 1));
      return;
    }

    if (ctx.preserveHostIndices?.includes(i)) {
      return;
    }
    host.release();
  });
}

export function slideUsesChartHud(index: number, slides: Slide[]): boolean {
  const slide = slides[index];
  return Boolean(slide && isChartSlide(slide));
}

export interface ChartHudLayer {
  index: number;
  alpha: number;
}

/** HUD layers for crossfade (outgoing + incoming) during chart flights. */
export function chartHudLayers(
  activeIndex: number,
  departingIndex: number,
  flying: boolean,
  flightProgress: number,
  slides: Slide[],
  testMode: boolean,
): ChartHudLayer[] {
  if (!flying || testMode) {
    return slideUsesChartHud(activeIndex, slides)
      ? [{ index: activeIndex, alpha: 1 }]
      : [];
  }
  const activeChart = slideUsesChartHud(activeIndex, slides);
  const depChart =
    departingIndex >= 0 && slideUsesChartHud(departingIndex, slides);
  if (activeChart && depChart) {
    const layers: ChartHudLayer[] = [
      { index: departingIndex, alpha: departingHudAlpha(flightProgress) },
      { index: activeIndex, alpha: incomingHudAlpha(flightProgress) },
    ];
    return layers.filter((l) => l.alpha > 0.02);
  }
  if (activeChart) {
    return [{ index: activeIndex, alpha: incomingHudAlpha(flightProgress) }];
  }
  if (depChart) {
    return [{ index: departingIndex, alpha: departingHudAlpha(flightProgress) }];
  }
  return [];
}

export function chartHudVisible(layers: ChartHudLayer[]): boolean {
  return layers.some((l) => l.alpha > 0.02);
}