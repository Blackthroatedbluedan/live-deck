/**
 * Built as its own script (`engine/world-golf.js`) and inlined only into golf decks,
 * so other worlds do not carry these textures.
 */
import bark from "./assets/bark.jpg";
import boulder from "./assets/boulder.bin";
import cypressSpray from "./assets/cypress-spray.png";
import fescue from "./assets/fescue.png";
import rockDark from "./assets/rock-dark.jpg";
import rockDarkNormal from "./assets/rock-dark-normal.jpg";
import rockOchre from "./assets/rock-ochre.jpg";
import sand from "./assets/sand.jpg";
import skyBand from "./assets/sky-band.jpg";
import skyLight from "./assets/sky-light.hdr";
import turfRough from "./assets/turf-rough.jpg";
import turfShort from "./assets/turf-short.jpg";
import waterNormals from "./assets/water-normal-512.jpg";
import type { GolfAssetUrls } from "./asset-store.js";

const urls: GolfAssetUrls = {
  bark,
  boulder,
  cypressSpray,
  fescue,
  rockDark,
  rockDarkNormal,
  rockOchre,
  sand,
  skyBand,
  skyLight,
  turfRough,
  turfShort,
  waterNormals,
};

globalThis.__LIVE_DECK_GOLF_ASSETS__ = urls;
