import * as THREE from "three";
import type { OfficeAssets, StreetName } from "./asset-store.js";
import { blockAt, GRID, GROUND_Y, isPark, KERB, onPlazaFloor, PLANTERS, splitAtCut, streetCentresX, streetCentresZ, STREET } from "./city-plan.js";

const PAINTS = [0xf4f5f5, 0xe9ecee, 0xc9d0d5, 0x8d979f, 0x3b444d, 0x20262c, 0x2a5f9e, 0xa83a32, 0xd8b04a, 0x2f7a6b];
const CLOTHES = [0xe8e2d6, 0x3d5a80, 0xc96f4a, 0x4b5563, 0x6b8f71, 0xd9a441, 0x8e5a6b, 0x9fb3c8, 0x2b2f36];
const PAVEMENT = GROUND_Y + KERB;
/** Traffic leaves the scene behind the outer blocks and comes back at the other end. */
const TRAFFIC_REACH = 300;

interface Placed {
  x: number;
  y: number;
  z: number;
  turn: number;
  color?: number;
}

interface Mover extends Placed {
  name: StreetName;
  speed: number;
}

export interface StreetLife {
  group: THREE.Group;
  tick(seconds: number): void;
}

function matrixOf({ x, y, z, turn }: Placed, out: THREE.Matrix4): THREE.Matrix4 {
  return out.makeRotationY(turn).setPosition(x, y, z);
}

