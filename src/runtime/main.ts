import { measureActiveSlide } from "./measure.js";
import {
  isPresenterMode,
  mountPresenterPanel,
  readSync,
  updatePresenterPanel,
  writeSync,
} from "./presenter.js";
import { renderDeck, type RenderedSlide } from "./render.js";
import type { Deck, LiveDeckTestApi } from "./types.js";

declare global {
  interface Window {
    __LIVE_DECK_DATA__: Deck;
    __LIVE_DECK__: LiveDeckTestApi;
  }
}

function deckId(deck: Deck): string {
  return deck.meta.id ?? deck.meta.title.replace(/\s+/g, "-").toLowerCase();
}

function fragmentMax(slide: RenderedSlide): number {
  return slide.fragmentCount > 0 ? slide.fragmentCount - 1 : 0;
}

export function boot(): void {
  const deck = window.__LIVE_DECK_DATA__;
  const theme = deck.meta.theme ?? "dark-cad";
  document.documentElement.dataset.theme = theme === "light" ? "light" : "dark-cad";

  const rendered = renderDeck(deck);
  const deckEl = document.getElementById("deck");
  if (!deckEl) return;
  rendered.forEach((s) => deckEl.appendChild(s.el));

  const progress = document.getElementById("progress");
  const hud = document.getElementById("hud");
  const menu = document.getElementById("menu");
  const menuTrigger = document.getElementById("menu-trigger");
  const presenterNotes = document.getElementById("presenter-notes");
  const presenterNext = document.getElementById("presenter-next");

  let slideIndex = 0;
  let fragmentIndex = 0;
  const id = deckId(deck);

  mountPresenterPanel(
    presenterNotes ?? document.createElement("div"),
    presenterNext ?? document.createElement("div"),
  );

  const syncFromStorage = () => {
    const s = readSync(id);
    if (s && !isPresenterMode()) {
      slideIndex = Math.min(s.slide, rendered.length - 1);
      fragmentIndex = Math.min(s.fragment, fragmentMax(rendered[slideIndex]));
    }
  };

  function publishSync(): void {
    writeSync({ deckId: id, slide: slideIndex, fragment: fragmentIndex, ts: Date.now() });
  }

  function applyFragments(slide: RenderedSlide): void {
    const root = slide.el;
    root.querySelectorAll("[data-fragment]").forEach((node) => {
      const fi = Number((node as HTMLElement).dataset.fragment);
      node.classList.toggle("visible", fi <= fragmentIndex);
    });
  }

  function slideTitleAt(i: number): string {
    if (i < 0 || i >= deck.slides.length) return "";
    const s = deck.slides[i];
    if (s.type === "title") return s.title;
    return s.title ?? s.id ?? `Slide ${i + 1}`;
  }

  function updateUi(): void {
    rendered.forEach((s, i) => {
      s.el.classList.toggle("active", i === slideIndex);
      if (i === slideIndex) applyFragments(s);
    });
    const maxF = fragmentMax(rendered[slideIndex]);
    const pct =
      ((slideIndex + (maxF > 0 ? (fragmentIndex + 1) / (maxF + 1) : 1)) / rendered.length) * 100;
    if (progress) progress.style.width = `${pct}%`;
    if (hud) {
      const frag = fragmentMax(rendered[slideIndex]) > 0 ? ` · ${fragmentIndex + 1}/${fragmentMax(rendered[slideIndex]) + 1}` : "";
      hud.textContent = `${slideIndex + 1} / ${rendered.length}${frag}`;
    }
    if (menu) {
      menu.innerHTML = "";
      rendered.forEach((s, i) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = `${i + 1}. ${slideTitleAt(i)}`;
        btn.classList.toggle("current", i === slideIndex);
        btn.addEventListener("click", () => {
          slideIndex = i;
          fragmentIndex = 0;
          publishSync();
          updateUi();
          document.body.classList.remove("menu-open");
        });
        menu.appendChild(btn);
      });
    }
    if (presenterNotes && presenterNext) {
      updatePresenterPanel(
        rendered[slideIndex].notes,
        slideTitleAt(slideIndex + 1),
        presenterNotes,
        presenterNext,
      );
    }
    publishSync();
  }

  function next(): void {
    const maxF = fragmentMax(rendered[slideIndex]);
    if (fragmentIndex < maxF) {
      fragmentIndex++;
    } else if (slideIndex < rendered.length - 1) {
      slideIndex++;
      fragmentIndex = 0;
    }
    updateUi();
  }

  function prev(): void {
    if (fragmentIndex > 0) {
      fragmentIndex--;
    } else if (slideIndex > 0) {
      slideIndex--;
      fragmentIndex = fragmentMax(rendered[slideIndex]);
    }
    updateUi();
  }

  function goTo(slide: number, fragment = 0): void {
    slideIndex = Math.max(0, Math.min(slide, rendered.length - 1));
    fragmentIndex = Math.max(0, Math.min(fragment, fragmentMax(rendered[slideIndex])));
    updateUi();
  }

  document.getElementById("tap-back")?.addEventListener("click", prev);
  document.getElementById("tap-next")?.addEventListener("click", next);

  window.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight" || e.key === " " || e.key === "PageDown") {
      e.preventDefault();
      next();
    } else if (e.key === "ArrowLeft" || e.key === "PageUp" || e.key === "Backspace") {
      e.preventDefault();
      prev();
    } else if (e.key === "f" || e.key === "F") {
      if (!document.fullscreenElement) void document.documentElement.requestFullscreen();
      else void document.exitFullscreen();
    } else if (e.key >= "1" && e.key <= "9") {
      goTo(Number(e.key) - 1, 0);
    }
  });

  let touchX = 0;
  document.addEventListener(
    "touchstart",
    (e) => {
      touchX = e.changedTouches[0]?.clientX ?? 0;
    },
    { passive: true },
  );
  document.addEventListener(
    "touchend",
    (e) => {
      const dx = (e.changedTouches[0]?.clientX ?? 0) - touchX;
      if (Math.abs(dx) > 50) {
        if (dx < 0) next();
        else prev();
      }
    },
    { passive: true },
  );

  menuTrigger?.addEventListener("click", () => {
    document.body.classList.toggle("menu-open");
  });

  window.addEventListener("storage", (e) => {
    if (e.key !== "live-deck-sync") return;
    syncFromStorage();
    updateUi();
  });

  if (isPresenterMode()) {
    setInterval(() => {
      syncFromStorage();
      updateUi();
    }, 400);
  } else {
    syncFromStorage();
  }

  updateUi();

  window.__LIVE_DECK__ = {
    deckId: id,
    get slideIndex() {
      return slideIndex;
    },
    get fragmentIndex() {
      return fragmentIndex;
    },
    totalSlides: rendered.length,
    next,
    prev,
    goTo,
    measureSlide: () => measureActiveSlide(rendered[slideIndex]?.el ?? null),
  };
}

boot();