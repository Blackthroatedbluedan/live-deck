import { renderBarLineStacked, renderPieDonut, renderWaterfall } from "./charts.js";
import type { Deck, Slide } from "./types.js";

export interface RenderedSlide {
  el: HTMLElement;
  id: string;
  notes: string;
  fragmentCount: number;
}

function slideId(slide: Slide, index: number): string {
  return slide.id ?? `slide-${index + 1}`;
}

function isNarrow(): boolean {
  const w = window.innerWidth;
  const h = window.innerHeight;
  return w < 640 || (h > w && w < 900);
}

export function renderDeck(deck: Deck): RenderedSlide[] {
  return deck.slides.map((slide, index) => renderSlide(slide, index));
}

function renderSlide(slide: Slide, index: number): RenderedSlide {
  const el = document.createElement("section");
  el.className = "slide";
  el.dataset.slideIndex = String(index);
  const id = slideId(slide, index);
  el.dataset.slideId = id;

  let fragmentCount = 0;

  switch (slide.type) {
    case "title": {
      const wrap = document.createElement("div");
      wrap.className = "slide-title";
      const h1 = document.createElement("h1");
      h1.textContent = slide.title;
      wrap.appendChild(h1);
      if (slide.subtitle) {
        const sub = document.createElement("p");
        sub.className = "subtitle";
        sub.textContent = slide.subtitle;
        wrap.appendChild(sub);
      }
      const hint = document.createElement("p");
      hint.className = "hint";
      hint.textContent = "→ or swipe to continue";
      wrap.appendChild(hint);
      el.appendChild(wrap);
      break;
    }
    case "bullets": {
      if (slide.title) {
        const h = document.createElement("h2");
        h.className = "slide-heading";
        h.textContent = slide.title;
        el.appendChild(h);
      }
      const ul = document.createElement("ul");
      ul.className = "bullets";
      const frag = slide.fragment !== false;
      fragmentCount = frag ? slide.bullets.length : 0;
      slide.bullets.forEach((b, bi) => {
        const li = document.createElement("li");
        li.textContent = b;
        if (frag) {
          li.classList.add("fragment");
          li.dataset.fragment = String(bi);
          if (bi === 0) li.classList.add("visible");
        }
        ul.appendChild(li);
      });
      el.appendChild(ul);
      break;
    }
    case "kpi": {
      if (slide.title) {
        const h = document.createElement("h2");
        h.className = "slide-heading";
        h.textContent = slide.title;
        el.appendChild(h);
      }
      const block = document.createElement("div");
      block.className = "kpi-block";
      const val = document.createElement("div");
      val.className = "kpi-value";
      val.textContent = String(slide.value);
      block.appendChild(val);
      if (slide.unit) {
        const u = document.createElement("div");
        u.className = "kpi-unit";
        u.textContent = slide.unit;
        block.appendChild(u);
      }
      if (slide.delta) {
        const d = document.createElement("div");
        d.className = "kpi-delta";
        d.textContent = slide.delta;
        block.appendChild(d);
      }
      if (slide.footnote) {
        const f = document.createElement("div");
        f.className = "kpi-footnote";
        f.textContent = slide.footnote;
        block.appendChild(f);
      }
      el.appendChild(block);
      break;
    }
    case "bar":
    case "line":
    case "stacked":
    case "pie":
    case "donut":
    case "waterfall": {
      if (slide.title) {
        const h = document.createElement("h2");
        h.className = "slide-heading";
        h.textContent = slide.title;
        el.appendChild(h);
      }
      if (slide.subtitle) {
        const s = document.createElement("p");
        s.className = "slide-sub";
        s.textContent = slide.subtitle;
        el.appendChild(s);
      }
      const wrap = document.createElement("div");
      wrap.className = "chart-wrap";
      const narrow = isNarrow();
      let chart;
      if (slide.type === "waterfall") {
        chart = renderWaterfall(slide, narrow);
      } else if (slide.type === "pie" || slide.type === "donut") {
        chart = renderPieDonut(slide, narrow);
      } else if (slide.type === "bar" || slide.type === "line" || slide.type === "stacked") {
        chart = renderBarLineStacked(slide, narrow);
      } else {
        throw new Error(`Unexpected chart slide: ${slide.type}`);
      }
      wrap.appendChild(chart.svg);
      if (chart.legend) wrap.appendChild(chart.legend);
      el.appendChild(wrap);
      fragmentCount = chart.fragmentCount;
      break;
    }
    case "table": {
      if (slide.title) {
        const h = document.createElement("h2");
        h.className = "slide-heading";
        h.textContent = slide.title;
        el.appendChild(h);
      }
      const scroll = document.createElement("div");
      scroll.className = "table-scroll";
      const table = document.createElement("table");
      table.className = "data-table";
      if (slide.table.headers?.length) {
        const thead = document.createElement("thead");
        const tr = document.createElement("tr");
        slide.table.headers.forEach((h) => {
          const th = document.createElement("th");
          th.textContent = h;
          tr.appendChild(th);
        });
        thead.appendChild(tr);
        table.appendChild(thead);
      }
      const tbody = document.createElement("tbody");
      const frag = slide.fragment !== false && slide.table.rows.length > 3;
      fragmentCount = frag ? slide.table.rows.length : 0;
      slide.table.rows.forEach((row, ri) => {
        const tr = document.createElement("tr");
        if (frag) {
          tr.classList.add("fragment");
          tr.dataset.fragment = String(ri);
          if (ri === 0) tr.classList.add("visible");
        }
        row.forEach((cell) => {
          const td = document.createElement("td");
          td.textContent = String(cell);
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      scroll.appendChild(table);
      el.appendChild(scroll);
      if (slide.table.caption) {
        const cap = document.createElement("p");
        cap.className = "caption";
        cap.textContent = slide.table.caption;
        el.appendChild(cap);
      }
      break;
    }
    case "image": {
      if (slide.title) {
        const h = document.createElement("h2");
        h.className = "slide-heading";
        h.textContent = slide.title;
        el.appendChild(h);
      }
      const box = document.createElement("div");
      box.className = "slide-image";
      const img = document.createElement("img");
      img.src = slide.src;
      img.alt = slide.alt ?? "";
      box.appendChild(img);
      if (slide.caption) {
        const cap = document.createElement("p");
        cap.className = "caption";
        cap.textContent = slide.caption;
        box.appendChild(cap);
      }
      el.appendChild(box);
      break;
    }
    case "two-column": {
      if (slide.title) {
        const h = document.createElement("h2");
        h.className = "slide-heading";
        h.textContent = slide.title;
        el.appendChild(h);
      }
      const grid = document.createElement("div");
      grid.className = "two-col";
      for (const col of [slide.left, slide.right]) {
        const side = document.createElement("div");
        if (col.heading) {
          const h3 = document.createElement("h3");
          h3.textContent = col.heading;
          side.appendChild(h3);
        }
        const body = document.createElement("div");
        body.className = "body";
        body.innerHTML = col.body;
        side.appendChild(body);
        grid.appendChild(side);
      }
      el.appendChild(grid);
      break;
    }
    case "quote": {
      const block = document.createElement("div");
      block.className = "quote-block";
      const q = document.createElement("blockquote");
      q.textContent = slide.quote;
      block.appendChild(q);
      if (slide.attribution) {
        const cite = document.createElement("cite");
        cite.textContent = slide.attribution;
        block.appendChild(cite);
      }
      el.appendChild(block);
      break;
    }
    default: {
      const _exhaustive: never = slide;
      void _exhaustive;
    }
  }

  return {
    el,
    id,
    notes: slide.notes ?? "",
    fragmentCount,
  };
}