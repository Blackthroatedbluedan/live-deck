import * as THREE from "three";
import { FACADE_NAMES, type FacadeName, type OfficeAssets } from "./asset-store.js";
import { BLOCK_D, BLOCK_W, blockAt, GRID, GROUND_Y, isPark, KERB, STREET, streetCentresX, streetCentresZ, type Block } from "./city-plan.js";
import { MeshBuilder } from "./mesh-builder.js";
import { createPlaza } from "./plaza.js";

interface FacadeSpec {
  /** Metres covered by one texture repeat. */
  width: number;
  height: number;
  tints: readonly number[];
  trim: readonly number[];
  glassy: boolean;
}

const FACADES: Record<FacadeName, FacadeSpec> = {
  facade001: { width: 30, height: 36, tints: [0xffffff, 0xe6ecf6, 0xffefdf], trim: [0xdfe5e8, 0x9aa6ae], glassy: true },
  facade006: { width: 27, height: 29, tints: [0xffffff, 0xf4fbff], trim: [0xf1f0ea, 0xe6e9ea], glassy: true },
  facade018a: { width: 24, height: 21.6, tints: [0xffe6d8, 0xffffff, 0xffd9bd], trim: [0xe6d5c2, 0xcdb7a2], glassy: false },
  facade019a: { width: 24, height: 21.6, tints: [0xffffff, 0xfff3e0], trim: [0xded9cf, 0xbfc2c2], glassy: false },
  facade021a: { width: 40, height: 46, tints: [0xfff6e6, 0xffffff, 0xffe9cf], trim: [0xe8dcc4, 0xd9cdb8], glassy: false },
  facade023a: { width: 30, height: 33, tints: [0xffffff, 0xe6eeff], trim: [0x59616a, 0x8b959d], glassy: true },
};

const ROOF_COLOURS = [0xbdbab2, 0xa9aaa8, 0xd0ccc2, 0x8f9496, 0x9aa98c];

interface CityBuilders {
  facades: Record<FacadeName, MeshBuilder>;
  plain: MeshBuilder;
}

interface Footprint {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

function pick<T>(rng: () => number, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length)]!;
}

/** One stack of facade between two heights, with roof, parapet, corner piers and floor bands. */
function addTier(b: CityBuilders, rng: () => number, f: Footprint, y0: number, y1: number, name: FacadeName, tint: THREE.Color, trim: THREE.Color, detail: boolean) {
  const spec = FACADES[name];
  const offset: [number, number] = [Math.floor(rng() * 8) / 8, Math.floor(rng() * 6) / 6];
  const split = Math.min(y1, 16);
  if (y0 < split) b.facades[name].sides(f.x0, f.z0, f.x1, f.z1, y0, split, spec.width, spec.height, tint, offset, 0.62, 1);
  if (y1 > Math.max(split, y0)) b.facades[name].sides(f.x0, f.z0, f.x1, f.z1, Math.max(split, y0), y1, spec.width, spec.height, tint, offset);

  b.plain.floor(f.x0, f.z0, f.x1, f.z1, y1, 6, new THREE.Color(pick(rng, ROOF_COLOURS)));
  const t = 0.45;
  const out = 0.22;
  const top = y1 + 1.15;
  b.plain.box(f.x0 - out, f.z1 - t, f.x1 + out, f.z1 + out, y1 - 0.7, top, 4, trim);
  b.plain.box(f.x0 - out, f.z0 - out, f.x1 + out, f.z0 + t, y1 - 0.7, top, 4, trim);
  b.plain.box(f.x0 - out, f.z0 + t, f.x0 + t, f.z1 - t, y1 - 0.7, top, 4, trim);
  b.plain.box(f.x1 - t, f.z0 + t, f.x1 + out, f.z1 - t, y1 - 0.7, top, 4, trim);
  if (!detail) return;

  for (const x of [f.x0, f.x1]) {
    for (const z of [f.z0, f.z1]) b.plain.sides(x - 0.45, z - 0.45, x + 0.45, z + 0.45, y0, y1, 4, 4, trim);
  }
  if (spec.glassy) {
    // Vertical fins catch the sun and give the glass some depth.
    const pitch = spec.width / 10;
    for (let x = f.x0 + pitch; x < f.x1 - 1; x += pitch) {
      b.plain.sides(x - 0.07, f.z1, x + 0.07, f.z1 + 0.38, y0, y1, 4, 4, trim);
    }
    for (let z = f.z0 + pitch; z < f.z1 - 1; z += pitch) {
      b.plain.sides(f.x0 - 0.38, z - 0.07, f.x0, z + 0.07, y0, y1, 4, 4, trim);
      b.plain.sides(f.x1, z - 0.07, f.x1 + 0.38, z + 0.07, y0, y1, 4, 4, trim);
    }
  } else {
    for (let y = y0 + 7.2; y < y1 - 3; y += 14.4) b.plain.box(f.x0 - 0.3, f.z0 - 0.3, f.x1 + 0.3, f.z1 + 0.3, y - 0.3, y + 0.15, 4, trim);
  }
}

