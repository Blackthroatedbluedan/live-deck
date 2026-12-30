# live-deck content format

Decks are a single JSON file. No imports, no code — only data.

## Top level

```json
{
  "meta": {
    "id": "optional-stable-id-for-presenter-sync",
    "title": "Required display / HTML title",
    "subtitle": "optional",
    "author": "optional",
    "theme": "dark-cad | light"
  },
  "slides": [ /* slide objects */ ]
}
```

## Common slide fields

| Field | Type | Notes |
|-------|------|--------|
| `id` | string | Optional slug for tests and menus |
| `type` | string | See types below |
| `title` | string | Optional heading |
| `subtitle` | string | Some chart types |
| `notes` | string | Speaker notes (shown in `?presenter=1`) |
| `fragment` | boolean | Default `true` for bullets/tables/charts with multiple parts — reveal one fragment per “next” |

## Slide types

### `title`

`title` (required), `subtitle`, `notes`

### `bullets`

`bullets`: string[] — one fragment per bullet when `fragment` is true.

### `kpi`

`value` (string | number), `unit`, `delta`, `footnote`

### `bar` | `line` | `stacked`

`categories`: string[]  
`series`: `{ "name": string, "values": number[], "color"?: string }[]`  
`valuePrefix`, `valueSuffix`, `horizontal` (bar only)

### `pie` | `donut`

`slices`: `{ "label": string, "value": number, "color"?: string }[]`  
`valueSuffix`

### `waterfall`

`items`: `{ "label": string, "value": number, "kind"?: "delta" | "subtotal" | "total" }[]`  
`valuePrefix`

### `table`

`table`: `{ "headers"?: string[], "rows": (string|number)[][], "caption"?: string }`

### `image`

`src` (URL or `data:image/...`), `alt`, `caption` — use data URLs for offline decks.

### `two-column`

`left` / `right`: `{ "heading"?: string, "body": string }` — `body` is HTML subset (e.g. `<ul><li>`).

### `quote`

`quote`, `attribution`

## Build

```bash
npx live-deck build my-deck.json -o dist/my-deck.html
```

## Presenter mode

Open the same file twice:

1. Audience window: `deck.html`
2. Presenter window: `deck.html?presenter=1`

Navigation in the audience window syncs via `localStorage` (same `meta.id` or title).

## Rules for AI agents

1. Use **only fictional** names and numbers unless the user supplies real data.
2. Prefer **flat** chart types (`bar`, `line`, `stacked`, `waterfall`, `pie`) — avoid custom WebGL/3D.
3. Keep **category labels short** on chart slides (≤12 chars) so mobile labels do not overlap.
4. Limit **series** to ≤4 per chart on phone-first decks.
5. Put **speaker notes** on every slide the presenter will talk over.
6. Use **`meta.id`** when building presenter + audience pairs.
7. Do not embed external image URLs if the deck must work offline — use `data:image/...` instead.
8. One deck file = one HTML output; do not add JavaScript or CSS files beside the JSON.