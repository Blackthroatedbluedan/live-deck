import type { WorldModule } from "../../worlds/types.js";
import { assemblyWorld } from "../../worlds/assembly/index.js";
import { cleanWorld } from "../../worlds/clean/index.js";
import { darkSpaceWorld } from "../../worlds/dark-space/index.js";
import { golfWorld } from "../../worlds/golf/index.js";
import { officeWorld } from "../../worlds/office/index.js";

const worlds: Record<string, WorldModule> = {
  [darkSpaceWorld.id]: darkSpaceWorld,
  [golfWorld.id]: golfWorld,
  [cleanWorld.id]: cleanWorld,
  [assemblyWorld.id]: assemblyWorld,
  [officeWorld.id]: officeWorld,
};

export function getWorld(id: string): WorldModule {
  const w = worlds[id];
  if (!w) {
    throw new Error(`Unknown world "${id}". Available: ${Object.keys(worlds).join(", ")}`);
  }
  return w;
}

export function listWorlds(): string[] {
  return Object.keys(worlds);
}