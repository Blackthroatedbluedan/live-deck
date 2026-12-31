import * as THREE from "three";
import type { WorldModule, WorldStop } from "../types.js";
import { computePanelCamera } from "../../src/engine/panel-camera.js";
import { getSoftStarTexture } from "../../src/engine/soft-star-texture.js";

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
    const chartStopMask = options.chartStopMask ?? [];
    const CHART_STAGE_CLEAR_R = 5.4;
    const rng = mulberry32(seed);
    env = {};

    scene.background = new THREE.Color(0x06061a);
    scene.fog = new THREE.FogExp2(0x0a0a24, 0.0028);

    scene.add(new THREE.AmbientLight(0x3a3a66, 0.62));

    const path = buildJourneyPath(stopCount, rng);
    env.farStars = addStarLayer(scene, 7000, 100, 240, 0.22, rng, 0);
    env.nearStars = addStarLayer(scene, 1800, 40, 90, 0.38, rng, 0.12);
    env.foreground = addStarLayer(scene, 220, 10, 35, 0.55, rng, 0.28);
    env.nebulae = addColorNebulae(scene, rng);
    env.flybys = addFlybyRocks(scene, path, rng);

    const stops: WorldStop[] = [];

    for (let i = 0; i < stopCount; i++) {
      const t = stopCount <= 1 ? 0.5 : i / (stopCount - 1);
      const point = path.getPoint(t);
      const tangent = path.getTangent(t).normalize();
      const group = new THREE.Group();
      group.position.copy(point);
      group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tangent);

      const color = PALETTE[i % PALETTE.length]!;
      const kind = i % 6;
      const scale = 0.45 + rng() * 0.25;

      const panelMount = new THREE.Group();
      group.add(panelMount);

      const chartMount = new THREE.Group();
      chartMount.name = "chart-mount";
      chartMount.position.set(0, -0.15, 0.5);
      chartMount.scale.setScalar(0.48);
      chartMount.quaternion.copy(group.quaternion).invert();
      group.add(chartMount);

      const backdrop = new THREE.Mesh(
        new THREE.CircleGeometry(1.35, 48),
        new THREE.MeshBasicMaterial({
          color: 0x02040c,
          transparent: true,
          opacity: 0.52,
          depthWrite: false,
        }),
      );
      backdrop.position.set(0, 0, -0.45);
      panelMount.add(backdrop);

      const decor = new THREE.Group();
      decor.name = "stop-decor";
      decor.position.set(2.6, -0.25, -0.85);
      decor.scale.setScalar(0.92);
      if (chartStopMask[i]) {
        const planar = Math.hypot(decor.position.x, decor.position.z);
        if (planar < CHART_STAGE_CLEAR_R) {
          const push = CHART_STAGE_CLEAR_R / Math.max(planar, 0.15);
          decor.position.x *= push;
          decor.position.z *= push;
        }
        decor.position.y = Math.min(decor.position.y, -0.85);
      }
      group.add(decor);
      buildStopStructure(decor, kind, color, scale, rng);

      scene.add(group);

      const bounds = new THREE.Box3().setFromCenterAndSize(point, new THREE.Vector3(8, 8, 8));

      stops.push({
        index: i,
        id: `stop-${i}`,
        focus: point.clone(),
        bounds,
        group,
        panelMount,
        chartMount,
        accent: color,
        chartStop: chartStopMask[i],
      });
    }

    const key = new THREE.DirectionalLight(0xc8d8ff, 0.75);
    key.position.set(18, 24, 12);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x5544aa, 0.22);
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

    const starDim =
      ctx.scatterStageActive && ctx.chartStageActive
        ? 0.08
        : ctx.chartStageActive
          ? 0.22
          : 1;
    if (env.farStars?.material instanceof THREE.PointsMaterial) {
      env.farStars.material.opacity = 0.22 * starDim;
    }
    if (env.nearStars?.material instanceof THREE.PointsMaterial) {
      env.nearStars.material.opacity = 0.38 * starDim;
    }
    if (env.foreground?.material instanceof THREE.PointsMaterial) {
      env.foreground.material.opacity = 0.55 * starDim;
    }

    for (let i = 0; i < stops.length; i++) {
      const g = stops[i]?.group;
      if (!g) continue;
      const active = i === ctx.activeIndex;
      const pulse = active ? 1 : 0.55;
      const decor = g.getObjectByName("stop-decor");
      const mount = stops[i]?.panelMount;
      const chartStop = stops[i]?.chartStop;
      if (decor) {
        decor.visible = !(active && chartStop);
      }
      if (active && decor && decor.visible && !ctx.flying) {
        decor.rotation.y = t * 0.14 + i * 0.9;
        decor.rotation.x = Math.sin(t * 0.45 + i) * 0.06;
      }
      if (active && mount && !ctx.flying) {
        mount.position.y = Math.sin(t * 0.55 + i * 1.1) * 0.06;
        mount.position.x = Math.cos(t * 0.38 + i) * 0.04;
      } else if (mount) {
        mount.position.set(0, 0, 0);
      }
      g.traverse((ch) => {
        if (ch instanceof THREE.Mesh && ch.material instanceof THREE.MeshStandardMaterial) {
          ch.material.emissiveIntensity = (active ? 1.75 : 0.85) * pulse;
        }
      });
    }
  },

  getCameraPose(stop, viewport) {
    const mount = stop.panelMount ?? stop.group!;
    return computePanelCamera(mount, stop.group!, viewport, viewport.panelPx).pose;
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
    emissiveIntensity: intensity * 0.55,
    metalness: 0.25,
    roughness: 0.55,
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
    map: getSoftStarTexture(),
    vertexColors: true,
    transparent: true,
    opacity: 0.55 + parallax * 0.15,
    sizeAttenuation: true,
    depthWrite: false,
    alphaTest: 0.02,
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
  const hues = [0.62, 0.72, 0.78];
  for (let i = 0; i < 5; i++) {
    const geo = new THREE.PlaneGeometry(90 + rng() * 50, 90 + rng() * 50);
    const hue = hues[i % hues.length]! + (rng() - 0.5) * 0.05;
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setHSL(hue, 0.45, 0.06 + rng() * 0.03),
      transparent: true,
      opacity: 0.055 + rng() * 0.04,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    const depth = -95 - rng() * 45;
    mesh.position.set((rng() - 0.5) * 90, (rng() - 0.5) * 55, depth);
    mesh.rotation.set(rng() * 0.4, rng() * Math.PI, rng() * 0.3);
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