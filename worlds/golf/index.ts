import * as THREE from "three";
import type { WorldModule, WorldStop, WorldTickContext } from "../types.js";
import { computePanelCamera } from "../../src/engine/panel-camera.js";
import type { SegmentFlightPaths } from "../../src/engine/camera-flight.js";
import { attachStopMounts, mulberry32 } from "../shared/stop-kit.js";

const HOLE_SPACING = 34;
const PALETTE = [0xfbbf24, 0x38bdf8, 0xf97316, 0xe879f9, 0x4ade80, 0xa78bfa];
const WORLD_CHART_CLEAR_R = 30;

let skyMesh: THREE.Mesh | null = null;
let flagCloths: THREE.Mesh[] = [];

export const golfWorld: WorldModule = {
  id: "golf",
  displayName: "Golf course",

  build(scene, stopCount, options = {}) {
    const rng = mulberry32(options.seed ?? 71);
    const chartStopMask = options.chartStopMask ?? [];
    flagCloths = [];

    scene.background = null;
    scene.fog = new THREE.Fog(0xf0dcc8, 70, 320);

    skyMesh = createDuskSky();
    scene.add(skyMesh);
    skyMesh.add(createSunGlow());

    scene.add(new THREE.HemisphereLight(0xfff4d6, 0x4caf6a, 0.72));
    const sun = new THREE.DirectionalLight(0xffd080, 0.95);
    sun.position.set(-50, 58, 42);
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xc8e8ff, 0.42);
    fill.position.set(38, 32, -36);
    scene.add(fill);
    scene.add(new THREE.AmbientLight(0xffeed8, 0.38));

    const courseLen = HOLE_SPACING * stopCount + 55;
    const chartClearWorld: THREE.Vector3[] = [];
    const stops: WorldStop[] = [];
    const spine: THREE.Vector3[] = [];

    for (let i = 0; i < stopCount; i++) {
      const x = i * HOLE_SPACING;
      const z = Math.sin(i * 0.72) * 9 + Math.cos(i * 0.35) * 5 + (rng() - 0.5) * 2;
      const point = new THREE.Vector3(x, 0, z);
      spine.push(point.clone());

      const isChart = chartStopMask[i] ?? false;
      if (isChart) chartClearWorld.push(point.clone());

      const group = new THREE.Group();
      group.position.copy(point);
      const faceCam = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(0, -Math.PI / 2 + i * 0.04, 0),
      );
      group.quaternion.copy(faceCam);

      const { panelMount, chartMount } = attachStopMounts(group, faceCam, 0.48, {
        skipPanelBackdrop: true,
      });
      chartMount.position.set(0, -0.15, 0.5);
      panelMount.position.set(-2.6, 2.55, 5.4);

      const accent = PALETTE[i % PALETTE.length]!;
      if (isChart) {
        addChartScoreboardPad(chartMount);
        addChartStageGreen(group);
        addFlag(group, accent, i, { x: 2.4, z: -2.8 });
      }
      buildHoleScene(group, accent, rng, isChart, i);

      const decor = new THREE.Group();
      decor.name = "stop-decor";
      group.add(decor);

      scene.add(group);
      stops.push({
        index: i,
        id: `hole-${i + 1}`,
        focus: point.clone().add(new THREE.Vector3(-4, 0.35, 6)),
        bounds: new THREE.Box3().setFromCenterAndSize(point, new THREE.Vector3(20, 12, 20)),
        group,
        panelMount,
        chartMount,
        accent,
        chartStop: isChart,
      });
    }

    scene.add(createRollingRough(courseLen, stopCount, rng, chartClearWorld));
    createTreeLine(scene, stopCount, rng, chartClearWorld);
    addFairwayConnectors(scene, spine, chartClearWorld);

    return stops;
  },

  buildSegmentFlight(from, to, fromStop, toStop): SegmentFlightPaths {
    const greenA = fromStop.group!.position;
    const greenB = toStop.group!.position;
    const along = greenB.clone().sub(greenA);
    const dist = along.length() || 1;
    along.normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(along, up).normalize();

    const lowH = 2.4 + Math.min(dist * 0.04, 2.5);
    const teeA = greenA.clone().add(along.clone().multiplyScalar(-10));
    teeA.y = lowH;
    const approachB = greenB.clone().add(along.clone().multiplyScalar(-5));
    approachB.y = lowH + 0.6;
    const mid = greenA.clone().lerp(greenB, 0.42);
    mid.add(side.multiplyScalar(Math.sin(dist * 0.08) * 2.5));
    mid.y = lowH + 1.8;

    const positions = [from.position.clone(), teeA, mid, approachB, to.position.clone()];
    const lookA = fromStop.focus.clone();
    const lookB = toStop.focus.clone();
    const lookMid = lookA.clone().lerp(lookB, 0.5);
    lookMid.y += 0.8;
    const targets = [from.target, lookA, lookMid, lookB, to.target];

    return {
      segment: new THREE.CatmullRomCurve3(positions, false, "centripetal"),
      target: new THREE.CatmullRomCurve3(targets, false, "centripetal"),
    };
  },

  tick(elapsed, stops, ctx: WorldTickContext) {
    const t = elapsed * 0.001;
    for (const cloth of flagCloths) {
      cloth.rotation.y = Math.sin(t * 3.2 + cloth.userData.phase) * 0.28;
      cloth.position.x = cloth.userData.baseX + Math.sin(t * 2.8 + cloth.userData.phase) * 0.08;
    }
    if (skyMesh) skyMesh.position.copy(ctx.cameraPosition);
    for (let i = 0; i < stops.length; i++) {
      const stop = stops[i];
      const decor = stop?.group?.getObjectByName("stop-decor");
      if (decor) {
        decor.visible = i === ctx.activeIndex && !(stop.chartStop && ctx.chartStageActive);
      }
    }
  },

  getCameraPose(stop, viewport) {
    const mount = stop.panelMount ?? stop.group!;
    return computePanelCamera(mount, stop.group!, viewport, viewport.panelPx).pose;
  },

  dispose() {
    skyMesh = null;
    flagCloths = [];
  },
};

