import * as THREE from "three";

export const CHART_COLORS = [
  0x6ee7ff, 0xa78bfa, 0xf472b6, 0x34d399, 0xfbbf24, 0xff6b6b, 0x818cf8, 0x22d3ee,
];

export function colorAt(i: number, override?: string, accent = 0x6ee7ff): number {
  if (override?.startsWith("#")) return Number.parseInt(override.slice(1), 16);
  if (override?.startsWith("0x")) return Number.parseInt(override.slice(2), 16);
  return CHART_COLORS[i % CHART_COLORS.length] ?? accent;
}

export function emissiveMat(color: number, intensity = 1.2): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: new THREE.Color(color),
    emissiveIntensity: intensity,
    metalness: 0.35,
    roughness: 0.42,
  });
}

export function easeOut(t: number): number {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
}