# Worlds

Each folder under `worlds/` implements `WorldModule` in `types.ts`:

- **`build(scene, stopCount)`** — place decor and return one `WorldStop` per slide.
- **`getCameraPose(stop, viewport)`** — fit that stop into the viewport (respecting the HTML text panel).
- **`tick` (optional)** — animate particles and decor.

The same deck content file works in any registered world (`meta.world` in the deck). PR 1 includes **dark-space** only; golf, assembly line and office cutaway worlds are planned for later PRs.