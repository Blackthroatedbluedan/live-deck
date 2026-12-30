import * as THREE from "three";
import type { WorldModule, WorldStop } from "../types.js";
import { fitCameraToBox, panelWorldSize } from "../../src/engine/camera-fit.js";

const PALETTE = [0x6ee7ff, 0xa78bfa, 0xf472b6, 0x34d399, 0xfbbf24, 0xff6b6b, 0x818cf8];

interface EnvLayers {
  farStars?: THREE.Points;
  nearStars?: THREE.Points;
  foreground?: THREE.Points;
  flybys?: THREE.Group;
  nebulae?: THREE.Group;
}

let env: EnvLayers = {};

export const darkSpaceWorld: WorldModule = {
  id: "dark-space",
  displayName: "Dark space",

  build(scene, stopCount, options = {}) {
    const seed = options.seed ?? 42;
    const rng = mulberry32(seed);
    env = {};

    scene.background = new THREE.Color(0x010108);
    scene.fog = new THREE.FogExp2(0x04041a, 0.0085);

    scene.add(new THREE.AmbientLight(0x2a2a44, 0.45));

    const path = buildJourneyPath(stopCount, rng);
    env.farStars = addStarLayer(scene, 9000, 90, 220, 0.18, rng, 0);
    env.nearStars = addStarLayer(scene, 2500, 35, 75, 0.42, rng, 0.15);
    env.foreground = addStarLayer(scene, 400, 8, 28, 0.85, rng, 0.35);
    env.nebulae = addColorNebulae(scene, rng);
    env.flybys = addFlybyRocks(scene, path, rng);

    const stops: WorldStop[] = [];

    for (let i = 0; i < stopCount; i++) {
      const t = stopCount <= 1 ? 0.5 : i / (stopCount - 1);
      const point = path.getPoint(t);
      const tangent = path.getTangent(t).normalize();

      const group = new THREE.Group();
      group.position.copy(point);
      const yaw = Math.atan2(tangent.x, tangent.z);
      group.rotation.set(0, yaw, 0);

      const color = PALETTE[i % PALETTE.length]!;
      const kind = i % 6;
      const scale = 0.75 + rng() * 0.55 + (kind % 3) * 0.2;
      buildStopStructure(group, kind, color, scale, rng);

      const panelMount = new THREE.Group();
      panelMount.position.set(0, 0.35 * scale, 2.1 * scale);
      group.add(panelMount);

      scene.add(group);

      const bounds = new THREE.Box3().setFromObject(group);
      bounds.expandByScalar(0.6 + scale * 0.35);

      stops.push({
        index: i,
        id: `stop-${i}`,
        focus: point.clone().add(new THREE.Vector3(0, 0.2 * scale, 1.2 * scale)),
        bounds,
        group,
        panelMount,
        accent: color,
      });
    }

    const key = new THREE.DirectionalLight(0xddeeff, 1.1);
    key.position.set(18, 24, 12);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x8866ff, 0.45);
    fill.position.set(-20, 8, -14);
    scene.add(fill);

    return stops;
  },

  tick(elapsed, stops, ctx) {
    const t = elapsed * 0.001;
    const cam = ctx.cameraPosition;
    const streak = ctx.warp?.streak ?? 0;

    if (env.farStars) applyStarWarp(env.farStars, cam, ctx.cameraForward, streak * 0.55);
    if (env.nearStars) applyStarWarp(env.nearStars, cam, ctx.cameraForward, streak * 0.95);
    if (env.foreground) {
      applyStarWarp(env.foreground, cam, ctx.cameraForward, streak * 1.35);
      if (streak < 0.05) {
        env.foreground.position.x = cam.x * 0.04;
        env.foreground.position.y = cam.y * 0.03;
        env.foreground.position.z = cam.z * 0.02;
      }
    }

    if (env.nebulae) {
      env.nebulae.rotation.y = t * 0.015;
      const nebPulse = 1 + streak * 0.25;
      env.nebulae.scale.setScalar(nebPulse);
    }
    if (env.flybys) {
      env.flybys.children.forEach((c, i) => {
        c.rotation.y = t * (0.2 + i * 0.05);
        c.position.y += Math.sin(t * 0.8 + i) * 0.002;
      });
    }

    for (let i = 0; i < stops.length; i++) {
      const g = stops[i]?.group;
      if (!g) continue;
      const active = i === ctx.activeIndex;
      const pulse = active ? 1 : 0.55;
      g.rotation.y += (active ? 0.004 : 0.0012) * (i % 2 === 0 ? 1 : -1);
      g.children.forEach((ch) => {
        if (ch instanceof THREE.Mesh && ch.material instanceof THREE.MeshStandardMaterial) {
          ch.material.emissiveIntensity = (active ? 1.6 : 0.9) * pulse;
        }
      });
    }
  },

  getCameraPose(stop, viewport) {
    const base = fitCameraToBox(stop.bounds, stop.focus, viewport, { margin: 1.18, minDistance: 5.5 });
    const dist = base.position.distanceTo(base.target);
    const panel = panelWorldSize(viewport.panelPx, base.fov, dist);
    return fitCameraToBox(stop.bounds, stop.focus, viewport, {
      margin: 1.12,
      minDistance: 5,
      fov: base.fov,
      panelWorld: panel,
    });
  },

  dispose() {
    env = {};
  },
};

