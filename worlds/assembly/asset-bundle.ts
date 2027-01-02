/**
 * Built as its own script (`engine/world-assembly.js`) and inlined only into assembly decks,
 * so other worlds do not carry these models, textures and styles.
 */
import factory from "./assets/factory.bin";
import floor from "./assets/floor.jpg";
import floorNormal from "./assets/floor-normal.jpg";
import floorRough from "./assets/floor-rough.jpg";
import hallLight from "./assets/hall-light.hdr";
import sky from "./assets/sky.jpg";
import type { AssemblyAssetUrls } from "./asset-store.js";
import { ASSEMBLY_CSS } from "./theme.js";

const urls: AssemblyAssetUrls = { factory, floor, floorNormal, floorRough, hallLight, sky };
globalThis.__LIVE_DECK_ASSEMBLY_ASSETS__ = urls;

const style = document.createElement("style");
style.textContent = ASSEMBLY_CSS;
document.head.appendChild(style);
