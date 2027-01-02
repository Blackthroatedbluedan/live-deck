import * as THREE from "three";
import type { OfficeAssets } from "./asset-store.js";
import { blockAt, GRID, GROUND_Y, isPark, KERB, PLANTER_HEIGHT, PLANTERS, splitAtCut } from "./city-plan.js";

const CARDS = 120;
const VARIANTS = 3;

interface TreeShape {
  trunk: THREE.BufferGeometry;
  crown: THREE.BufferGeometry;
}

/** Broadleaf street tree about 8 m tall: a few leafy masses, each a shell of leaf-cluster cards. */
function createShape(rng: () => number): TreeShape {
  const masses = Array.from({ length: 6 }, (_, i) => {
    const angle = (i / 5) * Math.PI * 2 + rng();
    const out = i === 5 ? 0 : 1.25 + rng() * 0.5;
    return {
      centre: new THREE.Vector3(Math.cos(angle) * out, i === 5 ? 6.5 : 4.5 + rng() * 1.3, Math.sin(angle) * out),
      radius: i === 5 ? 1.5 : 1.25 + rng() * 0.45,
    };
  });

  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const middle = new THREE.Vector3(0, 5, 0);
  for (let i = 0; i < CARDS; i++) {
    const mass = masses[i % masses.length]!;
    const direction = new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 0.75, rng() * 2 - 1).normalize();
    const centre = mass.centre.clone().addScaledVector(direction, mass.radius * (0.35 + 0.65 * Math.sqrt(rng())));
    const facing = direction.clone().add(new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5)).normalize();
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), facing);
    const size = 0.95 + rng() * 0.55;
    const spin = rng() * Math.PI * 2;
    const u0 = rng() < 0.5 ? 0 : 0.5;
    const v0 = rng() < 0.5 ? 0 : 0.5;
    const base = position.length / 3;
    for (let c = 0; c < 4; c++) {
      const a = spin + (c * Math.PI) / 2 + Math.PI / 4;
      const p = new THREE.Vector3(Math.cos(a), Math.sin(a), 0).multiplyScalar(size * Math.SQRT2).applyQuaternion(turn).add(centre);
      const n = p.clone().sub(mass.centre).normalize().multiplyScalar(0.8).add(p.clone().sub(middle).normalize()).normalize();
      // Inner and lower leaves sit in the crown's own shade.
      const depth = THREE.MathUtils.clamp(p.distanceTo(mass.centre) / (mass.radius * 1.35), 0, 1);
      const height = THREE.MathUtils.clamp((p.y - 3) / 4.6, 0, 1);
      const shade = (0.5 + 0.5 * depth) * (0.62 + 0.38 * height);
      position.push(p.x, p.y, p.z);
      normal.push(n.x, n.y, n.z);
      uv.push(u0 + (c === 1 || c === 2 ? 0 : 0.5), v0 + (c < 2 ? 0.5 : 0));
      color.push(shade, shade, shade);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const crown = new THREE.BufferGeometry();
  crown.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  crown.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  crown.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  crown.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  crown.setIndex(index);
  return { trunk: createTrunk(masses.map((m) => m.centre)), crown };
}

function createTrunk(tips: readonly THREE.Vector3[]): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  const limb = (from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number) => {
    const sides = 7;
    const base = position.length / 3;
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    for (const [p, r] of [[from, r0], [to, r1]] as const) {
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        const n = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).applyQuaternion(turn);
        position.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
        normal.push(n.x, n.y, n.z);
      }
    }
    for (let k = 0; k < sides; k++) {
      const n = (k + 1) % sides;
      index.push(base + k, base + sides + k, base + sides + n, base + k, base + sides + n, base + n);
    }
  };
  const fork = new THREE.Vector3(0.05, 2.5, -0.04);
  limb(new THREE.Vector3(0, -0.2, 0), fork, 0.2, 0.14);
  for (const tip of tips) limb(fork, tip, 0.1, 0.03);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setIndex(index);
  return geometry;
}

interface Spot {
  x: number;
  z: number;
  scale: number;
}

/** Height of the middle of an unscaled crown. */
const CROWN_MIDDLE = 4.9;

