# Authoring a live-deck presentation

live-deck turns **one content file** (YAML or JSON) into **one offline HTML file** with a 3D camera journey and HTML slide overlay.

## Steps

1. Copy `examples/lumen-arc-overview.yaml` or read `schema/deck.schema.json`.
2. Edit `meta.title` and add `slides[]`. Use **fictional** names and numbers only in public repos.
3. Pick a world: `meta.world: dark-space` (default in PR 1).
4. Build:
   ```bash
   npm install && npm run build
   npx live-deck build path/to/deck.yaml -o dist/deck.html
   ```
5. Verify: open `dist/deck.html` in a browser; run `npm test` for layout/navigation checks.

## Slide types (PR 1)

| type | Required fields |
|------|-----------------|
| `title` | `title`, optional `subtitle`, `badge` |
| `section` | `title` |
| `bullets` | `bullets[]`; `fragment: true` reveals one bullet per step |
| `two-column` | `left`, `right` (string or rich text) |
| `quote` | `quote`, optional `attribution` |
| `image` | `src` (embed `data:` URLs or paths inlined at build), optional `caption` |
| `kpi` | `value`, optional `unit`, `delta`, `footnote` |
| `closing` | `title`, optional `subtitle`, `buttons[]` with `text` + `href` |

Rich text: plain string, Markdown links `[label](url)`, or arrays mixing strings and `{ text, href }`.

Optional per slide: `id`, `notes` (presenter), `fragment` (bullets), `transition` (`warp` | `fly`).

**Transitions:** `warp` is a brief light-speed hop (star streaks + FOV punch + bloom on arrival). If omitted, the engine uses **warp** for section slides and jumps of more than one slide, and **fly** for adjacent slides. Respects `prefers-reduced-motion` (always flies).

## Presenter

- Audience: `deck.html`
- Notes panel: `deck.html?presenter=1` or press **Notes** / **Alt+N**

## Layout guarantees

The engine runs automated overflow/overlap checks (`window.__LIVE_DECK__.measureSlide()`). CI runs Playwright at 1440×900, 390×844, and 844×390.

Do not edit `engine/` or `worlds/` when authoring decks — only the content file.