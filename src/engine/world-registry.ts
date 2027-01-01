import type { WorldModule } from "../../worlds/types.js";
import { assemblyWorld } from "../../worlds/assembly/index.js";
import { darkSpaceWorld } from "../../worlds/dark-space/index.js";
import { officeWorld } from "../../worlds/office/index.js";

const syncWorlds: Record<string, WorldModule> = {
  [darkSpaceWorld.id]: darkSpaceWorld,
  [assemblyWorld.id]: assemblyWorld,
  [officeWorld.id]: officeWorld,
};

let golfWorldCache: WorldModule | null = null;
let golfWorldPromise: Promise<WorldModule> | null = null;

function loadGolfWorld(): Promise<WorldModule> {
  if (golfWorldCache) return Promise.resolve(golfWorldCache);
  if (!golfWorldPromise) {
    golfWorldPromise = import("../../worlds/golf/index.js").then((m) => {
      golfWorldCache = m.golfWorld;
      return m.golfWorld;
    });
  }
  return golfWorldPromise;
}

export async function resolveWorld(id: string): Promise<WorldModule> {
  if (id === "golf") return loadGolfWorld();
  const w = syncWorlds[id];
  if (!w) {
    throw new Error(
      `Unknown world "${id}". Available: golf, ${Object.keys(syncWorlds).join(", ")}`,
    );
  }
  return w;
}

/** @deprecated Use resolveWorld — kept for sync callers that do not need golf assets. */
export function getWorld(id: string): WorldModule {
  if (id === "golf") {
    throw new Error("Golf world must be loaded with resolveWorld()");
  }
  const w = syncWorlds[id];
  if (!w) {
    throw new Error(`Unknown world "${id}". Available: ${Object.keys(syncWorlds).join(", ")}`);
  }
  return w;
}

export function listWorlds(): string[] {
  return ["golf", ...Object.keys(syncWorlds)];
}