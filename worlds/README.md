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
| `clean` | Calm navy studio grid for distraction-free charts (`themeId`: `clean-studio`) |
| `assembly` | Factory floor with animated conveyor |
| `office` | Cutaway building — one room per slide |

Example decks: `examples/lumen-world-*.yaml`, `examples/clean-demo.yaml` (`meta.world: clean`). Art notes: `docs/THIRD_PARTY_ASSETS.md`.