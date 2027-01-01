/** Measured block for collision / overflow checks. */
export interface LayoutRect {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
  priority: number;
}

export interface ViewportMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface LayoutMeasureResult {
  rects: LayoutRect[];
  overflow: boolean;
  overlaps: boolean;
}

/**
 * Shared layout manager: keeps slide blocks inside safe area and detects overlap.
 * Chart / 3D labels can register rects here in later PRs.
 */
export class LayoutManager {
  private rects: LayoutRect[] = [];
  private margins: ViewportMargins = { top: 12, right: 12, bottom: 12, left: 12 };

  setMargins(m: Partial<ViewportMargins>) {
    this.margins = { ...this.margins, ...m };
  }

  clear() {
    this.rects = [];
  }

  register(rect: LayoutRect) {
    this.rects.push(rect);
  }

  measure(
    viewportW: number,
    viewportH: number,
    reservedPanel: DOMRect | null,
    opts?: { safeSlack?: number },
  ): LayoutMeasureResult {
    const slack = opts?.safeSlack ?? 0;
    const safe = {
      left: this.margins.left - slack,
      top: this.margins.top - slack,
      right: viewportW - this.margins.right + slack,
      bottom: viewportH - this.margins.bottom + slack,
    };

    if (reservedPanel) {
      // Shrink safe region away from the text panel
      if (reservedPanel.top > viewportH / 2) {
        safe.bottom = Math.min(safe.bottom, reservedPanel.top - 4);
      } else if (reservedPanel.left > viewportW / 2) {
        safe.right = Math.min(safe.right, reservedPanel.left - 4);
      } else if (reservedPanel.right < viewportW / 2) {
        safe.left = Math.max(safe.left, reservedPanel.right + 4);
      }
    }

    let overflow = false;
    let overlaps = false;

    for (const r of this.rects) {
      if (r.left < safe.left || r.top < safe.top || r.left + r.width > safe.right || r.top + r.height > safe.bottom) {
        overflow = true;
      }
    }

    for (let i = 0; i < this.rects.length; i++) {
      for (let j = i + 1; j < this.rects.length; j++) {
        const a = this.rects[i]!;
        const b = this.rects[j]!;
        if (contains(a, b) || contains(b, a)) continue;
        if (intersects(a, b)) overlaps = true;
      }
    }

    return { rects: [...this.rects], overflow, overlaps };
  }
}

function intersects(a: LayoutRect, b: LayoutRect): boolean {
  return !(a.left + a.width <= b.left || b.left + b.width <= a.left || a.top + a.height <= b.top || b.top + b.height <= a.top);
}

function contains(outer: LayoutRect, inner: LayoutRect): boolean {
  return (
    inner.left >= outer.left &&
    inner.top >= outer.top &&
    inner.left + inner.width <= outer.left + outer.width &&
    inner.top + inner.height <= outer.top + outer.height
  );
}

/** Measure all visible elements with data-layout-id in a container. */
export function collectLayoutRects(root: HTMLElement): LayoutRect[] {
  const nodes = root.querySelectorAll<HTMLElement>("[data-layout-id]");
  const rects: LayoutRect[] = [];
  const rootBox = root.getBoundingClientRect();

  nodes.forEach((el) => {
    const id = el.dataset.layoutId;
    if (!id) return;
    const b = el.getBoundingClientRect();
    const priority = Number(el.dataset.layoutPriority ?? "0");
    rects.push({
      id,
      left: b.left - rootBox.left,
      top: b.top - rootBox.top,
      width: b.width,
      height: b.height,
      priority,
    });
  });
  return rects;
}