function buildJourneyPath(count: number, rng: () => number): THREE.CatmullRomCurve3 {
  const points: THREE.Vector3[] = [];
  const radius = 22 + count * 0.65;
  const height = 14 + count * 1.8;
  const loops = 1.35 + count * 0.12;
  const steps = Math.max(count * 2, 12);

  for (let i = 0; i < steps; i++) {
    const u = i / (steps - 1);
    const angle = u * Math.PI * 2 * loops;
    const r = radius * (0.78 + 0.22 * Math.sin(u * Math.PI * 2.5));
    const wobble = (rng() - 0.5) * 4;
    points.push(
      new THREE.Vector3(
        Math.cos(angle) * r + wobble,
        u * height - height / 2 + Math.sin(u * Math.PI * 4) * 3,
        Math.sin(angle) * r + wobble * 0.6,
      ),
    );
  }
  return new THREE.CatmullRomCurve3(points, false, "centripetal");
}

function buildStopStructure(
  group: THREE.Group,
  kind: number,
  color: number,
  scale: number,
  rng: () => number,
) {
  switch (kind) {
    case 0:
      addGasGiant(group, color, scale, rng);
      break;
    case 1:
      addCrystalCluster(group, color, scale, rng);
      break;
    case 2:
      addTorusStation(group, color, scale);
      break;
    case 3:
      addAsteroidArc(group, color, scale, rng);
      break;
    case 4:
      addTwinMoons(group, color, scale, rng);
      break;
    default:
      addSpire(group, color, scale, rng);
      break;
  }
}

function addGasGiant(group: THREE.Group, color: number, scale: number, rng: () => number) {
  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(1.1 * scale, 32, 32),
    glowMat(color, 1.2),
  );
  group.add(planet);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.65 * scale, 0.06 * scale, 8, 64),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55 }),
  );
  ring.rotation.x = Math.PI / 2.2 + (rng() - 0.5) * 0.4;
  group.add(ring);
}

function addCrystalCluster(group: THREE.Group, color: number, scale: number, rng: () => number) {
  for (let i = 0; i < 5 + Math.floor(rng() * 3); i++) {
    const h = (0.6 + rng() * 1.4) * scale;
    const cry = new THREE.Mesh(new THREE.ConeGeometry(0.22 * scale, h, 4), glowMat(color, 1.4));
    cry.position.set((rng() - 0.5) * 1.4 * scale, h / 2 - 0.3, (rng() - 0.5) * 1.4 * scale);
    cry.rotation.y = rng() * Math.PI;
    group.add(cry);
  }
}

function addTorusStation(group: THREE.Group, color: number, scale: number) {
  const torus = new THREE.Mesh(
    new THREE.TorusGeometry(0.95 * scale, 0.28 * scale, 12, 36),
    glowMat(color, 1.0),
  );
  torus.rotation.x = Math.PI / 2.5;
  group.add(torus);
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.35 * scale, 0), glowMat(0xffffff, 1.8));
  group.add(core);
}

function addAsteroidArc(group: THREE.Group, color: number, scale: number, rng: () => number) {
  const rock = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.85 * scale, 1),
    glowMat(color, 0.95),
  );
  rock.scale.set(1.2, 0.85, 1);
  group.add(rock);
  for (let i = 0; i < 4; i++) {
    const pebble = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.18 * scale, 0),
      glowMat(color, 1.3),
    );
    const a = (i / 4) * Math.PI * 2;
    pebble.position.set(Math.cos(a) * 1.5 * scale, (rng() - 0.5) * 0.4, Math.sin(a) * 1.5 * scale);
    group.add(pebble);
  }
}

function addTwinMoons(group: THREE.Group, color: number, scale: number, rng: () => number) {
  const a = new THREE.Mesh(new THREE.SphereGeometry(0.55 * scale, 24, 24), glowMat(color, 1.3));
  a.position.set(-0.55 * scale, 0.2 * scale, 0);
  const b = new THREE.Mesh(new THREE.SphereGeometry(0.38 * scale, 20, 20), glowMat(0xaaccff, 1.1));
  b.position.set(0.65 * scale, -0.15 * scale, 0.35 * scale);
  group.add(a, b);
  const bridge = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03 * scale, 0.03 * scale, 1.1 * scale, 8),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35 }),
  );
  bridge.rotation.z = Math.PI / 2;
  bridge.position.y = 0.1 * scale;
  group.add(bridge);
  if (rng() > 0.5) bridge.visible = false;
}

