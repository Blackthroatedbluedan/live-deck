# Bright factory (`themeId: bright-factory`): third-party assets

Files live in `worlds/assembly/assets/` and are inlined into assembly decks only. Every source is CC0.
The plant is invented: no real factory, company or brand is depicted.

| File | Source | License |
|------|--------|---------|
| `floor.jpg`, `floor-normal.jpg`, `floor-rough.jpg` | [Poly Haven: concrete_floor_worn_001](https://polyhaven.com/a/concrete_floor_worn_001), lightened | CC0 |
| `hall-light.hdr` | [Poly Haven: hangar_interior](https://polyhaven.com/a/hangar_interior) | CC0 |
| `sky.jpg` | [Poly Haven: kloofendal_48d_partly_cloudy_puresky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | CC0 |
| `factory.bin` | The glTF models below | CC0 |

## Models in `factory.bin`

| Used for | Source | License |
|----------|--------|---------|
| Building shell, high-bay lamps and overhead cranes | [tevy: Factory Hall](https://tevy.dev/models/factory-hall) | CC0 |
| Robot arms, split into joints and repainted | [tevy: Industrial Robot Arm](https://tevy.dev/models/robot-arm) | CC0 |
| Engine blocks on the conveyor, and the hoist | [tevy: Engine Hoist and Stand](https://tevy.dev/models/engine-hoist-stand) | CC0 |
| Packed cartons | [tevy: Stacked Cardboard Boxes](https://tevy.dev/models/cardboard-boxes) | CC0 |
| Production board on the end wall | [tevy: Trackside Video Screen](https://tevy.dev/models/big-screen) | CC0 |
| Conveyor | [tevy: Roller Conveyor Straight](https://tevy.dev/models/conveyor-roller-straight) | CC0 |
| Conveyor ends | [tevy: Conveyor End Stop](https://tevy.dev/models/conveyor-end-stop) | CC0 |
| Forklifts | [tevy: Forklift](https://tevy.dev/models/forklift) | CC0 |
| Machining cells | [tevy: CNC Machine Set](https://tevy.dev/models/cnc-machine-set) | CC0 |
| Control room | [tevy: Factory Control Room](https://tevy.dev/models/control-room) | CC0 |
| Pallet racking | [tevy: Pallet Racking](https://tevy.dev/models/pallet-racking) | CC0 |
| Wrapped pallets | [tevy: Wrapped Pallet Load](https://tevy.dev/models/wrapped-pallet-load) | CC0 |
| Pallets | [tevy: Wooden Pallet](https://tevy.dev/models/wooden-pallet) | CC0 |
| Crates | [tevy: Wooden Crate](https://tevy.dev/models/wooden-crate) | CC0 |
| Workbench | [tevy: Tool Chest and Bench](https://tevy.dev/models/tool-chest-bench) | CC0 |
| Fume hood | [tevy: Fume Hood](https://tevy.dev/models/fume-hood) | CC0 |
| Station gantries | [tevy: Pit Lane Gantry](https://tevy.dev/models/pit-gantry) | CC0 |
| Drums | [tevy: Yellow Steel Drum](https://tevy.dev/models/steel-drum-yellow) | CC0 |
| Cones | [tevy: Traffic Cone](https://tevy.dev/models/traffic-cone) | CC0 |
| Junction cabinet | [tevy: Street Junction Cabinet](https://tevy.dev/models/junction-cabinet) | CC0 |
| Box piles | [tevy: Moving Boxes](https://tevy.dev/models/cardboard-moving-boxes) | CC0 |

The bake script picks a level of detail, trims unused parts, shrinks textures and shifts teal and cyan to steel blue.
It refuses any model whose licence is not CC0.

The packaging tunnel, welding screens, station signs, floor markings, light shafts, sparks and chart stands are procedural.

Rebuild every file with `npm install && pip install pillow numpy && python3 scripts/bake-assembly-assets.py`.
