import type { ScreenRect } from "./room-layout.js";

export interface NamedRect {
  name: string;
  rect: ScreenRect;
}

export function rectsTouch(a: ScreenRect, b: ScreenRect, slack = 1): boolean {
  return a.right > b.left + slack && b.right > a.left + slack && a.bottom > b.top + slack && b.bottom > a.top + slack;
}

function inside(inner: ScreenRect, outer: ScreenRect, slack: number): boolean {
  return inner.left >= outer.left - slack && inner.top >= outer.top - slack && inner.right <= outer.right + slack && inner.bottom <= outer.bottom + slack;
}

/**
 * One rect per painted line of text. An element's own box says nothing about text that spills out of it,
 * and a box that grows with its content never reports an overflow.
 */
export function textLines(root: Element): NamedRect[] {
  const lines: NamedRect[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const name = node.textContent?.trim();
    if (!name || !node.parentElement?.checkVisibility()) continue;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) if (rect.width > 1) lines.push({ name: `"${name}"`, rect });
  }
  return lines;
}

/** Text and images that run past the painted panel or the window. Hidden bullets count: they will show later. */
export function panelOverflow(panel: HTMLElement): string[] {
  const box = panel.getBoundingClientRect();
  const screen: ScreenRect = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  const images = [...panel.querySelectorAll("img")].map((el): NamedRect => ({ name: "image", rect: el.getBoundingClientRect() }));
  return [...textLines(panel), ...images].flatMap(({ name, rect }) => [
    ...(inside(rect, box, 2) ? [] : [`${name} runs past its panel`]),
    ...(inside(rect, screen, 2) ? [] : [`${name} runs off the screen`]),
  ]);
}

/** Pairs from two lists that cover each other. */
export function collisions(a: readonly NamedRect[], b: readonly NamedRect[]): string[] {
  return a.flatMap((one) => b.filter((other) => rectsTouch(one.rect, other.rect)).map((other) => `${one.name} touches ${other.name}`));
}
