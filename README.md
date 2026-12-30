# live-deck

**Build the presentation engine once. Every deck after that is just a JSON file.**

live-deck turns a single content file into a **self-contained HTML** presentation: dark CAD-style UI (inspired by real-world costing decks, but without bespoke chart code per slide), keyboard/swipe/tap navigation, speaker notes, and **flat SVG charts** that stay readable on phones.

All examples use **fictional** data only.

<p align="center">
  <img src="docs/images/orion-chart-laptop.png" alt="Bar chart slide on laptop" width="48%" />
  <img src="docs/images/orion-title-phone.png" alt="Title slide on phone" width="24%" />
</p>

## Quick start

```bash
git clone https://github.com/Blackthroatedbluedan/live-deck.git
cd live-deck
npm install
npm run build          # compile the engine bundle once
npx live-deck build examples/orion-product-launch.json -o my-deck.html
open my-deck.html      # or double-click; works offline via file://
```

| Action | Input |
|--------|--------|
| Next slide / fragment | **→**, **Space**, **Page Down**, tap right, swipe left |
| Previous | **←**, **Page Up**, **Backspace**, tap left, swipe right |
| Jump | **1–9**, or **Slides** menu (top-left) |
| Fullscreen | **F** |
| Presenter notes | Open `deck.html?presenter=1` alongside the audience window |

## What you author

One JSON file (`meta` + `slides[]`). Slide types:

`title` · `bullets` · `kpi` · `bar` · `line` · `stacked` · `waterfall` · `pie` · `donut` · `table` · `image` · `two-column` · `quote`

Each slide supports **`notes`** (speaker notes) and optional **fragment** reveals (bullets, table rows, chart series).

Full schema and field reference: **[docs/FORMAT.md](docs/FORMAT.md)** · JSON Schema: **[schema/deck.schema.json](schema/deck.schema.json)**

## Example decks

| File | Description |
|------|-------------|
| [examples/orion-product-launch.json](examples/orion-product-launch.json) | Product story — bullets, KPI, bar/line/pie |
| [examples/nebula-metrics.json](examples/nebula-metrics.json) | SaaS-style stacked, waterfall, donut, table |
| [examples/workshop-intro.json](examples/workshop-intro.json) | Light theme + data-URL image |

Build all examples:

```bash
npm run build:examples   # writes examples/dist/*.html
```

## For AI agents

**Goal:** emit only `deck.json` — never generate per-deck HTML, CSS, or chart code.

1. Read **[docs/FORMAT.md](docs/FORMAT.md)** (schema + rules).
2. Set `meta.title` and optional `meta.id` for presenter sync.
3. Add slides with `type`, content fields, and `notes` on every spoken slide.
4. Use **short chart labels** and ≤4 series; prefer `bar` / `line` / `stacked` over 3D.
5. Run `npx live-deck build deck.json -o deck.html` (or tell the human to run it).

**Do not** copy private/customer data into public decks.

## Development

```bash
npm test        # build engine + examples + Playwright screenshots (3 viewports × all slides)
npm run typecheck
```

CI runs the same on every push and PR.

## Design choices

- **Flat SVG charts** with hover/tap tooltips — reliable labels vs. WebGL/DOM label hacks.
- **Single inlined bundle** in each HTML output (~30 KB for sample decks) — email-friendly, no CDN.
- **TypeScript** engine, minimal deps: esbuild + Playwright (dev only).

## License

MIT — see [LICENSE](LICENSE).