/**
 * Inlined only into assembly decks (see engine/world-assembly.js).
 */
import clerestoryBand from "./assets/clerestory-band.jpg";
import floorConcrete from "./assets/floor-concrete.jpg";
import floorLane from "./assets/floor-lane.jpg";
import metalPanel from "./assets/metal-panel.jpg";
import warehouseLight from "./assets/warehouse-light.hdr";
import boxSmall from "./assets/models/box-small.glb";
import boxWide from "./assets/models/box-wide.glb";
import catwalk from "./assets/models/catwalk.glb";
import conveyorEnd from "./assets/models/conveyor-end.glb";
import conveyorLong from "./assets/models/conveyor-long.glb";
import conveyorMid from "./assets/models/conveyor-mid.glb";
import crane from "./assets/models/crane.glb";
import displayFrame from "./assets/models/display-frame.glb";
import machine from "./assets/models/machine.glb";
import machineBed from "./assets/models/machine-bed.glb";
import robotArmA from "./assets/models/robot-arm-a.glb";
import robotArmB from "./assets/models/robot-arm-b.glb";
import structureHigh from "./assets/models/structure-high.glb";
import structureTruss from "./assets/models/structure-truss.glb";
import structureWall from "./assets/models/structure-wall.glb";
import structureWindowWide from "./assets/models/structure-window-wide.glb";
import type { AssemblyAssetUrls } from "./asset-store.js";

const urls: AssemblyAssetUrls = {
  clerestoryBand,
  floorConcrete,
  floorLane,
  metalPanel,
  warehouseLight,
  models: {
    boxSmall,
    boxWide,
    catwalk,
    conveyorEnd,
    conveyorLong,
    conveyorMid,
    crane,
    displayFrame,
    machine,
    machineBed,
    robotArmA,
    robotArmB,
    structureHigh,
    structureTruss,
    structureWall,
    structureWindowWide,
  },
};

globalThis.__LIVE_DECK_ASSEMBLY_ASSETS__ = urls;