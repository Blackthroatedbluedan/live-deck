import * as THREE from "three";
import type { WorldModule, WorldStop, WorldTickContext } from "../types.js";
import { computePanelCamera } from "../../src/engine/panel-camera.js";
import type { SegmentFlightPaths } from "../../src/engine/camera-flight.js";
import { attachStopMounts, mulberry32 } from "../shared/stop-kit.js";

const HOLE_SPACING = 34;
const PALETTE = [0xfbbf24, 0x38bdf8, 0xf97316, 0xe879f9, 0x4ade80, 0xa78bfa];
const CHART_CLEAR_R = 5.8;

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
    scene.fog = new THREE.Fog(0xc9dde8, 55, 280);

    skyMesh = createDuskSky();
    scene.add(skyMesh);
    scene.add(createSunGlow());

    scene.add(new THREE.HemisphereLight(0xffe8c8, 0x3d9c55, 0.55));
    const sun = new THREE.DirectionalLight(0xffc070, 0.65);
    sun.position.set(-60, 48, 35);
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xa8d4ff, 0.35);
    fill.position.set(45, 28, -40);
    scene.add(fill);
    scene.add(new THREE.AmbientLight(0x6a5080, 0.28));

    const courseLen = HOLE_SPACING * stopCount + 55;
    scene.add(createRollingRough(courseLen, stopCount, rng));
    createTreeLine(scene, stopCount, rng);

    const stops: WorldStop[] = [];
    const spine: THREE.Vector3[] = [];

    for (let i = 0; i < stopCount; i++) {
      const x = i * HOLE_SPACING;
      const z = Math.sin(i * 0.72) * 9 + Math.cos(i * 0.35) * 5 + (rng() - 0.5) * 2;
      const point = new THREE.Vector3(x, 0, z);
      spine.push(point.clone());

      const group = new THREE.Group();
      group.position.copy(point);
      const faceCam = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(0, -Math.PI / 2 + i * 0.04, 0),
      );
      group.quaternion.copy(faceCam);

      const { panelMount, chartMount } = attachStopMounts(group, faceCam, 0.5, {
        panelBackdropOpacity: 0.82,
      });
      panelMount.position.set(-2.6, 2.55, 5.4);

      const pad = new THREE.Mesh(
        new THREE.CircleGeometry(1.42, 40),
        new THREE.MeshBasicMaterial({
          color: 0x05070c,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        }),
      );
      pad.position.set(0, 0.02, -0.43);
      chartMount.add(pad);

      const isChart = chartStopMask[i] ?? false;
      const accent = PALETTE[i % PALETTE.length]!;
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

    addFairwayConnectors(scene, spine);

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
  g.addColorStop(0, "#ffb86a");
  g.addColorStop(0.22, "#f59abf");
  g.addColorStop(0.5, "#8b6fd4");
  g.addColorStop(1, "#1e3a5f");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(canvas);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(220, 24, 16),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false }),
  );
  return sky;
}

function createSunGlow(): THREE.Mesh {
  const sun = new THREE.Mesh(
    new THREE.CircleGeometry(18, 24),
    new THREE.MeshBasicMaterial({
      color: 0xffe4a8,
      transparent: true,
      opacity: 0.85,
      fog: false,
    }),
  );
  sun.position.set(-85, 42, -120);
  return sun;
}

function createRollingRough(length: number, holes: number, rng: () => number): THREE.Group {
  const root = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.PlaneGeometry(length, 130, 1, 1),
    new THREE.MeshStandardMaterial({
      color: 0x3fa856,
      roughness: 0.94,
      emissive: 0x1a4028,
      emissiveIntensity: 0.12,
    }),
  );
  base.rotation.x = -Math.PI / 2;
  base.position.set(((holes - 1) * HOLE_SPACING) / 2, -0.06, 0);
  root.add(base);

  for (let h = 0; h < holes * 2 + 3; h++) {
    const hill = new THREE.Mesh(
      new THREE.SphereGeometry(6 + rng() * 10, 10, 8),
      new THREE.MeshStandardMaterial({
        color: 0x358f48,
        roughness: 0.98,
        flatShading: true,
      }),
    );
    hill.scale.set(1.6, 0.22, 1.2);
    hill.position.set(rng() * length - 15, -0.2, (rng() - 0.5) * 70);
    root.add(hill);
  }
  return root;
}

