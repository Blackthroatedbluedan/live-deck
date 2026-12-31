import * as THREE from "three";

/** Saturated fills — blue, orange, teal, slate, gold, magenta (readable on black). */
export const CHART_COLORS = [
  0x3b9dff, 0xff8c42, 0x2ee6c5, 0x8fa3bf, 0xffd54a, 0xe879f9, 0x5b8def, 0xf97316,
];

export function colorToCssHex(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}

export function colorAt(i: number, override?: string, accent = 0x6ee7ff): number {
  if (override?.startsWith("#")) return Number.parseInt(override.slice(1), 16);
  if (override?.startsWith("0x")) return Number.parseInt(override.slice(2), 16);
  return CHART_COLORS[i % CHART_COLORS.length] ?? accent;
}

export function emissiveMat(color: number, intensity = 1.35): THREE.MeshStandardMaterial {
  const c = new THREE.Color(color);
  return new THREE.MeshStandardMaterial({
    color: c,
    emissive: c.clone(),
    emissiveIntensity: intensity,
    metalness: 0.18,
    roughness: 0.32,
  });
}

export function easeOut(t: number): number {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
}