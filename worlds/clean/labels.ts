import type { Rect } from "./camera.js";
import { el, inside, overlaps } from "./dom.js";

export type LabelKind = "value" | "category" | "detail" | "axis";

export interface Label {
  el: HTMLElement;
  w: number;
  h: number;
  rect: Rect;
  shown: boolean;
  kind: LabelKind;
}

/** HTML labels pinned to projected chart points. Sizes are measured once, before the camera moves. */
export class LabelLayer {
  readonly items: Label[] = [];
  constructor(readonly root: HTMLElement, readonly bounds: Rect) {}

  add(kind: LabelKind, text: string, opts: { size?: number; maxWidth?: number; cls?: string; wrap?: boolean } = {}): Label {
    // Short hyphenated words stay on one line.
    const shown = opts.maxWidth ? text.replace(/\S+/g, (w) => (w.length <= 14 ? w.replace(/(\w)-(?=\w)/g, "$1\u2011") : w)) : text;
    const node = el("div", `cl-label cl-${kind}${opts.cls ? ` ${opts.cls}` : ""}`, shown, this.root);
    if (opts.size) node.style.fontSize = `${opts.size}px`;
    if (opts.maxWidth) {
      node.style.maxWidth = `${Math.max(8, Math.floor(opts.maxWidth))}px`;
      node.classList.add("cl-wrap");
    }
    const label: Label = { el: node, w: 0, h: 0, rect: { left: 0, top: 0, right: 0, bottom: 0 }, shown: true, kind };
    this.measure(label);
    this.items.push(label);
    return label;
  }

  measure(l: Label) {
    const r = l.el.getBoundingClientRect();
    l.w = Math.ceil(r.width);
    l.h = Math.ceil(r.height);
  }

  /** True when a word is wider than the label's box. */
  spills(l: Label): boolean {
    return l.el.scrollWidth > l.el.clientWidth + 1;
  }

  rectAt(l: Label, x: number, y: number, ax = 0.5, ay = 0.5, clamp = true): Rect {
    let left = x - l.w * ax;
    let top = y - l.h * ay;
    if (clamp) {
      left = Math.max(this.bounds.left, Math.min(this.bounds.right - l.w, left));
      top = Math.max(this.bounds.top, Math.min(this.bounds.bottom - l.h, top));
    }
    left = Math.round(left);
    top = Math.round(top);
    return { left, top, right: left + l.w, bottom: top + l.h };
  }

  set(l: Label, r: Rect) {
    l.rect = r;
    l.el.style.transform = `translate(${r.left}px, ${r.top}px)`;
  }

  place(l: Label, x: number, y: number, ax = 0.5, ay = 0.5, clamp = true) {
    this.set(l, this.rectAt(l, x, y, ax, ay, clamp));
  }

  hide(l: Label) {
    l.shown = false;
    l.el.hidden = true;
  }

  show(l: Label) {
    l.shown = true;
    l.el.hidden = false;
  }

  free(r: Rect, taken: Rect[], gap = 2): boolean {
    return inside(r, this.bounds, 1) && !taken.some((t) => overlaps(r, t, gap));
  }

  /** Places at the first candidate that is clear; hides the label when none is. */
  tryPlace(l: Label, candidates: [number, number, number, number][], taken: Rect[], gap = 2): boolean {
    for (const [x, y, ax, ay] of candidates) {
      const r = this.rectAt(l, x, y, ax, ay, false);
      if (this.free(r, taken, gap)) {
        this.set(l, r);
        taken.push(r);
        return true;
      }
    }
    this.hide(l);
    return false;
  }

  clear() {
    this.items.length = 0;
    this.root.replaceChildren();
  }

  /** Last line of defence for unusual data: drop any label that still collides. */
  enforce(order: LabelKind[] = ["category", "value", "detail", "axis"]) {
    const taken: Rect[] = [];
    for (const kind of order) {
      for (const l of this.items) {
        if (l.kind !== kind || !l.shown) continue;
        if (this.free(l.rect, taken, 0)) taken.push(l.rect);
        else this.hide(l);
      }
    }
  }
}

/** Spreads boxes apart along one axis while keeping them inside [min, max]. */
export function spread(centers: number[], sizes: number[], min: number, max: number, gap: number): number[] {
  const n = centers.length;
  const pos = centers.map((c, i) => c - sizes[i]! / 2);
  for (let i = 0; i < n; i++) pos[i] = Math.max(pos[i]!, i === 0 ? min : pos[i - 1]! + sizes[i - 1]! + gap);
  for (let i = n - 1; i >= 0; i--) pos[i] = Math.min(pos[i]!, i === n - 1 ? max - sizes[i]! : pos[i + 1]! - sizes[i]! - gap);
  return pos;
}
