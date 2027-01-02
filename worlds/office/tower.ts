import * as THREE from "three";
import type { WorldTickContext } from "../types.js";
import type { OfficeAssets, RoomData, RoomName, SurfaceData } from "./asset-store.js";
import { PaneBuilder } from "./glass.js";
import { createFurnitureMaterials, createSurfaceMaterial, exposeInterior, surfaceTileSize } from "./materials.js";
import { DEPTH, HALF_WIDTH, SLAB, type Level } from "./tower-plan.js";

/** Interiors nearer than this use the detailed furniture. */
const NEAR_DISTANCE = 30;
const SCREEN = { width: 5.9, height: 3.95, top: 4.24, z: -5.15 };

interface Floor {
  level: Level;
  near: THREE.Object3D[];
  far: THREE.Object3D[];
  screen?: Screen;
}

export interface Tower {
  group: THREE.Group;
  top: number;
  update(ctx: WorldTickContext): void;
}

interface RoomKit {
  surfaces: { geometry: THREE.BufferGeometry; material: THREE.Material; floor: boolean }[];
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
    })),
  };
}

interface Screen {
  group: THREE.Group;
  /** 0 is rolled up under the ceiling, 1 is fully down. */
  lower(amount: number): void;
}

/** Projection screen that comes down behind a chart: mid-toned, so white labels, slate totals and every series colour all stand out. */
function createScreen(): Screen {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 560;
  const ctx = canvas.getContext("2d")!;
  const glow = ctx.createRadialGradient(512, 200, 40, 512, 280, 640);
  glow.addColorStop(0, "#8ba1b4");
  glow.addColorStop(0.5, "#6c8397");
  glow.addColorStop(1, "#445a6e");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1024, 560);
  ctx.fillStyle = "rgba(255, 255, 255, 0.075)";
  for (let x = 32; x < 1024; x += 32) for (let y = 24; y < 560; y += 32) ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
  const sheen = ctx.createLinearGradient(0, 560, 760, 0);
  sheen.addColorStop(0.42, "rgba(255, 255, 255, 0)");
  sheen.addColorStop(0.43, "rgba(255, 255, 255, 0.05)");
  sheen.addColorStop(0.6, "rgba(255, 255, 255, 0.02)");
  sheen.addColorStop(0.61, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, 1024, 560);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;

  const group = new THREE.Group();
  group.name = "display-wall";
  group.position.set(0, SCREEN.top, SCREEN.z);
  const metal = new THREE.MeshStandardMaterial({ color: 0xc3cacf, roughness: 0.32, metalness: 0.9 });
  const housing = new THREE.Mesh(new THREE.BoxGeometry(SCREEN.width + 0.3, 0.17, 0.17), metal);
  housing.position.y = 0.085;
  const sheet = new THREE.Mesh(
    new THREE.PlaneGeometry(SCREEN.width, SCREEN.height).translate(0, -SCREEN.height / 2, 0),
    new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }),
  );
  const weight = new THREE.Mesh(new THREE.BoxGeometry(SCREEN.width + 0.06, 0.055, 0.055), metal);
  group.add(housing, sheet, weight);
  return {
    group,
    lower(amount) {
      sheet.scale.y = Math.max(amount, 0.004);
      weight.position.y = -SCREEN.height * sheet.scale.y;
    },
  };
}

export function createTower(levels: readonly Level[], chartStopMask: readonly boolean[], assets: OfficeAssets, reflection: THREE.CubeTexture, rng: () => number): Tower {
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
    const screen = level.stop !== undefined && chartStopMask[level.stop] ? createScreen() : undefined;
    if (screen) storey.add(screen.group);

    for (const pane of data.glass) panes.add(pane.map(([x, y, z]) => corner(x!, y! + level.y, z!)), 1);
    if (level.room !== "roof") {
      const base = level.y - SLAB + 0.02;
      const height = data.clear + SLAB;
      panes.wall(corner(-HALF_WIDTH + 0.02, base, -DEPTH), corner(-HALF_WIDTH + 0.02, base, 0), height, 10, 0.72);
      panes.wall(corner(HALF_WIDTH - 0.02, base, 0), corner(HALF_WIDTH - 0.02, base, -DEPTH), height, 10, 0.72);
      panes.wall(corner(-5.5, base, -DEPTH + 0.02), corner(-HALF_WIDTH, base, -DEPTH + 0.02), height, 3, 0.72);
      panes.wall(corner(HALF_WIDTH, base, -DEPTH + 0.02), corner(5.5, base, -DEPTH + 0.02), height, 3, 0.72);
    }
    return { level, near, far, screen };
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
    update({ cameraPosition: camera, activeIndex, flying, flightProgress }) {
      if (activeIndex !== active) {
        left = active;
        active = activeIndex;
      }
      exposeInterior(camera.z);
      for (const { level, near, far, screen } of floors) {
        const arriving = level.stop === activeIndex;
        const dy = camera.y - level.y - 2;
        const distance = Math.hypot(camera.x, dy, camera.z + 5);
        const detailed = distance < NEAR_DISTANCE && (arriving || Math.abs(dy) < 3.4);
        for (const mesh of near) mesh.visible = detailed;
        for (const mesh of far) mesh.visible = !detailed;
        if (!screen) continue;
        if (arriving) screen.lower(flying ? smooth(flightProgress, 0.66, 0.92) : 1);
        else screen.lower(flying && level.stop === left ? 1 - smooth(flightProgress, 0.05, 0.3) : 0);
      }
    },
  };
}