function treeSpots(rng: () => number): Spot[] {
  const spots: Spot[] = [];
  const add = (x: number, z: number, scale: number) => spots.push({ x: x + (rng() - 0.5) * 0.8, z: z + (rng() - 0.5) * 0.8, scale });
  for (let column = -GRID.columns + 1; column < GRID.columns; column++) {
    for (let row = -GRID.front; row <= GRID.back - 1; row++) {
      const { x0, x1, z0, z1 } = blockAt(column, row);
      const tower = column === 0 && row === 0;
      for (let x = x0 + 5; x <= x1 - 4; x += 10.4) {
        // Keep the plaza axis and the cut face of the tower clear.
        if (!(tower && Math.abs(x) < 22)) add(x, z1 - 1.7, 0.78 + rng() * 0.25);
        if (Math.abs(column) <= 2) add(x, z0 + 1.7, 0.78 + rng() * 0.25);
      }
      if (isPark(column, row)) {
        const lawns = 11;
        for (let i = 0; i < lawns; i++) {
          const x = x0 + 8 + rng() * (x1 - x0 - 16);
          const z = z0 + 8 + rng() * (z1 - z0 - 16);
          if (Math.abs(x - (x0 + x1) / 2) < 5 || Math.abs(z - (z0 + z1) / 2) < 5) continue;
          if (Math.abs(x) < 13 && row === -1) continue;
          add(x, z, 0.85 + rng() * 0.45);
        }
      }
      if (tower) for (const side of [-1, 1]) for (const z of [-22, -12, -2, 8]) add(side * 25.5, z, 0.85 + rng() * 0.2);
    }
  }
  return spots;
}

/** Planter shrubs are small crowns sunk into the soil. */
function shrubSpots(rng: () => number): Spot[] {
  return PLANTERS.flatMap(({ x0, x1, z0, z1 }) => {
    const count = Math.round((x1 - x0) / 1.25);
    return Array.from({ length: count }, (_, i) => ({ x: x0 + ((i + 0.5) / count) * (x1 - x0), z: (z0 + z1) / 2 + (rng() - 0.5) * 0.3, scale: 0.27 + rng() * 0.1 }));
  });
}

export function createTrees(assets: OfficeAssets, rng: () => number): THREE.Group {
  const group = new THREE.Group();
  group.name = "trees";
  const spots = treeSpots(rng);
  const crownMaterial = new THREE.MeshStandardMaterial({
    map: assets.sprays,
    vertexColors: true,
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    roughness: 0.85,
    color: 0xf2ffd6,
  });
  crownMaterial.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      // Mip levels thin the leaves out, so lift alpha with distance to keep crowns full.
      .replace(
        "#include <alphatest_fragment>",
        /* glsl */ `
        vec2 texels = vMapUv * 1024.0;
        float level = max(0.0, 0.5 * log2(max(dot(dFdx(texels), dFdx(texels)), dot(dFdy(texels), dFdy(texels)))));
        diffuseColor.a *= 1.0 + level * 0.28;
        #include <alphatest_fragment>`,
      )
      // Leaves lit from behind glow a little instead of turning black.
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n normal = normalize(vNormal);")
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.1, 0.13, 0.03);");
  };
  const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x6d5b4b, roughness: 0.95 });

  const tint = new THREE.Color();
  for (let v = 0; v < VARIANTS; v++) {
    const own = spots.filter((_, i) => i % VARIANTS === v);
    const shape = createShape(rng);
    for (const part of splitAtCut(own)) {
      const crowns = new THREE.InstancedMesh(shape.crown, crownMaterial, part.length);
      const trunks = new THREE.InstancedMesh(shape.trunk, trunkMaterial, part.length);
      part.forEach(({ x, z, scale }, i) => {
        const matrix = new THREE.Matrix4().compose(
          new THREE.Vector3(x, GROUND_Y + KERB, z),
          new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rng() * Math.PI * 2),
          new THREE.Vector3(scale, scale * (0.92 + rng() * 0.2), scale),
        );
        crowns.setMatrixAt(i, matrix);
        trunks.setMatrixAt(i, matrix);
        crowns.setColorAt(i, tint.setHSL(0.2 + rng() * 0.07, 0.25 + rng() * 0.2, 0.74 + rng() * 0.16));
      });
      for (const mesh of [crowns, trunks]) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
      }
      group.add(crowns, trunks);
    }
    if (v > 0) continue;

    const shrubs = shrubSpots(rng);
    const bushes = new THREE.InstancedMesh(shape.crown, crownMaterial, shrubs.length);
    shrubs.forEach(({ x, z, scale }, i) => {
      const y = GROUND_Y + KERB + PLANTER_HEIGHT + 0.3 - CROWN_MIDDLE * scale;
      bushes.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rng() * 6.3), new THREE.Vector3(scale, scale, scale)));
      bushes.setColorAt(i, tint.setHSL(0.23 + rng() * 0.06, 0.3, 0.72 + rng() * 0.12));
    });
    bushes.castShadow = bushes.receiveShadow = true;
    bushes.computeBoundingSphere();
    group.add(bushes);
  }
  return group;
}
