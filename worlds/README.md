# Worlds

Each folder under `worlds/` implements `WorldModule` in `types.ts`:

- **`build(scene, stopCount)`** — place decor and return one `WorldStop` per slide.
- **`getCameraPose(stop, viewport)`** — fit that stop into the viewport (respecting the HTML text panel).
- **`tick` (optional)** — animate particles and decor.

The same deck content file works in any registered world (`meta.world` in the deck).

Registered worlds:

| id | Description |
|----|-------------|
| `dark-space` | Procedural starfield journey (default) |
| `golf` | Coastal links in daylight: clifftop greens above open ocean, one hole per slide |
| `assembly` | Factory floor with animated conveyor |
| `office` | Cutaway building — one room per slide |
| `clean` | Calm navy studio with a faint floor grid for distraction-free talks (`themeId`: `clean-studio`) |

Example decks: `examples/lumen-world-*.yaml`, `examples/clean-demo.yaml` (`meta.world: clean`). Art notes: `docs/THIRD_PARTY_ASSETS.md`.

## Clean studio

`clean` is for serious talks where the scenery should not compete with the content. Select it with `meta.world: clean` or `meta.world: clean-studio`.

- **Look:** navy-charcoal gradient with a soft vignette, a faint perspective grid, bevelled matte columns and bold white labels. There are no props, particles, fog or glow.
- **Palette:** `CLEAN_STUDIO_CHART_PALETTE` in `src/engine/charts/chart-palette.ts`, set through `chartPalette` like golf. A `color` on a series or slice still wins.
- **Motion:** a 760 ms ease-in-out glide along the same grid. Warp transitions are never used, and `prefers-reduced-motion` switches slides instantly.
- **Cost:** unlit materials, no post-processing, pixel ratio capped at 2, and frames are drawn only while something moves. A built deck is about 0.6 MB.

### How it is built

`clean` has its own runtime, so changing it cannot alter any other world. `scripts/build-engine.mjs` bundles `worlds/clean/runtime.ts` and copies `styles.css` to `engine/runtime-clean.*`, and `src/build-html.ts` inlines those when a deck selects this world. It is therefore absent from `src/engine/world-registry.ts`.

| file | Role |
|------|------|
| `index.ts` | `WorldModule`: grid, stops, resting camera, glide path |
| `runtime.ts` | Navigation, render-on-demand loop, transitions, `__LIVE_DECK__` test API |
| `slides.ts` | Text slides and the placement of header, chart and side table |
| `charts.ts`, `solids.ts` | Chart layouts and their 3D geometry |
| `data.ts` | Derived headlines and side tables |
| `camera.ts` | Fits the camera to the chart area |
| `labels.ts`, `dom.ts` | Collision-free labels and DOM helpers |
| `styles.css` | Background, type, cards and navigation |

Layout and the final camera pose are computed before a glide starts. Only a viewport resize lays the slide out again. Keep `GRID_Y` as the floor for new geometry, and run `node scripts/test-clean-demo-real-nav.mjs` after changes.
