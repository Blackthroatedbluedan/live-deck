import * as THREE from "three";
import {
  type WorldChartPalette,
  DEFAULT_CHART_PALETTE,
  resolveChartPalette,
} from "./chart-palette.js";

/** @deprecated Use DEFAULT_CHART_PALETTE.series */
export const CHART_COLORS = DEFAULT_CHART_PALETTE.series;

export function colorAt(
  i: number,
  override: string | undefined,
  accent: number,
  palette?: WorldChartPalette,
): number {
  if (override?.startsWith("#")) return Number.parseInt(override.slice(1), 16);
  if (override?.startsWith("0x")) return Number.parseInt(override.slice(2), 16);
  const p = resolveChartPalette(palette);
  return p.series[i % p.series.length] ?? accent;
}

export function emissiveMat(color: number, intensity = 1.35): THREE.MeshStandardMaterial {
  const c = new THREE.Color(color);
  return new THREE.MeshStandardMaterial({
    color: c,
    emissive: c.clone(),
    emissiveIntensity: intensity,
    metalness: 0.12,
    roughness: 0.46,
    flatShading: false,
  });
}

export function matteMat(color: number): THREE.MeshStandardMaterial {
  const c = new THREE.Color(color);
  return new THREE.MeshStandardMaterial({
    color: c,
    roughness: 0.74,
    metalness: 0.06,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
    flatShading: false,
  });
}

export function chartSolidMaterial(
  color: number,
  palette?: WorldChartPalette,
  emissiveIntensity = 1.15,
): THREE.MeshStandardMaterial {
  const style = resolveChartPalette(palette).materialStyle ?? "emissive";
  return style === "matte" ? matteMat(color) : emissiveMat(color, emissiveIntensity);
}

export function easeOut(t: number): number {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
}