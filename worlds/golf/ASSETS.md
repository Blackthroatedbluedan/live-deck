# Coastal links (`themeId: coastal-links`): third-party assets

Files live in `worlds/golf/assets/` and are inlined into golf decks only. All sources are CC0, except the
three.js water normal map, which is MIT. The course is invented: no real course, event or brand is depicted.

| File | Source | License |
|------|--------|---------|
| `sky-band.jpg`, `sky-light.hdr` | [Poly Haven: kloofendal_48d_partly_cloudy_puresky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | CC0 |
| `turf-short.jpg` | [ambientCG: Grass005](https://ambientcg.com/view?id=Grass005) | CC0 |
| `turf-rough.jpg` | [ambientCG: Grass001](https://ambientcg.com/view?id=Grass001) | CC0 |
| `sand.jpg` | [Poly Haven: coast_sand_01](https://polyhaven.com/a/coast_sand_01) | CC0 |
| `rock-dark.jpg`, `rock-dark-normal.jpg` | [Poly Haven: dark_rock_02](https://polyhaven.com/a/dark_rock_02) | CC0 |
| `rock-ochre.jpg` | [Poly Haven: rock_face_03](https://polyhaven.com/a/rock_face_03) | CC0 |
| `boulder.bin` | [Poly Haven: boulder_01](https://polyhaven.com/a/boulder_01), decimated in Blender | CC0 |
| `bark.jpg` | [Poly Haven: pine_tree_01](https://polyhaven.com/a/pine_tree_01) | CC0 |
| `cypress-spray.png` | [Poly Haven: fir_tree_01](https://polyhaven.com/a/fir_tree_01) twigs, recomposed into one card | CC0 |
| `fescue.png` | Original artwork, drawn by the bake script | MIT (this repo) |
| `water-normal-512.jpg` | [three.js: waternormals.jpg](https://github.com/mrdoob/three.js/blob/dev/examples/textures/waternormals.jpg), resized to 512 | MIT |

Terrain, cliffs, cypress trunks, flags and the distant headland are procedural geometry. The ocean is a custom shader.

Rebuild every file except `water-normal-512.jpg` with `python3 scripts/bake-golf-assets.py`.
