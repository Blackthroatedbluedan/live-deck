import * as THREE from "three";

function relLuminance(c: THREE.Color): number {
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

/** Higher = more distinct from fairway green (0–1 scale). */
export function colorDistanceFromGrass(barColor: number, grassColor: number): number {
  const bar = new THREE.Color(barColor);
  const grass = new THREE.Color(grassColor);
  const dr = bar.r - grass.r;
  const dg = bar.g - grass.g;
  const db = bar.b - grass.b;
  const rgb = Math.sqrt(dr * dr + dg * dg + db * db);
  const lum = Math.abs(relLuminance(bar) - relLuminance(grass));
  const bh = { h: 0, s: 0, l: 0 };
  const gh = { h: 0, s: 0, l: 0 };
  bar.getHSL(bh);
  grass.getHSL(gh);
  let hueDiff = Math.abs((bh.h ?? 0) - (gh.h ?? 0));
  if (hueDiff > 0.5) hueDiff = 1 - hueDiff;
  return Math.max(rgb * 0.92, lum, hueDiff * 1.85);
}

const MIN_GRASS_SEPARATION = 0.14;

export function chartSeriesSeparateFromGrass(
  chartRoot: THREE.Object3D,
  grassColor: number,
): { ok: boolean; worst: number } {
  let worst = 1;
  chartRoot.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.userData.chartBar) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!(m instanceof THREE.MeshStandardMaterial)) continue;
      const c = m.emissiveIntensity > 0.05 ? m.emissive : m.color;
      const dist = colorDistanceFromGrass(c.getHex(), grassColor);
      worst = Math.min(worst, dist);
    }
  });
  return { ok: worst >= MIN_GRASS_SEPARATION, worst };
}

export const CHART_GRASS_SEPARATION_MIN = MIN_GRASS_SEPARATION;