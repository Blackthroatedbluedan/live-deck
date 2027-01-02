/**
 * Built as its own script (`engine/world-office.js`) and inlined only into office decks.
 * The files come from scripts/bake-office-assets.py.
 */
import atlasArm from "./assets/atlas-arm.webp";
import atlasColor from "./assets/atlas-color.webp";
import facade001Arm from "./assets/facade001-arm.webp";
import facade001 from "./assets/facade001.webp";
import facade006Arm from "./assets/facade006-arm.webp";
import facade006 from "./assets/facade006.webp";
import facade018aArm from "./assets/facade018a-arm.webp";
import facade018a from "./assets/facade018a.webp";
import facade019aArm from "./assets/facade019a-arm.webp";
import facade019a from "./assets/facade019a.webp";
import facade021aArm from "./assets/facade021a-arm.webp";
import facade021a from "./assets/facade021a.webp";
import facade023aArm from "./assets/facade023a-arm.webp";
import facade023a from "./assets/facade023a.webp";
import lightBoardroom from "./assets/light-boardroom.webp";
import lightLab from "./assets/light-lab.webp";
import lightLibrary from "./assets/light-library.webp";
import lightLobby from "./assets/light-lobby.webp";
import lightLounge from "./assets/light-lounge.webp";
import lightOpenplan from "./assets/light-openplan.webp";
import lightOps from "./assets/light-ops.webp";
import lightRoof from "./assets/light-roof.webp";
import lightStudio from "./assets/light-studio.webp";
import meshes from "./assets/meshes.bin";
import skyBand from "./assets/sky-band.webp";
import skyLight from "./assets/sky-light.hdr";
import sprays from "./assets/sprays.webp";
import tileAsphalt from "./assets/tile-asphalt.webp";
import tileBrick from "./assets/tile-brick.webp";
import tileCarpet from "./assets/tile-carpet.webp";
import tileConcrete from "./assets/tile-concrete.webp";
import tileGrass from "./assets/tile-grass.webp";
import tileOak from "./assets/tile-oak.webp";
import tileParquet from "./assets/tile-parquet.webp";
import tilePavers from "./assets/tile-pavers.webp";
import tileTerrazzo from "./assets/tile-terrazzo.webp";
import tileTravertine from "./assets/tile-travertine.webp";
import tileWalnut from "./assets/tile-walnut.webp";
import type { OfficeAssetUrls } from "./asset-store.js";

const urls: OfficeAssetUrls = {
  atlasArm,
  atlasColor,
  meshes,
  skyBand,
  skyLight,
  sprays,
  facades: {
    facade001: { color: facade001, arm: facade001Arm },
    facade006: { color: facade006, arm: facade006Arm },
    facade018a: { color: facade018a, arm: facade018aArm },
    facade019a: { color: facade019a, arm: facade019aArm },
    facade021a: { color: facade021a, arm: facade021aArm },
    facade023a: { color: facade023a, arm: facade023aArm },
  },
  lightmaps: {
    lobby: lightLobby,
    openplan: lightOpenplan,
    boardroom: lightBoardroom,
    studio: lightStudio,
    lab: lightLab,
    lounge: lightLounge,
    library: lightLibrary,
    ops: lightOps,
    roof: lightRoof,
  },
  tiles: {
    asphalt: tileAsphalt,
    brick: tileBrick,
    carpet: tileCarpet,
    concrete: tileConcrete,
    grass: tileGrass,
    oak: tileOak,
    parquet: tileParquet,
    pavers: tilePavers,
    terrazzo: tileTerrazzo,
    travertine: tileTravertine,
    walnut: tileWalnut,
  },
};

globalThis.__LIVE_DECK_OFFICE_ASSETS__ = urls;
