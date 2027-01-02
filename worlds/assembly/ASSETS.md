# Bright factory (`themeId: bright-factory`): third-party assets

Files live in `worlds/assembly/assets/` and are inlined into assembly decks only. Fictional plant — no real company,
brand, or production data.

| File / folder | Source | License |
|---------------|--------|---------|
| `models/*.glb` (curated subset) | [Kenney: Factory Kit](https://kenney.nl/assets/factory-kit) | CC0 |
| `floor-concrete.jpg` | [ambientCG: Concrete032](https://ambientcg.com/view?id=Concrete032) | CC0 |
| `metal-panel.jpg` | [ambientCG: Metal041A](https://ambientcg.com/view?id=Metal041A) | CC0 |
| `warehouse-light.hdr`, `clerestory-band.jpg` | [Poly Haven: empty_warehouse_01](https://polyhaven.com/a/empty_warehouse_01) | CC0 |
| `floor-lane.jpg` | Safety-lane markings, baked by `scripts/bake-assembly-assets.py` | MIT (this repo) |

Rebuild with `python3 scripts/bake-assembly-assets.py` (needs `pillow`, `numpy`). Kenney download uses the
public Kenney.nl link API with a `Referer` header (same as a browser “Continue without donating” click).