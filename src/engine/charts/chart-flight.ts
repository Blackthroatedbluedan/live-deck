import type { Slide } from "../../schema/deck.js";
import { isChartSlide } from "../../schema/chart-slides.js";
import type { ChartHost } from "./chart-host.js";

/** Outgoing chart HUD + mesh: full until mid-flight, then fade out. */
export function departingChartAlpha(flightProgress: number): number {
  if (flightProgress >= 0.42) return 0;
  if (flightProgress <= 0.08) return 1;
  return 1 - (flightProgress - 0.08) / 0.34;
}

/** Incoming chart: mount appears early, opacity ramps before landing (no pop-in). */
export function incomingChartAlpha(flightProgress: number): number {
  if (flightProgress <= 0.12) return 0;
  if (flightProgress >= 0.78) return 1;
  return (flightProgress - 0.12) / 0.66;
}

export function chartHudAlpha(
  flightProgress: number,
  role: "departing" | "incoming",
): number {
  return role === "departing"
    ? departingChartAlpha(flightProgress)
    : incomingChartAlpha(flightProgress);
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
      host.setFade(a);
      return;
    }

    if (flying && departingIndex >= 0 && i === departingIndex) {
      ctx.ensureChartBuilt(i);
      host.setMountVisible(true);
      host.setFade(departingChartAlpha(flightProgress));
      return;
    }

    host.release();
  });
}

export function slideUsesChartHud(index: number, slides: Slide[]): boolean {
  const slide = slides[index];
  return Boolean(slide && isChartSlide(slide));
}

/** Which slide's chart HUD title block to paint during a chart↔chart flight. */
export function chartHudSourceIndex(
  activeIndex: number,
  departingIndex: number,
  flying: boolean,
  flightProgress: number,
  slides: Slide[],
  testMode: boolean,
): { index: number; alpha: number } | null {
  if (!flying || testMode) {
    return slideUsesChartHud(activeIndex, slides)
      ? { index: activeIndex, alpha: 1 }
      : null;
  }
  const activeChart = slideUsesChartHud(activeIndex, slides);
  const depChart =
    departingIndex >= 0 && slideUsesChartHud(departingIndex, slides);
  if (activeChart && depChart) {
    const inA = incomingChartAlpha(flightProgress);
    const outA = departingChartAlpha(flightProgress);
    if (outA >= inA && outA > 0.04) {
      return { index: departingIndex, alpha: outA };
    }
    return { index: activeIndex, alpha: Math.max(inA, 0.04) };
  }
  if (activeChart) {
    return { index: activeIndex, alpha: incomingChartAlpha(flightProgress) };
  }
  if (depChart) {
    return { index: departingIndex, alpha: departingChartAlpha(flightProgress) };
  }
  return null;
}