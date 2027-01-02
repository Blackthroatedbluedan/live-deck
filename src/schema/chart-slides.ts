import { z } from "zod";

const chartBase = {
  id: z.string().optional(),
  notes: z.string().optional(),
  fragment: z.boolean().optional(),
  transition: z.enum(["warp", "fly"]).optional(),
  title: z.string().optional(),
  subtitle: z.string().optional(),
  caption: z.string().optional().describe("Small muted line under the subtitle. Shown in the clean world."),
  headline: z
    .union([z.string(), z.number()])
    .optional()
    .describe("Big number above the title in the clean world. Defaults to a figure derived from the data (sums only for count or currency units); an empty string promotes the title instead."),
  panel: z
    .union([
      z.literal(false),
      z.object({
        title: z.string().optional(),
        headers: z.array(z.string()).min(1).optional(),
        rows: z.array(z.array(z.union([z.string(), z.number()]))).min(1).optional(),
      }),
    ])
    .optional()
    .describe("Side table in the clean world. Omit for the default (bar charts and vertical bar races only), pass false to hide it, or give a title and optionally your own headers and rows."),
};

const unitField = z
  .string()
  .optional()
  .describe('Unit of the values in the clean world, such as "count", "currency", "USD", "orders", "percent" or "average". Values are summed for the default headline and totals only when the unit is a count or a currency. When omitted, the unit is inferred from the title, subtitle, caption and labels.');

const seriesPointSchema = z.object({
  label: z.string(),
  value: z.number(),
  color: z.string().optional(),
});

export const tableChartSchema = z.object({
  ...chartBase,
  type: z.literal("table"),
  headers: z.array(z.string()).min(1),
  rows: z.array(z.array(z.union([z.string(), z.number()]))).min(1),
});

export const timelineChartSchema = z.object({
  ...chartBase,
  type: z.literal("timeline"),
  events: z
    .array(
      z.object({
        label: z.string(),
        detail: z.string().optional(),
        year: z.union([z.string(), z.number()]).optional(),
      }),
    )
    .min(2),
});

export const processChartSchema = z.object({
  ...chartBase,
  type: z.literal("process"),
  steps: z
    .array(
      z.object({
        title: z.string(),
        detail: z.string().optional(),
      }),
    )
    .min(2),
});

export const comparisonChartSchema = z.object({
  ...chartBase,
  type: z.literal("comparison"),
  items: z
    .array(
      z.object({
        label: z.string(),
        value: z.number(),
        note: z.string().optional(),
      }),
    )
    .min(2),
});

export const barChartSchema = z.object({
  ...chartBase,
  type: z.literal("bar"),
  variant: z.enum(["grouped", "stacked"]).default("grouped"),
  unit: unitField,
  categories: z.array(z.string()).min(1),
  series: z
    .array(
      z.object({
        name: z.string(),
        values: z.array(z.number()),
        color: z.string().optional(),
      }),
    )
    .min(1),
  yLabel: z.string().optional(),
  xLabel: z.string().optional(),
});

export const lineAreaChartSchema = z.object({
  ...chartBase,
  type: z.literal("line-area"),
  labels: z.array(z.string()).min(2),
  series: z
    .array(
      z.object({
        name: z.string(),
        values: z.array(z.number()),
        color: z.string().optional(),
      }),
    )
    .min(1),
  fill: z.boolean().default(true),
});

export const pieChartSchema = z.object({
  ...chartBase,
  type: z.literal("pie"),
  donut: z.boolean().default(false),
  unit: unitField,
  slices: z.array(seriesPointSchema).min(2),
});

export const waterfallChartSchema = z.object({
  ...chartBase,
  type: z.literal("waterfall"),
  steps: z
    .array(
      z.object({
        label: z.string(),
        value: z.number(),
        subtotal: z.boolean().optional(),
      }),
    )
    .min(2),
});

export const scatterChartSchema = z.object({
  ...chartBase,
  type: z.literal("scatter"),
  points: z
    .array(
      z.object({
        x: z.number(),
        y: z.number(),
        z: z.number().optional(),
        label: z.string().optional(),
      }),
    )
    .min(3),
  xLabel: z.string().optional(),
  yLabel: z.string().optional(),
});

export const funnelChartSchema = z.object({
  ...chartBase,
  type: z.literal("funnel"),
  stages: z.array(seriesPointSchema).min(2),
});

export const gaugeChartSchema = z.object({
  ...chartBase,
  type: z.literal("gauge"),
  value: z.number(),
  min: z.number().default(0),
  max: z.number().default(100),
  unit: z.string().optional(),
  label: z.string().optional(),
});

const raceFrameSchema = z.object({
  time: z.string(),
  entries: z.array(seriesPointSchema).min(2),
});

export const barRaceChartSchema = z.object({
  ...chartBase,
  type: z.literal("bar-race"),
  frames: z.array(raceFrameSchema).min(2),
  orientation: z
    .enum(["vertical", "horizontal"])
    .optional()
    .describe('Bar direction in the clean world. Defaults to "vertical" columns with a running-total table; "horizontal" gives ranked rows.'),
  unit: unitField,
  /** Playback duration for full race when not in test mode. */
  durationMs: z.number().min(2000).default(14000),
  /** Test / reduced-motion: freeze on last frame. */
  autoplay: z.boolean().default(true),
});

export const chartSlideSchemas = [
  tableChartSchema,
  timelineChartSchema,
  processChartSchema,
  comparisonChartSchema,
  barChartSchema,
  lineAreaChartSchema,
  pieChartSchema,
  waterfallChartSchema,
  scatterChartSchema,
  funnelChartSchema,
  gaugeChartSchema,
  barRaceChartSchema,
] as const;

export type ChartSlide = z.infer<(typeof chartSlideSchemas)[number]>;

export function isChartSlide(slide: { type: string }): slide is ChartSlide {
  return [
    "table",
    "timeline",
    "process",
    "comparison",
    "bar",
    "line-area",
    "pie",
    "waterfall",
    "scatter",
    "funnel",
    "gauge",
    "bar-race",
  ].includes(slide.type);
}