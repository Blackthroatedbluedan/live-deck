import * as THREE from "three";
import type { OfficeAssets } from "./asset-store.js";
import { blockAt, GROUND_Y, KERB, PLANTER_HEIGHT, PLANTERS, POOLS } from "./city-plan.js";
import { MeshBuilder } from "./mesh-builder.js";
import { DEPTH, HALF_WIDTH } from "./tower-plan.js";

const FLOOR = GROUND_Y + KERB;

/** Granite bands, reflecting pools and planters, and the outline of the half that was cut away. */
export function createPlaza(assets: OfficeAssets): THREE.Group {
  const group = new THREE.Group();
  group.name = "plaza";
  const { x0, x1, z0, z1 } = blockAt(0, 0);
  const granite = new THREE.Color(0x8d8f92);
  const dark = new THREE.Color(0x6d7075);
  const pale = new THREE.Color(0xf3efe6);
  const soil = new THREE.Color(0x4a3a2e);

  const inlay = new MeshBuilder();
  const y = FLOOR + 0.012;
  for (let x = -28; x <= 28; x += 7) inlay.floor(x - 0.22, z0 + 4, x + 0.22, z1 - 4, y, 3, granite);
  for (let z = z0 + 4; z <= z1 - 3.9; z += 7) inlay.floor(x0 + 3, z - 0.22, x1 - 3, z + 0.22, y, 3, granite);
  inlay.floor(-HALF_WIDTH, 0, HALF_WIDTH, DEPTH, y + 0.006, 3, dark);
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
    const x = side * (HALF_WIDTH - 1.1);
    const z = 1.6 + i * 5.2;
    inlay.floor(x - 0.42, z - 0.42, x + 0.42, z + 0.42, y + 0.014, 3, pale);
  }

  const line = new MeshBuilder();
  const brass = new THREE.Color(0xe2b766);
  const w = 0.13;
  const top = y + 0.03;
  for (const side of [-1, 1]) line.floor(side * HALF_WIDTH - w, 0, side * HALF_WIDTH + w, DEPTH + w, top, 1, brass);
  line.floor(-HALF_WIDTH - w, DEPTH - w, HALF_WIDTH + w, DEPTH + w, top, 1, brass);

  const stone = new MeshBuilder();
  const rim = (r: { x0: number; z0: number; x1: number; z1: number }, height: number, t: number) => {
    stone.box(r.x0, r.z1 - t, r.x1, r.z1, FLOOR, FLOOR + height, 3, pale);
    stone.box(r.x0, r.z0, r.x1, r.z0 + t, FLOOR, FLOOR + height, 3, pale);
    stone.box(r.x0, r.z0 + t, r.x0 + t, r.z1 - t, FLOOR, FLOOR + height, 3, pale);
    stone.box(r.x1 - t, r.z0 + t, r.x1, r.z1 - t, FLOOR, FLOOR + height, 3, pale);
  };
  const water = new MeshBuilder();
  for (const pool of POOLS) {
    rim(pool, 0.42, 0.45);
    water.floor(pool.x0 + 0.45, pool.z0 + 0.45, pool.x1 - 0.45, pool.z1 - 0.45, FLOOR + 0.3, 5, new THREE.Color(1, 1, 1));
  }
  for (const bed of PLANTERS) {
    rim(bed, PLANTER_HEIGHT, 0.2);
    stone.floor(bed.x0 + 0.2, bed.z0 + 0.2, bed.x1 - 0.2, bed.z1 - 0.2, FLOOR + PLANTER_HEIGHT - 0.1, 3, soil);
  }

  const add = (builder: MeshBuilder, material: THREE.Material, castShadow: boolean) => {
    const mesh = new THREE.Mesh(builder.build(), material);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  const offset = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  add(inlay, new THREE.MeshStandardMaterial({ map: assets.tiles.pavers, roughness: 0.6, vertexColors: true, ...offset }), false);
  add(line, new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.5, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), false);
  add(stone, new THREE.MeshStandardMaterial({ map: assets.tiles.concrete, roughness: 0.7, vertexColors: true }), true);
  add(water, new THREE.MeshStandardMaterial({ color: 0x3f6f78, roughness: 0.04, metalness: 0.55, envMapIntensity: 1.5 }), false);
  return group;
}
