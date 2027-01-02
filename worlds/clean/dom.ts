import type { RichText } from "../../src/schema/deck.js";
import type { Rect } from "./camera.js";

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = "",
  text?: string,
  parent?: Element,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  parent?.appendChild(node);
  return node;
}

function safeHref(href: string): string | null {
  const h = href.trim();
  return /^(https?:|mailto:|\/|#)/i.test(h) ? h : null;
}

export function link(text: string, href: string, parent: Element, cls = ""): HTMLElement {
  const safe = safeHref(href);
  if (!safe) return el("span", cls, text, parent);
  const a = el("a", cls, text, parent);
  a.href = safe;
  if (!safe.startsWith("#")) {
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
  return a;
}

function inline(s: string, parent: Element) {
  const re = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*/g;
  let last = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m.index > last) parent.appendChild(document.createTextNode(s.slice(last, m.index)));
    if (m[1] !== undefined) link(m[1], m[2]!, parent);
    else parent.appendChild(el("strong", "", m[3]));
    last = m.index + m[0].length;
  }
  if (last < s.length) parent.appendChild(document.createTextNode(s.slice(last)));
}

export function rich(content: RichText, parent: HTMLElement): HTMLElement {
  if (typeof content === "string") inline(content.trim(), parent);
  else for (const part of content) typeof part === "string" ? inline(part, parent) : link(part.text, part.href, parent);
  return parent;
}

export function plain(content: RichText | undefined): string {
  if (content === undefined) return "";
  const s = typeof content === "string" ? content : content.map((p) => (typeof p === "string" ? p : p.text)).join("");
  return s.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*/g, "").trim();
}

export function rectOf(node: Element): Rect {
  const r = node.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

export function overlaps(a: Rect, b: Rect, gap = 0): boolean {
  return a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;
}

export function inside(a: Rect, b: Rect, slack = 0.5): boolean {
  return a.left >= b.left - slack && a.right <= b.right + slack && a.top >= b.top - slack && a.bottom <= b.bottom + slack;
}

export const union = (rs: Rect[]): Rect => ({
  left: Math.min(...rs.map((r) => r.left)),
  top: Math.min(...rs.map((r) => r.top)),
  right: Math.max(...rs.map((r) => r.right)),
  bottom: Math.max(...rs.map((r) => r.bottom)),
});

/** Number formatter that keeps the precision the author used. */
export function formatter(values: number[]): (n: number) => string {
  let dp = 0;
  for (const v of values) {
    const frac = String(v).split(".")[1];
    if (frac && !frac.includes("e")) dp = Math.max(dp, frac.length);
  }
  dp = Math.min(dp, 2);
  const big = Math.max(0, ...values.map(Math.abs));
  const fmt =
    big >= 1e6
      ? new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 })
      : new Intl.NumberFormat("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  return (n) => fmt.format(Object.is(n, -0) ? 0 : n).replace("-", "−");
}
