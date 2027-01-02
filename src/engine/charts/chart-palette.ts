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
  /** Slightly brighter bar tops for studio/matte decks. */
  studioBars?: boolean;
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

/** Calm studio boardroom — matte extruded bars on a navy grid (no neon). */
export const CLEAN_STUDIO_CHART_PALETTE: WorldChartPalette = {
  series: [
    0x3b6fe0, 0x8c9bb5, 0xe8742c, 0x4fb3e8, 0xf0b429, 0x3bae8c, 0xc9785c, 0x8b6fe0,
  ],
  accent: 0x3b6fe0,
  materialStyle: "matte",
  studioBars: true,
  waterfall: {
    up: 0x3b6fe0,
    down: 0xe8742c,
    subtotal: 0x1e3566,
    connector: 0x8c9bb5,
    close: 0x3b6fe0,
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