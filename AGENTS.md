# Authoring a live-deck presentation

live-deck turns **one content file** (YAML or JSON) into **one offline HTML file** with a 3D camera journey and HTML slide overlay.

## Steps

1. Copy `examples/lumen-arc-overview.yaml` or read `schema/deck.schema.json`.
2. Edit `meta.title` and add `slides[]`. Use **fictional** names and numbers only in public repos.
3. Pick a world: `meta.world: dark-space` (default), `golf`, `assembly`, `office`, or `clean` (calm, distraction-free studio; see below).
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

## Chart slides (PR 2 — 3D geometry + HUD + CSS2D labels)

Chart slides render **real WebGL geometry** on a normalized **ChartStage** (10×6 local units + grid floor) on each stop’s world-upright `chart-mount`. A **chart HUD** (`#chart-hud`) reserves headline (top-left), bar-race UI (top-right), and side table (right on laptop, below on portrait). The camera is fitted from content bounds with ~11° elevation and no roll. Materials use saturated emissive fills. In `?test=1`, CI projects chart bounds for ≥96% in-frame (≥90% on short viewports), ≥42% of HUD-available area, contrast on bar meshes, and label readability.

| type | Purpose | Key fields |
|------|---------|------------|
| `table` | 3D cell bars | `headers[]`, `rows[][]` (string or number cells) |
| `timeline` | Milestone pillars | `events[]` with `label`, optional `year`, `detail` |
| `process` | Step blocks | `steps[]` with `title`, optional `detail` |
| `comparison` | Side-by-side bars | `items[]` with `label`, `value` |
| `bar` | Grouped or stacked extruded bars | `variant`: `grouped` \| `stacked`, `categories[]`, `series[]` (`name`, `values[]`, optional `color`), optional `xLabel` / `yLabel` |
| `line-area` | 3D tube / extruded ribbon | `labels[]`, `series[]`, `fill` (default true) |
| `pie` | Extruded slices | `slices[]` (`label`, `value`, optional `color`), `donut` |
| `waterfall` | Signed step columns | `steps[]` (`label`, `value`, optional `subtotal: true`) |
| `scatter` | 3D points by x/y/z | `points[]` (`x`, `y`, optional `z`, optional `label`), optional axis labels |
| `funnel` | Tapered stages | `stages[]` (`label`, `value`, optional `color`) |
| `gauge` | Arc + needle | `value`, `min`, `max`, optional `unit`, `label` |
| `bar-race` | Animated ranking bars | `frames[]` each with `time` and `entries[]` (`label`, `value`, optional `color`), optional `durationMs`, `autoplay` |

All chart types accept optional `title`, `subtitle`, `id`, `notes`, `transition`.

Example (fictional data only):

```yaml
- type: bar
  id: signals
  title: Signal by band
  variant: grouped
  categories: [Alpha, Beta, Gamma]
  series:
    - { name: Ship A, values: [42, 58, 51] }
    - { name: Ship B, values: [38, 49, 63] }
  yLabel: Strength

- type: bar-race
  id: race
  title: Sector leaderboard
  durationMs: 12000
  frames:
    - time: "2189"
      entries:
        - { label: Orbit A, value: 12 }
        - { label: Orbit B, value: 18 }
    - time: "2204"
      entries:
        - { label: Orbit B, value: 54 }
        - { label: Orbit A, value: 46 }
```

Full gallery: `examples/lumen-chart-gallery.yaml` → `npm run build:examples`.

Rich text: plain string, Markdown links `[label](url)`, or arrays mixing strings and `{ text, href }`.

Optional per slide: `id`, `notes` (presenter), `fragment` (bullets), `transition` (`warp` | `fly`).

**Transitions:** `warp` is a brief light-speed hop (star streaks + FOV punch + bloom on arrival). If omitted, the engine uses **warp** for section slides and jumps of more than one slide, and **fly** for adjacent slides. Respects `prefers-reduced-motion` (always flies).

## Clean studio world

Set `meta.world: clean` (or `clean-studio`) on any deck for a calm talk where the scenery stays out of the way. Slides sit on a navy gradient over a faint floor grid. The camera glides a short distance between slides (about 0.8 s) and bars grow in on arrival. `transition: warp` is ignored here. Example: `examples/clean-demo.yaml`.

Every slide type works. These optional fields apply only in `clean`; other worlds ignore them:

| field | Slides | Effect |
|-------|--------|--------|
| `caption` | all charts, `title`, `section`, `bullets`, `two-column`, `closing` | Small muted line under the subtitle, for units or sources |
| `subtitle` | `bullets`, `two-column` | Subtitle under the title |
| `headline` | all charts | Big number above the title. Omit it to derive one from the data, or use `""` to show the title large |
| `unit` | `bar`, `pie`, `bar-race` | What the values measure, such as `count`, `currency`, `USD`, `orders`, `percent` or `average`. It decides whether values may be summed and is not displayed |
| `orientation` | `bar-race` | `vertical` (default) for columns that grow in place, or `horizontal` for ranked rows |
| `panel` | all charts except `table` | Side table. `false` hides it; `{ title, headers, rows }` supplies your own table; `{ title }` alone builds one from the chart data |

Derived headlines: single-series bars, stacked bars and pies show their sum only when `unit` is a count or a currency. Percentages, averages, rates and unknown units get no headline. Without `unit`, the engine looks for count or currency words in the title, subtitle, caption and labels, so set `unit` to be sure. Other headlines repeat one value: the highest for comparisons, the closing total for waterfalls, the last of the first series for lines, and the first stage for funnels. The rest show their title.

Bar charts get a side table by default. Vertical bar races get a running-total table that follows playback; `panel.headers` alone renames its three columns, and its total row appears only for counts and currency. `line-area`, `comparison`, `pie`, `funnel` and `waterfall` can derive one; other charts need `headers` and `rows`. On portrait screens the table stacks below the chart, or opens from a button when it is too tall.

```yaml
- type: bar
  title: Revenue by region
  headline: "$84M"
  caption: USD millions, third quarter
  unit: USD
  categories: [North, South]
  series:
    - { name: Revenue, values: [48, 36] }
  panel:
    title: Regional detail
    headers: [Region, Revenue, Change]
    rows:
      - [North, 48, "+23%"]
      - [South, 36, "+9%"]
```

How some charts differ in `clean`: crowded bar charts switch to horizontal rows; a `table` with a numeric column and up to 8 rows shows bars for its first numeric column beside the table; `scatter` uses `z` as bubble size; `bar-race` shows at most 8 entries.

## Presenter

- Audience: `deck.html`
- Notes panel: `deck.html?presenter=1` or press **Notes** / **Alt+N** (in `clean`, use the URL or **Alt+N**)

## Layout guarantees

The engine runs automated overflow/overlap checks (`window.__LIVE_DECK__.measureSlide()`). CI runs Playwright at 1440×900, 390×844, and 844×390. `scripts/test-clean-demo-real-nav.mjs` walks the clean demo with real key presses at the same sizes.

Do not edit `engine/` or `worlds/` when authoring decks — only the content file.