function createDuskSky(): THREE.Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, "#ffdd9a");
  g.addColorStop(0.2, "#ffb878");
  g.addColorStop(0.45, "#f2a8c0");
  g.addColorStop(0.72, "#8ec5f0");
  g.addColorStop(1, "#3d6a9a");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(canvas);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(220, 24, 16),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false }),
  );
  return sky;
}

function createSunGlow(): THREE.Group {
  const root = new THREE.Group();
  root.position.set(95, -52, -185);
  const halo = new THREE.Mesh(
    new THREE.CircleGeometry(22, 28),
    new THREE.MeshBasicMaterial({
      color: 0xffd080,
      transparent: true,
      opacity: 0.14,
      fog: false,
      depthWrite: false,
    }),
  );
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(7.5, 24),
    new THREE.MeshBasicMaterial({
      color: 0xfff4d0,
      transparent: true,
      opacity: 0.88,
      fog: false,
      depthWrite: false,
    }),
  );
  root.add(halo, disc);
  return root;
}

function addChartScoreboardPad(chartMount: THREE.Group) {
  const pad = new THREE.Mesh(
    new THREE.CircleGeometry(1.58, 48),
    new THREE.MeshBasicMaterial({
      color: 0x04060c,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      depthTest: false,
    }),
  );
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(0, 0.04, -0.02);
  pad.renderOrder = 6;
  chartMount.add(pad);
}

function nearChartClear(
  pos: THREE.Vector3,
  clears: THREE.Vector3[],
  radius = WORLD_CHART_CLEAR_R,
): boolean {
  for (const c of clears) {
    const dx = pos.x - c.x;
    const dz = pos.z - c.z;
    if (dx * dx + dz * dz < radius * radius) return true;
  }
  return false;
}

