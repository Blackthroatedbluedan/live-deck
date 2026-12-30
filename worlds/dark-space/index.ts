import * as THREE from "three";
import type { WorldModule, WorldStop } from "../types.js";
import { fitCameraToBox } from "../../src/engine/camera-fit.js";

const PALETTE = [0x6ee7ff, 0xa78bfa, 0xf472b6, 0x34d399, 0xfbbf24];

export const darkSpaceWorld: WorldModule = {
  id: "dark-space",
  displayName: "Dark space",

  build(scene, stopCount, options = {}) {
    const seed = options.seed ?? 42;
    const rng = mulberry32(seed);

    scene.background = new THREE.Color(0x020208);
    scene.fog = new THREE.FogExp2(0x020208, 0.012);

    const amb = new THREE.AmbientLight(0x404060, 0.35);
    scene.add(amb);

    const stops: WorldStop[] = [];
    const path = buildHelixPath(stopCount, rng);

    addStarfield(scene, 12000, rng);
    addNebulaPlanes(scene, rng);

    for (let i = 0; i < stopCount; i++) {
      const t = stopCount <= 1 ? 0.5 : i / (stopCount - 1);
      const point = path.getPoint(t);
      const tangent = path.getTangent(t).normalize();

      const group = new THREE.Group();
      group.position.copy(point);
      group.lookAt(point.clone().add(tangent));

      const color = PALETTE[i % PALETTE.length]!;
      const core = makeGlowingCore(color, rng);
      group.add(core);

      const ring = makeOrbitRing(color, 2.2 + rng() * 0.8);
      ring.rotation.x = Math.PI / 2 + (rng() - 0.5) * 0.4;
      group.add(ring);

      const satellites = makeSatellites(color, 3 + Math.floor(rng() * 3), rng);
      group.add(satellites);

      scene.add(group);

      const bounds = new THREE.Box3().setFromObject(group);
      bounds.expandByScalar(1.8);

      stops.push({
        index: i,
        id: `stop-${i}`,
        focus: point.clone(),
        bounds,
        group,
      });
    }

    const fill = new THREE.DirectionalLight(0xc4d4ff, 0.9);
    fill.position.set(12, 20, 8);
    scene.add(fill);

    const rim = new THREE.DirectionalLight(0xff88cc, 0.35);
    rim.position.set(-15, -5, -10);
    scene.add(rim);

    return stops;
  },

  tick(elapsed, activeIndex, stops) {
    const t = elapsed * 0.001;
    for (let i = 0; i < stops.length; i++) {
      const g = stops[i]?.group;
      if (!g) continue;
      const active = i === activeIndex;
      g.rotation.y = t * (active ? 0.35 : 0.12) + i * 0.7;
      const ring = g.children[1];
      if (ring) ring.rotation.z = t * (active ? 0.5 : 0.15);
    }
  },

  getCameraPose(stop, viewport) {
    return fitCameraToBox(stop.bounds, stop.focus, viewport, { margin: 1.15, minDistance: 4 });
  },
};

function buildHelixPath(count: number, rng: () => number): THREE.CatmullRomCurve3 {
  const points: THREE.Vector3[] = [];
  const radius = 14 + count * 0.4;
  const height = 8 + count * 1.2;
  const loops = 1.1 + count * 0.08;
  const steps = Math.max(count, 8);

  for (let i = 0; i < steps; i++) {
    const u = i / (steps - 1);
    const angle = u * Math.PI * 2 * loops;
    const r = radius * (0.85 + 0.15 * Math.sin(u * Math.PI * 3));
    points.push(
      new THREE.Vector3(
        Math.cos(angle) * r + (rng() - 0.5) * 2,
        u * height - height / 2 + (rng() - 0.5) * 1.5,
        Math.sin(angle) * r + (rng() - 0.5) * 2,
      ),
    );
  }
  return new THREE.CatmullRomCurve3(points);
}

function makeGlowingCore(color: number, rng: () => number): THREE.Mesh {
  const geo = new THREE.IcosahedronGeometry(0.9 + rng() * 0.3, 1);
  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 1.8,
    metalness: 0.2,
    roughness: 0.35,
  });
  return new THREE.Mesh(geo, mat);
}

function makeOrbitRing(color: number, radius: number): THREE.Mesh {
  const geo = new THREE.TorusGeometry(radius, 0.04, 8, 64);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.65,
  });
  return new THREE.Mesh(geo, mat);
}

function makeSatellites(color: number, n: number, rng: () => number): THREE.Group {
  const g = new THREE.Group();
  const box = new THREE.BoxGeometry(0.15, 0.15, 0.15);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: color,
    emissiveIntensity: 0.8,
  });
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(box, mat);
    const a = (i / n) * Math.PI * 2;
    const r = 1.2 + rng() * 0.6;
    m.position.set(Math.cos(a) * r, (rng() - 0.5) * 0.8, Math.sin(a) * r);
    g.add(m);
  }
  return g;
}

function addStarfield(scene: THREE.Scene, count: number, rng: () => number) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = 80 + rng() * 120;
    const theta = rng() * Math.PI * 2;
    const phi = Math.acos(2 * rng() - 1);
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
    positions[i * 3 + 2] = r * Math.cos(phi);
    const b = 0.5 + rng() * 0.5;
    colors[i * 3] = b;
    colors[i * 3 + 1] = b * (0.85 + rng() * 0.15);
    colors[i * 3 + 2] = b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size: 0.35,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    sizeAttenuation: true,
    depthWrite: false,
  });
  scene.add(new THREE.Points(geo, mat));
}

function addNebulaPlanes(scene: THREE.Scene, rng: () => number) {
  for (let i = 0; i < 6; i++) {
    const geo = new THREE.PlaneGeometry(40 + rng() * 30, 40 + rng() * 30);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setHSL(0.55 + rng() * 0.2, 0.6, 0.08 + rng() * 0.05),
      transparent: true,
      opacity: 0.12 + rng() * 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((rng() - 0.5) * 50, (rng() - 0.5) * 30, -30 - rng() * 40);
    mesh.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
    scene.add(mesh);
  }
}

function mulberry32(a: number) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}