function addRooftop(b: CityBuilders, rng: () => number, f: Footprint, y: number) {
  const w = f.x1 - f.x0;
  const d = f.z1 - f.z0;
  const house = new THREE.Color(0xc4c4bf);
  const metal = new THREE.Color(0x9aa2a6);
  const cx = f.x0 + w * (0.35 + rng() * 0.3);
  const cz = f.z0 + d * (0.35 + rng() * 0.3);
  const hw = Math.min(5, w * 0.22);
  const hd = Math.min(4, d * 0.22);
  b.plain.box(cx - hw, cz - hd, cx + hw, cz + hd, y, y + 3.2 + rng() * 1.5, 4, house);
  for (let i = 0; i < 5; i++) {
    const x = f.x0 + 2 + rng() * (w - 6);
    const z = f.z0 + 2 + rng() * (d - 5);
    b.plain.box(x, z, x + 1.4 + rng() * 2.2, z + 1.2 + rng() * 1.6, y, y + 1 + rng() * 1.3, 4, metal);
  }
}

function addBuilding(b: CityBuilders, rng: () => number, f: Footprint, height: number, detail: boolean) {
  const name = pick(rng, FACADE_NAMES);
  const spec = FACADES[name];
  const tint = new THREE.Color(pick(rng, spec.tints));
  const trim = new THREE.Color(pick(rng, spec.trim));
  const ground = GROUND_Y + KERB;
  const w = f.x1 - f.x0;
  const d = f.z1 - f.z0;

  // Shop floor: recessed dark glass under a continuous canopy.
  const shop = ground + 5;
  const glass = new THREE.Color(0xc6cbd6);
  b.facades.facade001.sides(f.x0 + 0.5, f.z0 + 0.5, f.x1 - 0.5, f.z1 - 0.5, ground, shop, 18, 30, glass, [0, 0], 0.55, 0.9);
  b.plain.box(f.x0 - 0.9, f.z0 - 0.9, f.x1 + 0.9, f.z1 + 0.9, shop - 0.35, shop + 0.25, 4, trim);
  if (detail) {
    for (let x = f.x0 + 0.3; x <= f.x1; x += (w - 0.6) / Math.max(2, Math.round(w / 6))) {
      for (const z of [f.z0 + 0.3, f.z1 - 0.3]) b.plain.sides(x - 0.3, z - 0.3, x + 0.3, z + 0.3, ground, shop, 4, 4, trim);
    }
  }

  let tier = f;
  let y = shop + 0.25;
  const tiers = height > 46 ? 3 : height > 26 ? 2 : 1;
  const cuts = tiers === 3 ? [0.42 + rng() * 0.12, 0.8 + rng() * 0.08, 1] : tiers === 2 ? [0.55 + rng() * 0.25, 1] : [1];
  for (const cut of cuts) {
    const top = ground + height * cut;
    addTier(b, rng, tier, y, top, name, tint, trim, detail);
    y = top;
    if (cut === 1) break;
    const inset = { x: w * (0.05 + rng() * 0.07), z: d * (0.05 + rng() * 0.08) };
    const skew = rng() < 0.4 ? 0 : 1;
    tier = { x0: tier.x0 + inset.x, x1: tier.x1 - inset.x * (1 + skew * 0.6), z0: tier.z0 + inset.z * (1 + skew * 0.4), z1: tier.z1 - inset.z };
  }
  addRooftop(b, rng, tier, y);
  if (height > 90 && rng() < 0.6) {
    const mx = (tier.x0 + tier.x1) / 2;
    const mz = (tier.z0 + tier.z1) / 2;
    b.plain.sides(mx - 0.25, mz - 0.25, mx + 0.25, mz + 0.25, y, y + 16, 4, 4, new THREE.Color(0xd7dbde));
  }
}

