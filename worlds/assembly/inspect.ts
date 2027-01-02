export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface Named {
  name: string;
  rect: Rect;
}

export const touches = (a: Rect, b: Rect, slack = 1) =>
  a.right > b.left + slack && b.right > a.left + slack && a.bottom > b.top + slack && b.bottom > a.top + slack;

export const inside = (a: Rect, b: Rect, slack = 0) =>
  a.left >= b.left - slack && a.top >= b.top - slack && a.right <= b.right + slack && a.bottom <= b.bottom + slack;

export const union = (a: Rect, b: Rect): Rect => ({
  left: Math.min(a.left, b.left),
  top: Math.min(a.top, b.top),
  right: Math.max(a.right, b.right),
  bottom: Math.max(a.bottom, b.bottom),
});

export const shown = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== "hidden";
};

/** One box per painted line of text, including text that spills out of its element. */
export function textLines(root: Element): Named[] {
  const out: Named[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.trim();
    if (!text || !node.parentElement || getComputedStyle(node.parentElement).visibility === "hidden") continue;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) if (rect.width > 1 && rect.height > 1) out.push({ name: `"${text}"`, rect });
  }
  return out;
}

const viewport = (): Rect => ({ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight });

/** Text that leaves its panel, the window, or any clipping box in between. */
export function overflow(panel: HTMLElement): string[] {
  const box = panel.getBoundingClientRect();
  const out = new Set<string>();
  const items: Named[] = [...textLines(panel), ...[...panel.querySelectorAll("img")].map((el) => ({ name: "image", rect: el.getBoundingClientRect() }))];
  for (const { name, rect } of items) {
    if (!inside(rect, box, 2)) out.add(`${name} runs past its panel`);
    if (!inside(rect, viewport(), 1)) out.add(`${name} runs off the screen`);
  }
  for (const el of panel.querySelectorAll<HTMLElement>("*")) {
    const cs = getComputedStyle(el);
    if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
    const clip = el.getBoundingClientRect();
    for (const { name, rect } of textLines(el)) if (!inside(rect, clip, 2)) out.add(`${name} is clipped`);
  }
  return [...out];
}

export function chips(): Named[] {
  return ["hud", "notes-toggle", "controls-help"].flatMap((id) => {
    const el = document.getElementById(id);
    return el && shown(el) && el.textContent ? [{ name: `#${id}`, rect: el.getBoundingClientRect() }] : [];
  });
}

export function hudBlocks(hud: HTMLElement): { el: HTMLElement; name: string; rect: DOMRect }[] {
  return [...hud.querySelectorAll<HTMLElement>(".chart-hero, .chart-race-ui, .chart-side-panel")]
    .filter(shown)
    .map((el) => ({ el, name: el.className, rect: el.getBoundingClientRect() }));
}

export function chartLabels(): { el: HTMLElement; name: string; rect: DOMRect }[] {
  return [...document.querySelectorAll<HTMLElement>(".chart-2d-layer .chart-3d-label")]
    .filter((el) => shown(el) && el.textContent?.trim())
    .map((el) => ({ el, name: `label "${el.textContent!.trim()}"`, rect: el.getBoundingClientRect() }));
}

export function collisions(a: readonly Named[], b: readonly Named[]): string[] {
  return a.flatMap((x) => b.filter((y) => touches(x.rect, y.rect)).map((y) => `${x.name} overlaps ${y.name}`));
}

export function pairs(a: readonly Named[]): string[] {
  return a.flatMap((x, i) => collisions([x], a.slice(i + 1)));
}

export function offscreen(a: readonly Named[], edge: number): string[] {
  const r = { left: edge, top: edge, right: window.innerWidth - edge, bottom: window.innerHeight - edge };
  return a.filter((x) => !inside(x.rect, r, 0.5)).map((x) => `${x.name} is cut off at the screen edge`);
}