function addSpire(group: THREE.Group, color: number, scale: number, _rng: () => number) {
  const spire = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12 * scale, 0.42 * scale, 2.2 * scale, 8),
    glowMat(color, 1.25),
  );
  spire.position.y = 0.6 * scale;
  group.add(spire);
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(0.9 * scale, 0.03 * scale, 6, 48),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5 }),
  );
  halo.rotation.x = Math.PI / 2;
  halo.position.y = 1.5 * scale;
  group.add(halo);
}

function glowMat(color: number, intensity: number) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    metalness: 0.35,
    roughness: 0.4,
  });
}

function addStarLayer(
  scene: THREE.Scene,
  count: number,
  rMin: number,
  rMax: number,
  size: number,
  rng: () => number,
  parallax: number,
): THREE.Points {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = rMin + rng() * (rMax - rMin);
    const theta = rng() * Math.PI * 2;
    const phi = Math.acos(2 * rng() - 1);
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
    positions[i * 3 + 2] = r * Math.cos(phi);
    const hue = 0.55 + rng() * 0.25;
    const col = new THREE.Color().setHSL(hue, 0.35 + rng() * 0.4, 0.55 + rng() * 0.35);
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size,
    vertexColors: true,
    transparent: true,
    opacity: 0.75 + parallax * 0.2,
    sizeAttenuation: true,
    depthWrite: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.userData.parallax = parallax;
  pts.userData.basePositions = new Float32Array(positions);
  pts.userData.baseSize = size;
  pts.userData.streakGain = 6 + parallax * 14;
  scene.add(pts);
  return pts;
}

function applyStarWarp(
  pts: THREE.Points,
  cam: THREE.Vector3,
  forward: THREE.Vector3,
  intensity: number,
) {
  const base = pts.userData.basePositions as Float32Array;
  const attr = pts.geometry.getAttribute("position") as THREE.BufferAttribute;
  const mat = pts.material as THREE.PointsMaterial;
  const baseSize = pts.userData.baseSize as number;
  const gain = pts.userData.streakGain as number;

  if (intensity <= 0.02) {
    attr.array.set(base);
    attr.needsUpdate = true;
    mat.size = baseSize;
    return;
  }

  mat.size = baseSize * (1 + intensity * 7);
  for (let i = 0; i < attr.count; i++) {
    const bx = base[i * 3]!;
    const by = base[i * 3 + 1]!;
    const bz = base[i * 3 + 2]!;
    const dx = bx - cam.x;
    const dy = by - cam.y;
    const dz = bz - cam.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const nx = dx / dist;
    const ny = dy / dist;
    const nz = dz / dist;
    const pull = intensity * gain * (0.35 + dist * 0.02);
    const fx = forward.x * pull * 0.4;
    const fy = forward.y * pull * 0.4;
    const fz = forward.z * pull * 0.4;
    attr.setXYZ(i, bx + nx * pull + fx, by + ny * pull + fy, bz + nz * pull + fz);
  }
  attr.needsUpdate = true;
}

function addColorNebulae(scene: THREE.Scene, rng: () => number): THREE.Group {
  const g = new THREE.Group();
  const hues = [0.58, 0.72, 0.88, 0.95, 0.42];
  for (let i = 0; i < 10; i++) {
    const geo = new THREE.PlaneGeometry(50 + rng() * 40, 50 + rng() * 40);
    const hue = hues[i % hues.length]! + (rng() - 0.5) * 0.08;
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setHSL(hue, 0.75, 0.12 + rng() * 0.06),
      transparent: true,
      opacity: 0.1 + rng() * 0.12,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((rng() - 0.5) * 70, (rng() - 0.5) * 40, -45 - rng() * 50);
    mesh.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * 0.5);
    g.add(mesh);
  }
  scene.add(g);
  return g;
}

function addFlybyRocks(scene: THREE.Scene, path: THREE.CatmullRomCurve3, rng: () => number): THREE.Group {
  const g = new THREE.Group();
  for (let i = 0; i < 16; i++) {
    const t = rng();
    const p = path.getPoint(t);
    const mesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.25 + rng() * 0.55, 0),
      new THREE.MeshStandardMaterial({
        color: 0x8899bb,
        emissive: 0x334466,
        emissiveIntensity: 0.6,
        roughness: 0.8,
      }),
    );
    const offset = new THREE.Vector3((rng() - 0.5) * 12, (rng() - 0.5) * 8, (rng() - 0.5) * 12);
    mesh.position.copy(p).add(offset);
    g.add(mesh);
  }
  scene.add(g);
  return g;
}

function mulberry32(a: number) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}