function createTreeLine(scene: THREE.Scene, holes: number, rng: () => number): THREE.InstancedMesh {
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
    dummy.position.set(x, 1.3, z);
    dummy.rotation.y = rng() * Math.PI * 2;
    dummy.scale.setScalar(0.7 + rng() * 0.55);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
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
  addFairwayStripes(group, -11, 0);
  addPuttingGreen(group);
  addTeeBox(group);

  if (holeIndex % 3 === 1) {
    addWater(group, -4.5, 5.5, rng);
  }

  addBunker(group, -3 + rng() * 2, 5 + rng() * 2, rng);
  addBunker(group, -6 + rng() * 2, -4 - rng() * 2, rng);

  if (!chartStop) {
    addFlag(group, accent, holeIndex);
  }

  if (!chartStop) {
    addScatteredTrees(group, rng, false);
  } else {
    addScatteredTrees(group, rng, true);
  }
}

function addFairwayStripes(group: THREE.Group, teeX: number, teeZ: number) {
  const len = 11.5;
  const midX = teeX / 2;
  const matA = new THREE.MeshStandardMaterial({
    color: 0x5fe07a,
    roughness: 0.78,
    emissive: 0x1f5030,
    emissiveIntensity: 0.1,
  });
  const matB = new THREE.MeshStandardMaterial({
    color: 0x4bc96a,
    roughness: 0.8,
    emissive: 0x184828,
    emissiveIntensity: 0.08,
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

function addPuttingGreen(group: THREE.Group) {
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
  green.position.set(0, 0.11, 0);
  group.add(green);
  const cup = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.2, 0.1, 16),
    new THREE.MeshStandardMaterial({ color: 0x101014 }),
  );
  cup.position.set(0, 0.13, 0);
  group.add(cup);
}

function addTeeBox(group: THREE.Group) {
  const tee = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 0.14, 2.2),
    new THREE.MeshStandardMaterial({ color: 0xe8f5c8, roughness: 0.85 }),
  );
  tee.position.set(-11, 0.1, 0);
  group.add(tee);
  const markers = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.08, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x64748b }),
  );
  markers.position.set(-11, 0.18, 0.7);
  group.add(markers);
}

function addWater(group: THREE.Group, x: number, z: number, rng: () => number) {
  const pond = new THREE.Mesh(
    new THREE.CircleGeometry(2.2 + rng() * 1.2, 16),
    new THREE.MeshStandardMaterial({
      color: 0x5ec8f0,
      roughness: 0.15,
      metalness: 0.55,
      emissive: 0x1a5080,
      emissiveIntensity: 0.35,
    }),
  );
  pond.rotation.x = -Math.PI / 2;
  pond.position.set(x, 0.09, z);
  group.add(pond);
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

function addFlag(group: THREE.Group, accent: number, phase: number) {
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.045, 2.5, 8),
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9 }),
  );
  pole.position.set(0.05, 1.35, 0);
  group.add(pole);
  const cloth = new THREE.Mesh(
    new THREE.PlaneGeometry(1.05, 0.65),
    new THREE.MeshStandardMaterial({ color: accent, side: THREE.DoubleSide }),
  );
  cloth.position.set(0.58, 2.35, 0);
  cloth.userData.phase = phase * 1.7;
  cloth.userData.baseX = 0.58;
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
  const n = chartStop ? 3 : 5;
  for (let t = 0; t < n; t++) {
    let tx = -7 + rng() * 9;
    let tz = (rng() - 0.5) * 12 + 3;
    if (chartStop) {
      const d = Math.hypot(tx, tz);
      if (d < CHART_CLEAR_R) {
        const s = CHART_CLEAR_R / Math.max(d, 0.3);
        tx *= s;
        tz *= s;
      }
    }
    const tr = new THREE.Group();
    tr.position.set(tx, 0, tz);
    const sc = 0.65 + rng() * 0.45;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 1, 6), trunkMat);
    trunk.position.y = 0.5;
    tr.add(trunk);
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.75 * sc, 2 * sc, 7), leaf);
    top.position.y = 1.65 * sc;
    tr.add(top);
    group.add(tr);
  }
}

function addFairwayConnectors(scene: THREE.Scene, spine: THREE.Vector3[]) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0x4bc96a,
    roughness: 0.86,
    emissive: 0x184828,
    emissiveIntensity: 0.1,
  });
  for (let i = 0; i < spine.length - 1; i++) {
    const a = spine[i]!;
    const b = spine[i + 1]!;
    const mid = a.clone().lerp(b, 0.5);
    const len = a.distanceTo(b);
    const link = new THREE.Mesh(new THREE.BoxGeometry(len * 0.92, 0.1, 5), mat);
    link.position.set(mid.x, 0.06, mid.z);
    link.lookAt(b.x, 0.06, b.z);
    link.rotateY(Math.PI / 2);
    scene.add(link);
  }
}