/** Neighbours stay below the tower's roof, so it stands out; a downtown cluster rises further back. */
function buildingHeight(rng: () => number, x: number, z: number): number {
  const downtown = Math.exp(-((x + 110) ** 2 + (z + 300) ** 2) / 22000) + 0.8 * Math.exp(-((x - 200) ** 2 + (z + 250) ** 2) / 14000);
  const away = THREE.MathUtils.smoothstep(Math.hypot(x, z + 10), 110, 300);
  return 13 + rng() * 15 + away * (rng() * 14 + downtown * (30 + rng() * 80));
}

function fillBlock(b: CityBuilders, rng: () => number, block: Block, detail: boolean) {
  const gap = 2.4;
  const margin = 4.2;
  const splits = pick(rng, [[2, 2], [3, 2], [2, 1], [3, 1], [1, 2]] as const);
  const [nx, nz] = splits;
  const w = (BLOCK_W - margin * 2 - gap * (nx - 1)) / nx;
  const d = (BLOCK_D - margin * 2 - gap * (nz - 1)) / nz;
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const x0 = block.x0 + margin + i * (w + gap);
      const z0 = block.z0 + margin + j * (d + gap);
      const pull = { x: rng() * 2, z: rng() * 2 };
      addBuilding(b, rng, { x0: x0 + pull.x, x1: x0 + w - pull.x * 0.5, z0: z0 + pull.z * 0.5, z1: z0 + d - pull.z }, buildingHeight(rng, x0 + w / 2, z0 + d / 2), detail);
    }
  }
}

/** Plain stacks far out that melt into the haze. */
function addSkyline(b: CityBuilders, rng: () => number) {
  for (let i = 0; i < 230; i++) {
    const angle = rng() * Math.PI * 2;
    const radius = 430 + rng() * 420;
    const x = Math.sin(angle) * radius;
    const z = -Math.cos(angle) * radius - 60;
    const ridge = 0.5 + 0.5 * Math.sin(angle * 3 + 1.1) * Math.sin(angle * 7.3);
    const height = 24 + rng() * 46 + ridge * ridge * rng() * 130;
    const w = 18 + rng() * 26;
    const d = 18 + rng() * 26;
    const name = pick(rng, FACADE_NAMES);
    const spec = FACADES[name];
    b.facades[name].sides(x - w / 2, z - d / 2, x + w / 2, z + d / 2, GROUND_Y, height, spec.width, spec.height, new THREE.Color(pick(rng, spec.tints)));
    b.plain.floor(x - w / 2, z - d / 2, x + w / 2, z + d / 2, height, 6, new THREE.Color(0xb9bab8));
    if (rng() < 0.5) b.plain.box(x - w / 4, z - d / 4, x + w / 4, z + d / 4, height, height + 6 + rng() * 14, 6, new THREE.Color(0xc7cbcc));
  }
}

