import * as THREE from "three";
import skySpec from "./coastal-sky.json";

export function coastalHazeColor(): THREE.Color {
  return new THREE.Color(skySpec.fogHex);
}

export function coastalZenithColor(): THREE.Color {
  return new THREE.Color(skySpec.gradientStops[0]!.hex);
}
