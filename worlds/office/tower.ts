import * as THREE from "three";
import type { ChartFrame, WorldTickContext } from "../types.js";
import type { OfficeAssets, RoomData, RoomName, SurfaceData } from "./asset-store.js";
import { PaneBuilder } from "./glass.js";
import { createFurnitureMaterials, createSurfaceMaterial, exposeInterior, surfaceTileSize } from "./materials.js";
import { DEPTH, HALF_WIDTH, SLAB, type Level } from "./tower-plan.js";

/** Interiors nearer than this use the detailed furniture. */
const NEAR_DISTANCE = 30;
/** The glass board hangs this far behind the cut, behind the chart. */
const BOARD_Z = -2.05;
const BOARD_MARGIN = 0.16;

interface Floor {
  level: Level;
  near: THREE.Object3D[];
  far: THREE.Object3D[];
  board?: Board;
}

export interface Tower {
  group: THREE.Group;
  top: number;
  /** Sizes the glass board on a stop's floor to the chart in front of it. */
  placeBoard(stop: number, extentAt: (z: number) => THREE.Box2): void;
  /** Fits the whole board, frame included, into a given rectangle. */
  frameBoard(stop: number, frame: ChartFrame): void;
  update(ctx: WorldTickContext): void;
}

interface RoomKit {
  surfaces: { geometry: THREE.BufferGeometry; material: THREE.Material; floor: boolean; edge: boolean }[];
  data: RoomData;
}

function surfaceGeometry(data: SurfaceData, tileSize: number): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(data.position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(data.normal, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(data.tile.map((v) => v / tileSize), 2));
  geometry.setAttribute("light", new THREE.Float32BufferAttribute(data.light, 2));
  return geometry;
}

function roomKit(name: RoomName, assets: OfficeAssets): RoomKit {
  const data = assets.rooms[name];
  return {
    data,
    surfaces: Object.entries(data.surfaces).map(([surface, geometry]) => ({
      geometry: surfaceGeometry(geometry, surfaceTileSize(surface)),
      material: createSurfaceMaterial(surface, assets, data.lightmap),
      floor: geometry.normal[1] === 1 && Math.abs(geometry.position[1]!) < 0.2,
      edge: surface === "section",
    })),
  };
}

interface Board {
  group: THREE.Group;
  place(extent: THREE.Box2): void;
  frame(frame: ChartFrame): void;
  show(amount: number): void;
}

/** Smoked-glass board in a thin brass frame. The room shows through it, and white labels still read. */
function createBoard(): Board {
  const group = new THREE.Group();
  group.name = "glass-board";
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: 0x1d1713, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
  );
  const brass = new THREE.MeshStandardMaterial({ color: 0xc79a4b, roughness: 0.35, metalness: 0.85, transparent: true });
  const bars = Array.from({ length: 4 }, () => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), brass));
  group.add(glass, ...bars);
  const rail = 0.035;
  const size = (width: number, height: number) => {
    glass.scale.set(width, height, 1);
    bars.forEach((bar, i) => {
      const side = i % 2 === 0 ? 1 : -1;
      if (i < 2) {
        bar.scale.set(width + rail, rail, rail);
        bar.position.set(0, (side * height) / 2, 0);
      } else {
        bar.scale.set(rail, height + rail, rail);
        bar.position.set((side * width) / 2, 0, 0);
      }
    });
  };
  return {
    group,
    place(extent) {
      const centre = extent.getCenter(new THREE.Vector2());
      const inner = extent.getSize(new THREE.Vector2()).addScalar(BOARD_MARGIN * 2);
      group.position.set(centre.x, centre.y, BOARD_Z);
      group.quaternion.identity();
      size(inner.x, inner.y);
    },
    frame({ centre, quaternion, width, height }) {
      group.position.copy(centre);
      group.quaternion.copy(quaternion);
      size(width - rail, height - rail);
    },
    show(amount) {
      group.visible = amount > 0.01;
      glass.material.opacity = 0.45 * amount;
      brass.opacity = amount;
    },
  };
}

