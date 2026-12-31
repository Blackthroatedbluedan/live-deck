import type { ChartSlide } from "../../schema/chart-slides.js";

/** Expected value + category 3D data labels (never silently dropped). */
export function expectedChartDataLabelCount(slide: ChartSlide): number {
  switch (slide.type) {
    case "bar": {
      const cats = slide.categories.length;
      const series = slide.series.length;
      if (slide.variant === "stacked") {
        return cats * 2;
      }
      return cats * series + cats;
    }
    case "bar-race":
      return slide.frames[slide.frames.length - 1]!.entries.length * 2;
    case "comparison":
      return slide.items.length * 2;
    case "pie":
      return slide.slices.length;
    case "waterfall":
      return slide.steps.filter((s) => !s.subtotal).length + slide.steps.length;
    case "table": {
      const cols = slide.headers.length;
      const numericCols = slide.headers.filter((_h, c) =>
        slide.rows.some((row) => typeof row[c] === "number" || !Number.isNaN(Number(row[c]))),
      ).length;
      return Math.max(numericCols, 1) * 2;
    }
    case "timeline":
      return slide.events.length * 2;
    case "scatter":
      return slide.points.length + (slide.xLabel ? 1 : 0) + (slide.yLabel ? 1 : 0);
    case "funnel":
      return slide.stages.length * 2;
    case "line-area": {
      const n = slide.labels.length;
      return slide.series.length + n;
    }
    case "gauge":
      return slide.label ? 2 : 1;
    case "process":
      return slide.steps.length * 2;
    default:
      return 0;
  }
}

export function visibleChartDataLabelCount(viewport: { width: number; height: number }): number {
  const vw = viewport.width;
  const vh = viewport.height;
  let n = 0;
  document.querySelectorAll<HTMLElement>("[data-chart-data-label]").forEach((el) => {
    if (getComputedStyle(el).visibility === "hidden") return;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    if (r.right > 2 && r.bottom > 2 && r.left < vw - 2 && r.top < vh - 2) n++;
  });
  return n;
}