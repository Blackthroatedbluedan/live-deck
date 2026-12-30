import type { WorldModule } from "../../worlds/types.js";
import { darkSpaceWorld } from "../../worlds/dark-space/index.js";

const worlds: Record<string, WorldModule> = {
  [darkSpaceWorld.id]: darkSpaceWorld,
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