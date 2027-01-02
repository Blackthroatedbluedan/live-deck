import type { RoomName } from "./asset-store.js";

export const LOBBY_HEIGHT = 7;
export const STOREY_HEIGHT = 5;
export const SLAB = 0.5;
export const HALF_WIDTH = 10;
export const DEPTH = 14;
const MIN_STOREYS = 7;

type InteriorRoom = Exclude<RoomName, "lobby" | "roof">;

export interface Level {
  room: RoomName;
  /** Finished floor height. */
  y: number;
  /** Slide shown on this floor, if any. */
  stop?: number;
}

const CYCLE: readonly InteriorRoom[] = ["openplan", "studio", "boardroom", "library", "lab", "lounge", "ops"];

/** Rooms that suit a slide type. Unlisted types take the next room in the cycle. */
const PREFERRED: Record<string, InteriorRoom> = {
  bullets: "openplan",
  "two-column": "library",
  quote: "lounge",
  image: "studio",
  section: "lounge",
  kpi: "ops",
  table: "library",
  timeline: "library",
  process: "studio",
  comparison: "boardroom",
  bar: "studio",
  "line-area": "lab",
  pie: "boardroom",
  waterfall: "library",
  scatter: "lab",
  funnel: "lounge",
  gauge: "ops",
  "bar-race": "ops",
};

function roomAfter(previous: RoomName | undefined, next: RoomName | undefined, step: number): InteriorRoom {
  for (let i = 0; i < CYCLE.length; i++) {
    const room = CYCLE[(step + i) % CYCLE.length]!;
    if (room !== previous && room !== next) return room;
  }
  return CYCLE[0]!;
}

/** Ground floor first, roof last. Slides climb the tower in order. */
export function planTower(slideTypes: readonly string[], chartStopMask: readonly boolean[]): Level[] {
  const count = slideTypes.length;
  const roofStop = count > 2 && !chartStopMask[count - 1] ? count - 1 : undefined;
  const interior = Array.from({ length: (roofStop ?? count) - 1 }, (_, i) => i + 1);
  const storeys = Math.max(MIN_STOREYS, interior.length);

  const rooms = new Array<InteriorRoom | undefined>(storeys);
  const stops = new Array<number | undefined>(storeys);
  interior.forEach((stop, i) => {
    const storey = interior.length > 1 ? Math.round((i * (storeys - 1)) / (interior.length - 1)) : Math.floor(storeys / 2);
    const wanted = PREFERRED[slideTypes[stop]!];
    const below = rooms.slice(0, storey).reverse().find((room) => room !== undefined);
    rooms[storey] = wanted && wanted !== below ? wanted : roomAfter(below, undefined, i);
    stops[storey] = stop;
  });
  for (let s = 0; s < storeys; s++) rooms[s] ??= roomAfter(rooms[s - 1], rooms[s + 1], s * 3 + 1);

  const levels: Level[] = [{ room: "lobby", y: 0, stop: 0 }];
  for (let s = 0; s < storeys; s++) levels.push({ room: rooms[s]!, y: LOBBY_HEIGHT + s * STOREY_HEIGHT, stop: stops[s] });
  levels.push({ room: "roof", y: LOBBY_HEIGHT + storeys * STOREY_HEIGHT, stop: roofStop });
  return levels;
}
