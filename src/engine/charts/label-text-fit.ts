/** Prevent mid-word line breaks; shrink font down to minPx, then widen max-width at spaces only. */
export function applyLabelTextFit(el: HTMLElement, minPx: number): void {
  el.style.wordBreak = "normal";
  el.style.overflowWrap = "normal";
  el.style.hyphens = "none";
  el.style.whiteSpace = "nowrap";
  el.style.maxWidth = "";

  let fs = parseFloat(getComputedStyle(el).fontSize);
  if (Number.isNaN(fs) || fs <= 0) return;

  const parentW = el.parentElement?.clientWidth ?? el.clientWidth;
  void parentW;

  while (el.scrollWidth > el.clientWidth + 1 && fs > minPx + 0.25) {
    fs -= 0.5;
    el.style.fontSize = `${fs}px`;
  }

  if (el.scrollWidth > el.clientWidth + 1) {
    const widen = el.classList.contains("chart-pie-callout") ? "15rem" : "12rem";
    el.style.maxWidth = widen;
    el.style.whiteSpace = "normal";
    el.style.wordBreak = "keep-all";
    el.style.overflowWrap = "normal";
    while (el.scrollWidth > el.clientWidth + 1 && fs > minPx + 0.25) {
      fs -= 0.5;
      el.style.fontSize = `${fs}px`;
    }
  }
}

/** Detect wrapped single-word fragments (e.g. Calibrat / e). */
export function labelHasMidWordBreak(el: HTMLElement): boolean {
  if (getComputedStyle(el).visibility === "hidden") return false;
  const raw = (el.textContent ?? "").replace(/\s+/g, " ").trim();
  if (!raw) return false;
  const words = raw.split(" ").filter(Boolean);
  const rects = el.getClientRects();
  if (rects.length <= 1) return false;

  const lines = (el.innerText || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  for (const line of lines) {
    for (const word of words) {
      if (word.length < 3) continue;
      if (line === word) continue;
      if ((word.startsWith(line) || word.endsWith(line)) && line.length >= 3 && line.length < word.length) {
        return true;
      }
    }
  }
  return false;
}

export function countMidWordLabelBreaks(root: ParentNode = document): number {
  let n = 0;
  root.querySelectorAll<HTMLElement>(".chart-3d-label").forEach((el) => {
    if (labelHasMidWordBreak(el)) n++;
  });
  return n;
}