function createRollingRough(
  length: number,
  holes: number,
  rng: () => number,
  chartClears: THREE.Vector3[],
): THREE.Group {
  const root = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.PlaneGeometry(length, 130, 1, 1),
    new THREE.MeshStandardMaterial({
      color: 0x4faa5e,
      roughness: 0.92,
      emissive: 0x1e4830,
      emissiveIntensity: 0.1,
    }),
  );
  base.rotation.x = -Math.PI / 2;
  base.position.set(((holes - 1) * HOLE_SPACING) / 2, -0.06, 0);
  root.add(base);

  for (const c of chartClears) {
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(WORLD_CHART_CLEAR_R * 0.92, WORLD_CHART_CLEAR_R * 0.96, 0.36, 32),
      new THREE.MeshStandardMaterial({
        color: 0x58b872,
        roughness: 0.86,
        emissive: 0x224830,
        emissiveIntensity: 0.12,
      }),
    );
    cap.position.set(c.x, 0.08, c.z);
    root.add(cap);
  }

  for (let h = 0; h < holes * 2 + 3; h++) {
    const hx = rng() * length - 15;
    const hz = (rng() - 0.5) * 70;
    const pos = new THREE.Vector3(hx, -0.2, hz);
    if (nearChartClear(pos, chartClears, WORLD_CHART_CLEAR_R + 4)) continue;
    const hill = new THREE.Mesh(
      new THREE.SphereGeometry(6 + rng() * 10, 10, 8),
      new THREE.MeshStandardMaterial({
        color: 0x4cb85c,
        roughness: 0.98,
        flatShading: true,
      }),
    );
    hill.scale.set(1.6, 0.22, 1.2);
    hill.position.copy(pos);
    hill.userData.golfTerrain = true;
    root.add(hill);
  }
  return root;
}

function addChartStageGreen(group: THREE.Group) {
  const lawn = new THREE.Mesh(
    new THREE.CylinderGeometry(7.8, 8.2, 0.22, 36),
    new THREE.MeshStandardMaterial({
      color: 0x62a878,
      roughness: 0.74,
      emissive: 0x1e5030,
      emissiveIntensity: 0.12,
    }),
  );
  lawn.position.set(0, 0.14, 0.35);
  lawn.userData.golfTerrain = false;
  group.add(lawn);
  const apron = new THREE.Mesh(
    new THREE.BoxGeometry(18, 0.12, 14),
    new THREE.MeshStandardMaterial({
      color: 0x4da866,
      roughness: 0.88,
      emissive: 0x1a4028,
      emissiveIntensity: 0.08,
    }),
  );
  apron.position.set(0, 0.06, 2.8);
  group.add(apron);
}

function createTreeLine(
  scene: THREE.Scene,
  holes: number,
  rng: () => number,
  chartClears: THREE.Vector3[],
): THREE.InstancedMesh {
  const trunkGeo = new THREE.CylinderGeometry(0.14, 0.2, 1.2, 6);
  const leafGeo = new THREE.ConeGeometry(1.1, 2.4, 7);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x2f6f3a,
    roughness: 0.95,
    flatShading: true,
    emissive: 0x143820,
    emissiveIntensity: 0.18,
  });
  const count = holes * 14;
  const mesh = new THREE.InstancedMesh(leafGeo, mat, count);
  mesh.castShadow = false;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const x = rng() * holes * HOLE_SPACING;
    const z = (rng() > 0.5 ? 1 : -1) * (22 + rng() * 18);
  if (nearChartClear(new THREE.Vector3(x, 0, z), chartClears, WORLD_CHART_CLEAR_R + 8)) {
      dummy.scale.setScalar(0.0001);
      dummy.position.set(x, -20, z);
    } else {
      dummy.position.set(x, 1.3, z);
      dummy.rotation.y = rng() * Math.PI * 2;
      dummy.scale.setScalar(0.7 + rng() * 0.55);
    }
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.userData.golfTree = true;
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);
  void trunkGeo;
  return mesh;
}

