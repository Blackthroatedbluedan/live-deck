/** Per-world colours for 3D charts (series, waterfall semantics, materials). */
export interface WorldChartPalette {
  /** Cyclic series colours (bars, pie, funnel, line, bar-race). */
  series: number[];
  /** Stage rim / accent when no series override. */
  accent?: number;
  materialStyle?: "emissive" | "matte";
  /** Thick white pie leader lines that start on top of each slice, for bright backgrounds. */
  boldPieLeaders?: boolean;
  waterfall?: {
    up: number;
    down: number;
    subtotal: number;
    connector?: number;
    close?: number;
  };
  /** Fairway / chart-pad green — used for contrast QA on bright worlds. */
  grassBackground?: number;
}

/** Dark-space default (neon emissive fills on black stage). */
export const DEFAULT_CHART_PALETTE: WorldChartPalette = {
  series: [
    0x3b9dff, 0xff8c42, 0x2ee6c5, 0x8fa3bf, 0xffd54a, 0xe879f9, 0x5b8def, 0xf97316,
  ],
  accent: 0x6ee7ff,
  materialStyle: "emissive",
  waterfall: {
    up: 0x34d399,
    down: 0xff5c6a,
    subtotal: 0x3b9dff,
    connector: 0x94a3b8,
    close: 0xffd54a,
  },
};

/** Bright factory line — safety yellow, steel blue, signal orange (no teal/cyan). */
export const ASSEMBLY_LINE_CHART_PALETTE: WorldChartPalette = {
  series: [0xffcc00, 0x3d5a80, 0xf28c28, 0x4a4e57, 0xf4f1ea],
  accent: 0x3d5a80,
  materialStyle: "matte",
  boldPieLeaders: true,
  grassBackground: 0xdce0e6,
  waterfall: {
    up: 0x3d5a80,
    down: 0xf28c28,
    subtotal: 0x4a4e57,
    connector: 0xf4f1ea,
    close: 0x4a4e57,
  },
};

/** Sunny coastal links — satin chart objects on bright fairways. */
export const COASTAL_LINKS_CHART_PALETTE: WorldChartPalette = {
  series: [0x1e88e5, 0x4dd0e1, 0xf2c14e, 0xe53935, 0xf5f1e6],
  accent: 0x1e88e5,
  materialStyle: "matte",
  boldPieLeaders: true,
  grassBackground: 0x5ec878,
  waterfall: {
    up: 0x1e88e5,
    down: 0xe53935,
    subtotal: 0x1a3a6b,
    connector: 0x4dd0e1,
    close: 0x1a3a6b,
  },
};

export function resolveChartPalette(palette?: WorldChartPalette): WorldChartPalette {
  if (!palette) return DEFAULT_CHART_PALETTE;
  const wf = { ...DEFAULT_CHART_PALETTE.waterfall!, ...palette.waterfall };
  return {
    ...DEFAULT_CHART_PALETTE,
    ...palette,
    waterfall: wf,
    series: palette.series.length ? palette.series : DEFAULT_CHART_PALETTE.series,
  };
}

/** Mesh material opts — only coastal/matte worlds; dark-space keeps emissive defaults. */
export function chartMeshPaletteOpts(
  palette?: WorldChartPalette,
): { palette: WorldChartPalette } | undefined {
  if (palette?.materialStyle !== "matte") return undefined;
  return { palette: resolveChartPalette(palette) };
}