function createStreets(assets: OfficeAssets): THREE.Group {
  const group = new THREE.Group();
  const white = new THREE.Color(1, 1, 1);
  const asphalt = new MeshBuilder();
  asphalt.floor(-900, -900, 900, 900, GROUND_Y, 7, white);
  const pavement = new MeshBuilder();
  const lawn = new MeshBuilder();
  const paint = new MeshBuilder();
  const kerb = new THREE.Color(1.1, 1.1, 1.08);

  for (let column = -GRID.columns; column <= GRID.columns; column++) {
    for (let row = -GRID.front; row <= GRID.back; row++) {
      const { x0, x1, z0, z1 } = blockAt(column, row);
      pavement.box(x0, z0, x1, z1, GROUND_Y, GROUND_Y + KERB, 3, kerb);
      if (!isPark(column, row)) continue;
      // Lawns between a cross of paths.
      const y = GROUND_Y + KERB + 0.03;
      const edge = 4.5;
      const path = 2.6;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      for (const [ax, bx] of [[x0 + edge, cx - path], [cx + path, x1 - edge]] as const) {
        for (const [az, bz] of [[z0 + edge, cz - path], [cz + path, z1 - edge]] as const) {
          lawn.floor(ax, az, bx, bz, y, 7, white);
          pavement.box(ax - 0.25, az - 0.25, bx + 0.25, az, GROUND_Y + KERB, y + 0.1, 3, kerb);
          pavement.box(ax - 0.25, bz, bx + 0.25, bz + 0.25, GROUND_Y + KERB, y + 0.1, 3, kerb);
          pavement.box(ax - 0.25, az, ax, bz, GROUND_Y + KERB, y + 0.1, 3, kerb);
          pavement.box(bx, az, bx + 0.25, bz, GROUND_Y + KERB, y + 0.1, 3, kerb);
        }
      }
    }
  }

  const y = GROUND_Y + 0.02;
  const xs = streetCentresX();
  const zs = streetCentresZ();
  const half = STREET / 2;
  const line = new THREE.Color(0.9, 0.9, 0.87);
  const yellow = new THREE.Color(0.95, 0.66, 0.16);
  const markings = (along: readonly number[], across: readonly number[], put: (a0: number, a1: number, c0: number, c1: number, color: THREE.Color) => void) => {
    for (const centre of across) {
      for (let i = 0; i < along.length - 1; i++) {
        const [lo, hi] = [Math.min(along[i]!, along[i + 1]!) + half, Math.max(along[i]!, along[i + 1]!) - half];
        for (const side of [-1, 1]) {
          put(lo + 6, hi - 6, centre + side * 0.16 - 0.06, centre + side * 0.16 + 0.06, yellow);
          for (let a = lo + 7; a < hi - 9; a += 6.5) put(a, a + 3, centre + side * 3.6 - 0.07, centre + side * 3.6 + 0.07, line);
          const stop = side > 0 ? [lo + 4.6, lo + 5.1] : [hi - 5.1, hi - 4.6];
          put(stop[0]!, stop[1]!, side > 0 ? centre - half + 0.4 : centre, side > 0 ? centre : centre + half - 0.4, line);
        }
        for (const [s, e] of [[lo + 0.8, lo + 3.8], [hi - 3.8, hi - 0.8]] as const) {
          for (let c = centre - half + 0.7; c < centre + half - 0.5; c += 1.15) put(s, e, c, c + 0.58, line);
        }
      }
    }
  };
  markings(xs, zs, (a0, a1, c0, c1, color) => paint.floor(a0, c0, a1, c1, y, 1, color));
  markings(zs, xs, (a0, a1, c0, c1, color) => paint.floor(c0, a0, c1, a1, y, 1, color));

  const lay = (builder: MeshBuilder, material: THREE.MeshStandardMaterial) => {
    const mesh = new THREE.Mesh(builder.build(), material);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  lay(asphalt, new THREE.MeshStandardMaterial({ map: assets.tiles.asphalt, roughness: 0.93, vertexColors: true }));
  lay(pavement, new THREE.MeshStandardMaterial({ map: assets.tiles.pavers, roughness: 0.88, vertexColors: true }));
  lay(lawn, new THREE.MeshStandardMaterial({ map: assets.tiles.grass, roughness: 1, vertexColors: true }));
  lay(paint, new THREE.MeshStandardMaterial({ roughness: 0.75, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  return group;
}

export function createCity(assets: OfficeAssets, rng: () => number): THREE.Group {
  const city = new THREE.Group();
  city.name = "city";
  const builders: CityBuilders = {
    facades: Object.fromEntries(FACADE_NAMES.map((name) => [name, new MeshBuilder()])) as Record<FacadeName, MeshBuilder>,
    plain: new MeshBuilder(),
  };
  for (let column = -GRID.columns; column <= GRID.columns; column++) {
    for (let row = -GRID.front; row <= GRID.back; row++) {
      if ((column === 0 && row === 0) || isPark(column, row)) continue;
      fillBlock(builders, rng, blockAt(column, row), Math.abs(column) <= 2 && row >= -1 && row <= 3);
    }
  }
  addSkyline(builders, rng);

  const add = (builder: MeshBuilder, material: THREE.MeshStandardMaterial) => {
    if (builder.empty) return;
    const mesh = new THREE.Mesh(builder.build(), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    city.add(mesh);
  };
  for (const name of FACADE_NAMES) {
    const { color, arm } = assets.facades[name];
    add(builders.facades[name], new THREE.MeshStandardMaterial({ map: color, roughnessMap: arm, metalnessMap: arm, roughness: 1, metalness: 0.9, vertexColors: true, envMapIntensity: 1.9 }));
  }
  add(builders.plain, new THREE.MeshStandardMaterial({ map: assets.tiles.concrete, roughness: 0.85, vertexColors: true }));
  city.add(createStreets(assets), createPlaza(assets));
  return city;
}
