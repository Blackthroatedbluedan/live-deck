/** Street grid around the tower. The tower plot is the block at (0, 0); the park lies in front of it. */
export const GROUND_Y = -0.42;
export const KERB = 0.16;
export const STREET = 15;
export const BLOCK_W = 62;
export const BLOCK_D = 50;
const PITCH_X = BLOCK_W + STREET;
const PITCH_Z = BLOCK_D + STREET;
/** Centre of block (0, 0), which holds the tower at z = 0..-14. */
const ORIGIN_Z = -5;

export interface Block {
  column: number;
  row: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export function blockAt(column: number, row: number): Block {
  const cx = column * PITCH_X;
  const cz = ORIGIN_Z - row * PITCH_Z;
  return { column, row, x0: cx - BLOCK_W / 2, x1: cx + BLOCK_W / 2, z0: cz - BLOCK_D / 2, z1: cz + BLOCK_D / 2 };
}

/** Blocks in front of the tower that stay low, so the wide shots see all of it. */
export function isPark(column: number, row: number): boolean {
  return row < 0 && row >= -2 && Math.abs(column) <= 1;
}

export const GRID = { columns: 4, back: 5, front: 3 };

export function streetCentresX(): number[] {
  return Array.from({ length: GRID.columns * 2 + 2 }, (_, i) => (i - GRID.columns - 0.5) * PITCH_X);
}

export function streetCentresZ(): number[] {
  return Array.from({ length: GRID.back + GRID.front + 2 }, (_, i) => ORIGIN_Z + (GRID.front + 0.5 - i) * PITCH_Z);
}

/** Splits instances into what lies before and behind the cut, so an indoor camera skips everything at its back. */
export function splitAtCut<T extends { z: number }>(items: readonly T[]): T[][] {
  return [items.filter((item) => item.z > 4), items.filter((item) => item.z <= 4)].filter((part) => part.length > 0);
}

interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** What stands on the tower plot, mirrored on both sides of the plaza axis. */
const mirrored = (rects: readonly Rect[]): Rect[] => rects.flatMap((r) => [r, { x0: -r.x1, z0: r.z0, x1: -r.x0, z1: r.z1 }]);
export const POOLS = mirrored([{ x0: 13.2, z0: -12, x1: 20.2, z1: 4 }]);
export const PLANTERS = mirrored([
  { x0: 12.6, z0: 7.6, x1: 21.4, z1: 9.4 },
  { x0: 12.6, z0: 13.4, x1: 21.4, z1: 15.2 },
  { x0: 13.2, z0: -16.6, x1: 20.2, z1: -15 },
]);
export const PLANTER_HEIGHT = 0.62;

/** The tower, and the strip in front of it where the camera looks into the lobby. */
const TOWER_AND_VIEW: Rect = { x0: -11, z0: -14, x1: 11, z1: 10 };

export function onPlazaFloor(x: number, z: number, margin: number): boolean {
  const clear = (r: Rect) => x < r.x0 - margin || x > r.x1 + margin || z < r.z0 - margin || z > r.z1 + margin;
  return [...POOLS, ...PLANTERS, TOWER_AND_VIEW].every(clear);
}
