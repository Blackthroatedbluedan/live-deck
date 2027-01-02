import { z } from "zod";
import {
  barChartSchema,
  barRaceChartSchema,
  comparisonChartSchema,
  funnelChartSchema,
  gaugeChartSchema,
  lineAreaChartSchema,
  pieChartSchema,
  processChartSchema,
  scatterChartSchema,
  tableChartSchema,
  timelineChartSchema,
  waterfallChartSchema,
} from "./chart-slides.js";

/** Inline link — also used later for 3D object hotspots. */
export const linkSchema = z.object({
  text: z.string(),
  href: z.string().url().or(z.string().regex(/^\/[a-zA-Z0-9/_-]*$/)),
});

export const richTextSchema = z.union([
  z.string(),
  z.array(
    z.union([
      z.string(),
      z.object({ text: z.string(), href: z.string() }),
    ]),
  ),
]);

const slideBase = {
  id: z.string().optional(),
  notes: z.string().optional(),
  fragment: z.boolean().optional(),
  /** Camera transition when entering this slide (default: warp for section / long jumps). */
  transition: z.enum(["warp", "fly"]).optional(),
};

export const titleSlideSchema = z.object({
  ...slideBase,
  type: z.literal("title"),
  title: z.string(),
  subtitle: z.string().optional(),
  badge: z.string().optional(),
  caption: z.string().optional().describe("Small muted line under the subtitle. Shown in the clean world."),
});

export const sectionSlideSchema = z.object({
  ...slideBase,
  type: z.literal("section"),
  title: z.string(),
  subtitle: z.string().optional(),
  caption: z.string().optional().describe("Small muted line under the subtitle. Shown in the clean world."),
});

export const bulletsSlideSchema = z.object({
  ...slideBase,
  type: z.literal("bullets"),
  title: z.string().optional(),
  subtitle: z.string().optional().describe("Subtitle under the title. Shown in the clean world."),
  caption: z.string().optional().describe("Small muted line under the subtitle. Shown in the clean world."),
  bullets: z.array(richTextSchema).min(1),
});

export const twoColumnSlideSchema = z.object({
  ...slideBase,
  type: z.literal("two-column"),
  title: z.string().optional(),
  subtitle: z.string().optional().describe("Subtitle under the title. Shown in the clean world."),
  caption: z.string().optional().describe("Small muted line under the subtitle. Shown in the clean world."),
  left: richTextSchema,
  right: richTextSchema,
});

export const quoteSlideSchema = z.object({
  ...slideBase,
  type: z.literal("quote"),
  quote: richTextSchema,
  attribution: z.string().optional(),
});

export const imageSlideSchema = z.object({
  ...slideBase,
  type: z.literal("image"),
  title: z.string().optional(),
  /** data: URL or relative path embedded at build time */
  src: z.string(),
  alt: z.string().optional(),
  caption: z.string().optional(),
});

export const kpiSlideSchema = z.object({
  ...slideBase,
  type: z.literal("kpi"),
  title: z.string().optional(),
  value: z.union([z.string(), z.number()]),
  unit: z.string().optional(),
  delta: z.string().optional(),
  footnote: richTextSchema.optional(),
});

export const closingSlideSchema = z.object({
  ...slideBase,
  type: z.literal("closing"),
  title: z.string(),
  subtitle: richTextSchema.optional(),
  caption: z.string().optional().describe("Small muted line under the subtitle. Shown in the clean world."),
  buttons: z.array(linkSchema).optional(),
});

export const slideSchema = z.discriminatedUnion("type", [
  titleSlideSchema,
  sectionSlideSchema,
  bulletsSlideSchema,
  twoColumnSlideSchema,
  quoteSlideSchema,
  imageSlideSchema,
  kpiSlideSchema,
  closingSlideSchema,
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
]);

export const deckSchema = z.object({
  meta: z.object({
    id: z.string().optional(),
    title: z.string(),
    subtitle: z.string().optional(),
    author: z.string().optional(),
    world: z
      .string()
      .default("dark-space")
      .describe("World id: dark-space (default), golf, assembly, office, or clean (also accepted as clean-studio) for a calm, distraction-free studio."),
  }),
  slides: z.array(slideSchema).min(1),
});

export type Deck = z.infer<typeof deckSchema>;
export type Slide = z.infer<typeof slideSchema>;
export type RichText = z.infer<typeof richTextSchema>;
export type DeckLink = z.infer<typeof linkSchema>;

export function parseDeck(raw: unknown): Deck {
  return deckSchema.parse(raw);
}