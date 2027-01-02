import type { Deck, Slide } from "../schema/deck.js";

export type TransitionKind = "warp" | "fly";

export const WARP_DURATION_MS = 1000;

/** Transition used when navigating from `fromIndex` to `toIndex`. */
export function resolveTransition(
  deck: Deck,
  fromIndex: number,
  toIndex: number,
  opts?: { forceFly?: boolean },
): TransitionKind {
  const target = deck.slides[toIndex] as Slide | undefined;
  if (opts?.forceFly) return "fly";
  if (target && "transition" in target && target.transition) {
    return target.transition;
  }
  const gap = Math.abs(toIndex - fromIndex);
  if (gap > 1) return "warp";
  if (target?.type === "section") return "warp";
  return "fly";
}

/** Normalized warp phase envelopes (0–1 each). */
export function warpIntensity(progress: number): {
  streak: number;
  fovBoost: number;
  bloomFlash: number;
  engage: number;
} {
  const p = Math.max(0, Math.min(1, progress));
  const engage = Math.min(1, p / 0.12);
  const cruise = p >= 0.1 && p <= 0.82 ? 1 : 0;
  const streak = engage * cruise * (1 - Math.max(0, (p - 0.78) / 0.22));
  const fovBoost = Math.sin(Math.min(p / 0.9, 1) * Math.PI) * 22;
  const bloomFlash = p > 0.78 ? Math.pow((p - 0.78) / 0.22, 1.5) : 0;
  return { streak, fovBoost, bloomFlash, engage };
}