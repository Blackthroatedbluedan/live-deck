const SYNC_KEY = "live-deck-sync";

export interface SyncState {
  deckId: string;
  slide: number;
  fragment: number;
  ts: number;
}

export function readSync(deckId: string): SyncState | null {
  try {
    const raw = localStorage.getItem(SYNC_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as SyncState;
    if (s.deckId !== deckId) return null;
    return s;
  } catch {
    return null;
  }
}

export function writeSync(state: SyncState): void {
  localStorage.setItem(SYNC_KEY, JSON.stringify(state));
}

export function isPresenterMode(): boolean {
  return new URLSearchParams(location.search).has("presenter");
}

export function mountPresenterPanel(
  notesEl: HTMLElement,
  nextEl: HTMLElement,
): void {
  if (!isPresenterMode()) return;
  document.body.classList.add("presenter-mode");
}

export function updatePresenterPanel(
  notes: string,
  nextTitle: string,
  notesEl: HTMLElement,
  nextEl: HTMLElement,
): void {
  if (!isPresenterMode()) return;
  notesEl.textContent = notes || "(No speaker notes for this slide.)";
  nextEl.textContent = nextTitle ? `Next: ${nextTitle}` : "";
}