function buildHoleScene(
  group: THREE.Group,
  accent: number,
  rng: () => number,
  chartStop: boolean,
  holeIndex: number,
) {
  if (chartStop) {
    addPuttingGreen(group, true);
    addTeeBox(group, true);
    addWater(group, 7.5, -6.5, rng);
    addBunker(group, 6.5, 5, rng);
    addScatteredTrees(group, rng, true);
    return;
  }

  addFairwayStripes(group, -11, 0);
  addPuttingGreen(group, false);
  addTeeBox(group, false);

  if (holeIndex % 3 === 1) {
    addWater(group, -4.5, 5.5, rng);
  }

  addBunker(group, -3 + rng() * 2, 5 + rng() * 2, rng);
  addBunker(group, -6 + rng() * 2, -4 - rng() * 2, rng);
  addFlag(group, accent, holeIndex);
  addScatteredTrees(group, rng, false);
}

function addFairwayStripes(group: THREE.Group, teeX: number, teeZ: number) {
  const len = 11.5;
  const midX = teeX / 2;
  const matA = new THREE.MeshStandardMaterial({
    color: 0x5cb878,
    roughness: 0.72,
    emissive: 0x286838,
    emissiveIntensity: 0.16,
  });
  const matB = new THREE.MeshStandardMaterial({
    color: 0x4fa866,
    roughness: 0.76,
    emissive: 0x225c30,
    emissiveIntensity: 0.14,
  });
  const fw = new THREE.Mesh(new THREE.BoxGeometry(len + 1, 0.14, 20), matA);
  fw.position.set(midX, 0.08, teeZ * 0.25);
  group.add(fw);
  for (let s = 0; s < 7; s++) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.16, 18.5), s % 2 === 0 ? matA : matB);
    stripe.position.set(teeX + 1.2 + s * 1.55, 0.1, teeZ * 0.2);
    group.add(stripe);
  }
}

function addPuttingGreen(group: THREE.Group, chartStop = false) {
  const fringe = new THREE.Mesh(
    new THREE.CylinderGeometry(3.35, 3.55, 0.12, 28),
    new THREE.MeshStandardMaterial({ color: 0x52c97a, roughness: 0.72 }),
  );
  fringe.position.set(0, 0.07, 0);
  group.add(fringe);
  const green = new THREE.Mesh(
    new THREE.CylinderGeometry(2.65, 2.85, 0.16, 32),
    new THREE.MeshStandardMaterial({
      color: 0x7dffb0,
      roughness: 0.58,
      emissive: 0x1a6040,
      emissiveIntensity: 0.2,
    }),
  );
  green.position.set(0, chartStop ? 0.13 : 0.11, chartStop ? 0.2 : 0);
  group.add(green);
  const cup = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.2, 0.1, 16),
    new THREE.MeshStandardMaterial({ color: 0x101014 }),
  );
  cup.position.set(0, 0.13, 0);
  group.add(cup);
}

function addTeeBox(group: THREE.Group, chartStop = false) {
  const tee = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 0.14, 2.2),
    new THREE.MeshStandardMaterial({ color: 0xf0fce0, roughness: 0.85 }),
  );
  tee.position.set(chartStop ? -9.5 : -11, 0.1, chartStop ? -3.5 : 0);
  group.add(tee);
  const red = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.08, 0.05, 8),
    new THREE.MeshStandardMaterial({ color: 0xef4444 }),
  );
  red.position.set(tee.position.x + 0.35, 0.2, tee.position.z + 0.55);
  group.add(red);
  const blue = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.08, 0.05, 8),
    new THREE.MeshStandardMaterial({ color: 0x3b82f6 }),
  );
  blue.position.set(tee.position.x - 0.35, 0.2, tee.position.z + 0.55);
  group.add(blue);
}

function addWater(group: THREE.Group, x: number, z: number, rng: () => number) {
  const r = 2.2 + rng() * 1.2;
  const pond = new THREE.Mesh(
    new THREE.CircleGeometry(r, 20),
    new THREE.MeshStandardMaterial({
      color: 0x7ae0ff,
      roughness: 0.08,
      metalness: 0.72,
      emissive: 0x3a90c8,
      emissiveIntensity: 0.28,
    }),
  );
  pond.rotation.x = -Math.PI / 2;
  pond.position.set(x, 0.095, z);
  group.add(pond);
  const shimmer = new THREE.Mesh(
    new THREE.CircleGeometry(r * 0.55, 12),
    new THREE.MeshBasicMaterial({
      color: 0xfff4d0,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    }),
  );
  shimmer.rotation.x = -Math.PI / 2;
  shimmer.position.set(x - 0.4, 0.105, z - 0.35);
  group.add(shimmer);
}

