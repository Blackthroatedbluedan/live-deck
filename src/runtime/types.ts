export type DeckTheme = "dark-cad" | "light";

export interface DeckMeta {
  id?: string;
  title: string;
  subtitle?: string;
  author?: string;
  theme?: DeckTheme;
}

export type SlideType =
  | "title"
  | "bullets"
  | "kpi"
  | "bar"
  | "line"
  | "pie"
  | "donut"
  | "stacked"
  | "waterfall"
  | "table"
  | "image"
  | "two-column"
  | "quote";

export interface ChartSeries {
  name: string;
  values: number[];
  color?: string;
}

export interface ChartSlice {
  label: string;
  value: number;
  color?: string;
}

export interface WaterfallItem {
  label: string;
  value: number;
  kind?: "delta" | "subtotal" | "total";
}

export interface TableSlide {
  headers?: string[];
  rows: (string | number)[][];
  caption?: string;
}

export interface SlideBase {
  id?: string;
  type: SlideType;
  title?: string;
  subtitle?: string;
  notes?: string;
  /** Reveal bullets, series, or rows one step at a time (default true for bullets/charts with multiple parts). */
  fragment?: boolean;
}

export interface TitleSlide extends SlideBase {
  type: "title";
  title: string;
  subtitle?: string;
}

export interface BulletsSlide extends SlideBase {
  type: "bullets";
  title?: string;
  bullets: string[];
}

export interface KpiSlide extends SlideBase {
  type: "kpi";
  title?: string;
  value: string | number;
  unit?: string;
  delta?: string;
  footnote?: string;
}

export interface BarLineStackedSlide extends SlideBase {
  type: "bar" | "line" | "stacked";
  title?: string;
  categories: string[];
  series: ChartSeries[];
  valuePrefix?: string;
  valueSuffix?: string;
  horizontal?: boolean;
}

export interface PieDonutSlide extends SlideBase {
  type: "pie" | "donut";
  title?: string;
  slices: ChartSlice[];
  valueSuffix?: string;
}

export interface WaterfallSlide extends SlideBase {
  type: "waterfall";
  title?: string;
  items: WaterfallItem[];
  valuePrefix?: string;
}

export interface TableSlideDef extends SlideBase {
  type: "table";
  title?: string;
  table: TableSlide;
}

export interface ImageSlide extends SlideBase {
  type: "image";
  title?: string;
  src: string;
  alt?: string;
  caption?: string;
}

export interface TwoColumnSlide extends SlideBase {
  type: "two-column";
  title?: string;
  left: { heading?: string; body: string };
  right: { heading?: string; body: string };
}

export interface QuoteSlide extends SlideBase {
  type: "quote";
  quote: string;
  attribution?: string;
}

export type Slide =
  | TitleSlide
  | BulletsSlide
  | KpiSlide
  | BarLineStackedSlide
  | PieDonutSlide
  | WaterfallSlide
  | TableSlideDef
  | ImageSlide
  | TwoColumnSlide
  | QuoteSlide;

export interface Deck {
  meta: DeckMeta;
  slides: Slide[];
}

export interface LiveDeckTestApi {
  deckId: string;
  slideIndex: number;
  fragmentIndex: number;
  totalSlides: number;
  next: () => void;
  prev: () => void;
  goTo: (slide: number, fragment?: number) => void;
  measureSlide: () => MeasureResult;
}

export interface MeasureResult {
  slideId: string;
  hasChart: boolean;
  labelsOk: boolean;
  labelFail?: string;
  overflowOk: boolean;
}