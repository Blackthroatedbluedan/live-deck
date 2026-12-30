import type { Deck, Slide } from "../schema/deck.js";
import { emptyPlacements, renderChartSlideShell } from "./charts/chart-labels.js";
import type { LabelPlacement } from "./charts/types.js";
import { renderRichText } from "./rich-text.js";

export interface SlideRenderState {
  slideIndex: number;
  fragmentStep: number;
}

function attr(id: string, priority: number): string {
  return `data-layout-id="${id}" data-layout-priority="${priority}"`;
}

export function renderSlideHtml(
  slide: Slide,
  state: SlideRenderState,
  chartLabels: LabelPlacement[] = emptyPlacements(),
): string {
  const parts: string[] = [];
  const frag = state.fragmentStep;

  switch (slide.type) {
    case "title":
      parts.push(`<div class="slide slide-title" ${attr("title-block", 10)}>`);
      if (slide.badge) parts.push(`<div class="badge">${esc(slide.badge)}</div>`);
      parts.push(`<h1>${esc(slide.title)}</h1>`);
      if (slide.subtitle) parts.push(`<p class="subtitle">${esc(slide.subtitle)}</p>`);
      parts.push("</div>");
      break;

    case "section":
      parts.push(`<div class="slide slide-section" ${attr("section-block", 10)}>`);
      parts.push(`<h2>${esc(slide.title)}</h2>`);
      if (slide.subtitle) parts.push(`<p class="subtitle">${esc(slide.subtitle)}</p>`);
      parts.push("</div>");
      break;

    case "bullets": {
      parts.push(`<div class="slide slide-bullets">`);
      if (slide.title) parts.push(`<h2 ${attr("bullets-title", 10)}>${esc(slide.title)}</h2>`);
      parts.push(`<ul>`);
      slide.bullets.forEach((b, i) => {
        const hidden = slide.fragment !== false && i > frag;
        parts.push(
          `<li class="${hidden ? "fragment-hidden" : ""}" ${attr(`bullet-${i}`, 5)}>${renderRichText(b)}</li>`,
        );
      });
      parts.push("</ul></div>");
      break;
    }

    case "two-column":
      parts.push(`<div class="slide slide-two-col">`);
      if (slide.title) parts.push(`<h2 ${attr("two-title", 10)}>${esc(slide.title)}</h2>`);
      parts.push(`<div class="cols">`);
      parts.push(`<div class="col" ${attr("col-left", 5)}>${renderRichText(slide.left)}</div>`);
      parts.push(`<div class="col" ${attr("col-right", 5)}>${renderRichText(slide.right)}</div>`);
      parts.push("</div></div>");
      break;

    case "quote":
      parts.push(`<div class="slide slide-quote" ${attr("quote-block", 10)}>`);
      parts.push(`<blockquote>${renderRichText(slide.quote)}</blockquote>`);
      if (slide.attribution) parts.push(`<cite>— ${esc(slide.attribution)}</cite>`);
      parts.push("</div>");
      break;

    case "image":
      parts.push(`<div class="slide slide-image">`);
      if (slide.title) parts.push(`<h2 ${attr("img-title", 10)}>${esc(slide.title)}</h2>`);
      parts.push(
        `<figure ${attr("figure", 8)}><img src="${esc(slide.src)}" alt="${esc(slide.alt ?? "")}" loading="lazy" />`,
      );
      if (slide.caption) parts.push(`<figcaption>${esc(slide.caption)}</figcaption>`);
      parts.push("</figure></div>");
      break;

    case "kpi":
      parts.push(`<div class="slide slide-kpi" ${attr("kpi-block", 10)}>`);
      if (slide.title) parts.push(`<h2>${esc(slide.title)}</h2>`);
      parts.push(`<div class="kpi-value">${esc(String(slide.value))}${slide.unit ? `<span class="unit">${esc(slide.unit)}</span>` : ""}</div>`);
      if (slide.delta) parts.push(`<div class="kpi-delta">${esc(slide.delta)}</div>`);
      if (slide.footnote) parts.push(`<p class="footnote">${renderRichText(slide.footnote)}</p>`);
      parts.push("</div>");
      break;

    case "closing":
      parts.push(`<div class="slide slide-closing" ${attr("closing-block", 10)}>`);
      parts.push(`<h1>${esc(slide.title)}</h1>`);
      if (slide.subtitle) parts.push(`<p class="subtitle">${renderRichText(slide.subtitle)}</p>`);
      if (slide.buttons?.length) {
        parts.push('<div class="btn-row">');
        for (const btn of slide.buttons) {
          parts.push(
            `<a class="btn" href="${esc(btn.href)}" target="_blank" rel="noopener noreferrer">${esc(btn.text)}</a>`,
          );
        }
        parts.push("</div>");
      }
      parts.push("</div>");
      break;

    case "table":
    case "timeline":
    case "process":
    case "comparison":
    case "bar":
    case "line-area":
    case "pie":
    case "waterfall":
    case "scatter":
    case "funnel":
    case "gauge":
    case "bar-race":
      return renderChartSlideShell(slide, chartLabels);

    default: {
      const _exhaustive: never = slide;
      return String(_exhaustive);
    }
  }

  return parts.join("");
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function maxFragmentSteps(slide: Slide): number {
  if (slide.type === "bullets" && slide.fragment !== false) {
    return Math.max(0, slide.bullets.length - 1);
  }
  return 0;
}

export function slideId(slide: Slide, index: number): string {
  return slide.id ?? `slide-${index + 1}`;
}

export function deckTitle(deck: Deck): string {
  return deck.meta.title;
}