function addBunker(group: THREE.Group, x: number, z: number, rng: () => number) {
  const sand = new THREE.Mesh(
    new THREE.SphereGeometry(1.35 + rng() * 0.4, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2.2),
    new THREE.MeshStandardMaterial({
      color: 0xf3e9d2,
      roughness: 1,
      emissive: 0x8a7a58,
      emissiveIntensity: 0.08,
    }),
  );
  sand.scale.y = 0.28;
  sand.position.set(x, 0.02, z);
  group.add(sand);
}

function addFlag(
  group: THREE.Group,
  accent: number,
  phase: number,
  at: { x: number; z: number } = { x: 0.05, z: 0 },
) {
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.045, 2.5, 8),
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9 }),
  );
  pole.position.set(at.x, 1.35, at.z);
  group.add(pole);
  const cloth = new THREE.Mesh(
    new THREE.PlaneGeometry(1.05, 0.65),
    new THREE.MeshStandardMaterial({ color: accent, side: THREE.DoubleSide }),
  );
  cloth.position.set(at.x + 0.53, 2.35, at.z);
  cloth.userData.phase = phase * 1.7;
  cloth.userData.baseX = at.x + 0.53;
  flagCloths.push(cloth);
  group.add(cloth);
}

function addScatteredTrees(group: THREE.Group, rng: () => number, chartStop: boolean) {
  const leaf = new THREE.MeshStandardMaterial({
    color: 0x2d6b38,
    roughness: 0.95,
    flatShading: true,
  });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4030, roughness: 1 });
  const n = chartStop ? 2 : 5;
  for (let t = 0; t < n; t++) {
    let tx: number;
    let tz: number;
    if (chartStop) {
      const side = t === 0 ? -1 : 1;
      tx = side * (8.5 + rng() * 2.5);
      tz = -8.5 - rng() * 4;
    } else {
      tx = -7 + rng() * 9;
      tz = (rng() - 0.5) * 12 + 3;
    }
    const tr = new THREE.Group();
    tr.position.set(tx, 0, tz);
    tr.userData.golfTree = true;
    const sc = 0.65 + rng() * 0.45;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 1, 6), trunkMat);
    trunk.position.y = 0.5;
    trunk.userData.golfTree = true;
    tr.add(trunk);
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.75 * sc, 2 * sc, 7), leaf);
    top.position.y = 1.65 * sc;
    top.userData.golfTree = true;
    tr.add(top);
    group.add(tr);
  }
}

function addFairwayConnectors(
  scene: THREE.Scene,
  spine: THREE.Vector3[],
  chartClears: THREE.Vector3[],
) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0x4fa866,
    roughness: 0.84,
    emissive: 0x225c30,
    emissiveIntensity: 0.14,
  });
  for (let i = 0; i < spine.length - 1; i++) {
    const a = spine[i]!;
    const b = spine[i + 1]!;
    const mid = a.clone().lerp(b, 0.5);
    if (
      nearChartClear(mid, chartClears, WORLD_CHART_CLEAR_R * 0.8) ||
      nearChartClear(a, chartClears, WORLD_CHART_CLEAR_R * 0.65) ||
      nearChartClear(b, chartClears, WORLD_CHART_CLEAR_R * 0.65)
    ) {
      continue;
    }
    const len = a.distanceTo(b);
    const link = new THREE.Mesh(new THREE.BoxGeometry(len * 0.92, 0.08, 5.2), mat);
    link.position.set(mid.x, 0.05, mid.z);
    link.lookAt(b.x, 0.05, b.z);
    link.rotateY(Math.PI / 2);
    link.userData.golfTerrain = true;
    scene.add(link);
  }
}