export function createTower(levels: readonly Level[], boardStops: readonly boolean[], assets: OfficeAssets, reflection: THREE.CubeTexture, rng: () => number): Tower {
  const group = new THREE.Group();
  group.name = "office-tower";
  const furniture = createFurnitureMaterials(assets);
  const kits = new Map<RoomName, RoomKit>();
  const panes = new PaneBuilder(rng);
  const corner = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  const floors = levels.map((level): Floor => {
    let kit = kits.get(level.room);
    if (!kit) {
      kit = roomKit(level.room, assets);
      kits.set(level.room, kit);
    }
    const { data } = kit;
    const storey = new THREE.Group();
    storey.position.y = level.y;
    group.add(storey);
    for (const surface of kit.surfaces) {
      const mesh = new THREE.Mesh(surface.geometry, surface.material);
      mesh.userData.chartFloor = surface.floor;
      mesh.userData.floorEdge = surface.edge;
      storey.add(mesh);
    }
    const near: THREE.Object3D[] = [];
    const far: THREE.Object3D[] = [];
    for (const [detail, material] of [[data.solid, furniture.solid], [data.foliage, furniture.foliage]] as const) {
      if (!detail) continue;
      near.push(new THREE.Mesh(detail.near, material));
      far.push(new THREE.Mesh(detail.far, material));
    }
    storey.add(...near, ...far);
    const board = level.stop !== undefined && boardStops[level.stop] ? createBoard() : undefined;
    if (board) {
      board.group.userData.chartBoard = level.stop;
      group.add(board.group);
    }

    for (const pane of data.glass) panes.add(pane.map(([x, y, z]) => corner(x!, y! + level.y, z!)), 1);
    if (level.room !== "roof") {
      const base = level.y - SLAB + 0.02;
      const height = data.clear + SLAB;
      panes.wall(corner(-HALF_WIDTH + 0.02, base, -DEPTH), corner(-HALF_WIDTH + 0.02, base, 0), height, 10, 0.72);
      panes.wall(corner(HALF_WIDTH - 0.02, base, 0), corner(HALF_WIDTH - 0.02, base, -DEPTH), height, 10, 0.72);
      panes.wall(corner(-5.5, base, -DEPTH + 0.02), corner(-HALF_WIDTH, base, -DEPTH + 0.02), height, 3, 0.72);
      panes.wall(corner(HALF_WIDTH, base, -DEPTH + 0.02), corner(5.5, base, -DEPTH + 0.02), height, 3, 0.72);
    }
    return { level, near, far, board };
  });

  group.add(panes.build(reflection));

  const roof = levels[levels.length - 1]!;
  const bulk = new THREE.Mesh(
    new THREE.BoxGeometry(HALF_WIDTH * 2, roof.y, DEPTH),
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
  );
  // Opaque bulk of the building, drawn only into the sun's shadow map.
  bulk.position.set(0, roof.y / 2, -DEPTH / 2);
  bulk.castShadow = true;
  group.add(bulk);

  let active = 0;
  let left = -1;
  const smooth = THREE.MathUtils.smoothstep;
  return {
    group,
    top: roof.y,
    placeBoard(stop, extentAt) {
      floors.find(({ level }) => level.stop === stop)?.board?.place(extentAt(BOARD_Z));
    },
    frameBoard(stop, frame) {
      floors.find(({ level }) => level.stop === stop)?.board?.frame(frame);
    },
    update({ cameraPosition: camera, activeIndex, flying, flightProgress }) {
      if (activeIndex !== active) {
        left = active;
        active = activeIndex;
      }
      exposeInterior(camera.z);
      for (const { level, near, far, board } of floors) {
        const arriving = level.stop === activeIndex;
        const dy = camera.y - level.y - 2;
        const distance = Math.hypot(camera.x, dy, camera.z + 5);
        const detailed = distance < NEAR_DISTANCE && (arriving || Math.abs(dy) < 3.4);
        for (const mesh of near) mesh.visible = detailed;
        for (const mesh of far) mesh.visible = !detailed;
        if (!board) continue;
        if (arriving) board.show(flying ? smooth(flightProgress, 0.66, 0.92) : 1);
        else board.show(flying && level.stop === left ? 1 - smooth(flightProgress, 0.05, 0.3) : 0);
      }
    },
  };
}