/** Soft dark patch under a vehicle; traffic moves, so it cannot use the one-off shadow map. */
function contactShadow(count: number): THREE.InstancedMesh {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vPatch;
      void main() {
        vPatch = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vPatch;
      void main() {
        vec2 edge = 1.0 - smoothstep(0.62, 1.0, abs(vPatch));
        gl_FragColor = vec4(0.02, 0.025, 0.035, edge.x * edge.y * 0.62);
      }`,
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material, count);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return mesh;
}

export function createStreetLife(assets: OfficeAssets, rng: () => number): StreetLife {
  const group = new THREE.Group();
  group.name = "street-life";
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)]!;
  const still: Record<StreetName, Placed[]> = { car: [], suv: [], bus: [], lamp: [], bench: [], walker: [], stander: [] };
  const movers: Mover[] = [];
  const road = GROUND_Y + 0.01;
  const avenues = streetCentresX();
  const streets = streetCentresZ();
  const half = STREET / 2;

  for (const x of avenues.filter((value) => Math.abs(value) < 130)) {
    for (const side of [-1, 1]) {
      // One speed per lane, so nobody drives through the car in front.
      const speed = side * (7 + rng() * 3);
      for (let i = 0; i < 9; i++) {
        const name = rng() < 0.1 ? "bus" : rng() < 0.4 ? "suv" : "car";
        movers.push({ name, x: x + side * 1.95, y: road, z: (i / 9) * TRAFFIC_REACH * 2 + rng() * 26, turn: (side * Math.PI) / 2, speed, color: pick(PAINTS) });
      }
    }
  }
  for (const [lanes, along] of [[avenues, streets], [streets, avenues]] as const) {
    const upright = lanes === avenues;
    for (const lane of lanes.filter((value) => Math.abs(value) < 130)) {
      for (let k = 0; k < along.length - 1; k++) {
        const low = Math.min(along[k]!, along[k + 1]!) + half;
        const high = Math.max(along[k]!, along[k + 1]!) - half;
        if (Math.abs((low + high) / 2) > 170) continue;
        const place = (side: number, across: number, at: number, name: StreetName) =>
          still[name].push(
            upright
              ? { x: lane + side * across, y: road, z: at, turn: (side * Math.PI) / 2, color: pick(PAINTS) }
              : { x: at, y: road, z: lane + side * across, turn: side > 0 ? 0 : Math.PI, color: pick(PAINTS) },
          );
        for (const side of [-1, 1]) {
          for (let at = low + 9; at < high - 8; at += 6.1) if (rng() < 0.42) place(side, half - 1.35, at, rng() < 0.35 ? "suv" : "car");
          // Cross traffic waits at its stop line while the avenues flow.
          if (!upright) for (let q = 0; q < 1 + Math.floor(rng() * 2.4); q++) place(side, 1.95, side > 0 ? high - 7.6 - q * 6 : low + 7.6 + q * 6, "car");
        }
      }
    }
  }

  for (let column = -2; column <= 2; column++) {
    for (let row = -2; row <= Math.min(3, GRID.back); row++) {
      const { x0, x1, z0, z1 } = blockAt(column, row);
      for (let x = x0 + 10; x < x1; x += 20.8) {
        still.lamp.push({ x, y: PAVEMENT, z: z1 - 0.9, turn: Math.PI }, { x, y: PAVEMENT, z: z0 + 0.9, turn: 0 });
      }
      const count = column === 0 && row === 0 ? 46 : isPark(column, row) ? 12 : 9;
      for (let i = 0; i < count; i++) {
        const plaza = count > 12;
        const edge = rng() < 0.5 ? x0 + 2.6 : x1 - 2.6;
        const x = plaza ? x0 + 4 + rng() * (x1 - x0 - 8) : edge + (rng() - 0.5) * 2;
        const z = plaza ? -14 + rng() * 31 : z0 + 3 + rng() * (z1 - z0 - 6);
        if (plaza && !onPlazaFloor(x, z, 0.5)) continue;
        const turn = rng() * Math.PI * 2;
        const color = pick(CLOTHES);
        if (rng() < 0.6) still.walker.push({ x, y: PAVEMENT, z, turn, color });
        else {
          // Two people talking.
          still.stander.push({ x, y: PAVEMENT, z, turn, color });
          still.stander.push({ x: x + Math.cos(turn) * 0.95, y: PAVEMENT, z: z - Math.sin(turn) * 0.95, turn: turn + Math.PI, color: pick(CLOTHES) });
        }
      }
    }
  }
  for (const bed of PLANTERS.filter((r) => r.z0 > 0)) {
    const facing = bed.z0 < 11 ? 1 : -1;
    for (const t of [0.3, 0.7]) still.bench.push({ x: bed.x0 + (bed.x1 - bed.x0) * t, y: PAVEMENT, z: facing > 0 ? bed.z1 + 0.6 : bed.z0 - 0.6, turn: facing > 0 ? 0 : Math.PI });
  }

  const material = new THREE.MeshStandardMaterial({
    map: assets.atlasColor,
    roughnessMap: assets.atlasArm,
    metalnessMap: assets.atlasArm,
    roughness: 1,
    metalness: 1,
    vertexColors: true,
    // The occlusion stream stores sqrt(v / 4); doubling it here gives a soft sqrt(v).
    color: new THREE.Color(2, 2, 2),
    envMapIntensity: 1.3,
  });
  const matrix = new THREE.Matrix4();
  const tint = new THREE.Color();
  const instanced = (name: StreetName, placed: readonly Placed[]): THREE.InstancedMesh => {
    const source = assets.street[name];
    const geometry = new THREE.BufferGeometry();
    for (const key of ["position", "normal", "uv"]) geometry.setAttribute(key, source.getAttribute(key));
    const light = source.getAttribute("light") as THREE.BufferAttribute;
    const shade = new Uint8Array(light.count * 3);
    for (let i = 0; i < light.count; i++) for (let c = 0; c < 3; c++) shade[i * 3 + c] = light.array[i * 4 + c]!;
    geometry.setAttribute("color", new THREE.BufferAttribute(shade, 3, true));
    geometry.setIndex(source.index);
    const mesh = new THREE.InstancedMesh(geometry, material, placed.length);
    placed.forEach((item, i) => {
      mesh.setMatrixAt(i, matrixOf(item, matrix));
      mesh.setColorAt(i, tint.setHex(item.color ?? 0xffffff));
    });
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  for (const [name, placed] of Object.entries(still) as [StreetName, Placed[]][]) {
    for (const part of splitAtCut(placed)) {
      const mesh = instanced(name, part);
      mesh.castShadow = true;
      mesh.computeBoundingSphere();
    }
  }

  const parked = [...still.car, ...still.suv];
  const patches = contactShadow(movers.length + parked.length);
  const patch = (item: Placed, length: number) => matrixOf({ ...item, y: GROUND_Y + 0.05 }, matrix).scale(new THREE.Vector3(length, 1, length > 8 ? 3.6 : 2.7));
  parked.forEach((item, i) => patches.setMatrixAt(movers.length + i, patch(item, 5.5)));
  group.add(patches);

  const traffic = (["car", "suv", "bus"] as const).flatMap((name) => {
    const own = movers.filter((mover) => mover.name === name);
    if (own.length === 0) return [];
    const mesh = instanced(name, own);
    mesh.frustumCulled = false;
    return [{ mesh, own, length: name === "bus" ? 12.8 : 5.5 }];
  });

  const tick = (seconds: number) => {
    let k = 0;
    for (const { mesh, own, length } of traffic) {
      own.forEach((mover, i) => {
        const travelled = mover.z - mover.speed * seconds;
        const span = TRAFFIC_REACH * 2;
        const now = { ...mover, z: (((travelled % span) + span) % span) - TRAFFIC_REACH };
        mesh.setMatrixAt(i, matrixOf(now, matrix));
        patches.setMatrixAt(k++, patch(now, length));
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    patches.instanceMatrix.needsUpdate = true;
  };
  tick(0);
  return { group, tick };
}
