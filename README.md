# live-deck

**PowerPoint-feeling presentations in a 3D world.** Write one YAML/JSON file, run one command, get one offline HTML deck. The camera flies between stops; slides stay crisp in a safe HTML overlay.

MIT licensed · fictional examples only.

## Quick start

```bash
git clone https://github.com/Blackthroatedbluedan/live-deck.git
cd live-deck
npm install
npm run build
npx live-deck build examples/lumen-arc-overview.yaml -o deck.html
```

Open `deck.html` in a browser. Add `?presenter=1` for speaker notes.

![Lumen Arc title on laptop](docs/images/lumen-laptop-title.png)

![Lumen Arc KPI on phone](docs/images/lumen-phone-kpi.png)

## For AI agents

See **[AGENTS.md](./AGENTS.md)** and **[schema/deck.schema.json](./schema/deck.schema.json)**.

## Develop

```bash
npm run typecheck
npm test          # build + Playwright (3 viewports)
```

## Worlds

Swappable modules under `worlds/` implement the `WorldModule` interface (`worlds/types.ts`). PR 1 ships **dark-space** (procedural particles, bloom, helix path). For talks without scenery, set `meta.world: clean`; see `examples/clean-demo.yaml` and [worlds/README.md](./worlds/README.md).

## License

MIT — see [LICENSE](./LICENSE).