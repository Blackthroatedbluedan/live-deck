/** Per-world colours for 3D charts (series, waterfall semantics, materials). */
export interface WorldChartPalette {
  /** Cyclic series colours (bars, pie, funnel, line, bar-race). */
  series: number[];
  /** Stage rim / accent when no series override. */
  accent?: number;
  materialStyle?: "emissive" | "matte";
  /** Thick white pie leader lines that start on top of each slice, for bright backgrounds. */
  boldPieLeaders?: boolean;
  /** Puts bar categories under the lowest bar and funnel labels outside the widest stage, and names all of six short line-chart steps. */
  clearLabels?: boolean;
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

/** Slate blue, brass, brick, cream and walnut, after the office tower's furnishings. */
export const OFFICE_CHART_PALETTE: WorldChartPalette = {
  series: [0x6a80a8, 0xdca43f, 0xc4583a, 0xeadbbd, 0x9c6a48],
  accent: 0xdca43f,
  materialStyle: "matte",
  boldPieLeaders: true,
  clearLabels: true,
  waterfall: {
    up: 0x6a80a8,
    down: 0xc4583a,
    subtotal: 0xa9744f,
    connector: 0xd8c7a6,
    close: 0xa9744f,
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