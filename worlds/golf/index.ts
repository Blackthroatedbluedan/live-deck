import * as THREE from "three";
import type { WorldModule, WorldStop, WorldTickContext } from "../types.js";
import { computePanelCamera } from "../../src/engine/panel-camera.js";
import { attachStopMounts, mulberry32 } from "../shared/stop-kit.js";

const HOLE_SPACING = 32;
const PALETTE = [0x4ade80, 0x38bdf8, 0xfbbf24, 0xe879f9, 0xf97316, 0xa78bfa];
const CHART_CLEAR_R = 5.5;

export const golfWorld: WorldModule = {
  id: "golf",
  displayName: "Golf course",

  build(scene, stopCount, options = {}) {
    const rng = mulberry32(options.seed ?? 71);
    const chartStopMask = options.chartStopMask ?? [];

    scene.background = new THREE.Color(0x1c1424);
    scene.fog = new THREE.Fog(0x3d4a5c, 30, 230);

    scene.add(new THREE.HemisphereLight(0xffc9a0, 0x1a3d28, 0.62));
    const sun = new THREE.DirectionalLight(0xffb070, 0.75);
    sun.position.set(-50, 40, 42);
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x8ecfff, 0.26);
    rim.position.set(35, 24, -28);
    scene.add(rim);
    scene.add(new THREE.AmbientLight(0x3a2a44, 0.36));

    const terrain = new THREE.Mesh(
      new THREE.PlaneGeometry(HOLE_SPACING * stopCount + 48, 110, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0x234a2e, roughness: 0.96 }),
    );
    terrain.rotation.x = -Math.PI / 2;
    terrain.position.set(((stopCount - 1) * HOLE_SPACING) / 2, -0.04, 0);
    scene.add(terrain);

    const stops: WorldStop[] = [];
    const fairwaySpine: THREE.Vector3[] = [];

    for (let i = 0; i < stopCount; i++) {
      const x = i * HOLE_SPACING;
      const z = Math.sin(i * 0.85) * 10 + Math.cos(i * 0.4) * 4 + (rng() - 0.5) * 2.5;
      const point = new THREE.Vector3(x, 0, z);
      fairwaySpine.push(point.clone());

      const group = new THREE.Group();
      group.position.copy(point);
      const faceCam = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(0, -Math.PI / 2 + i * 0.055, 0),
      );
      group.quaternion.copy(faceCam);

      const { panelMount, chartMount } = attachStopMounts(group, faceCam, 0.5);
      panelMount.position.set(-2.5, 2.5, 5.2);

      const chartPad = new THREE.Mesh(
        new THREE.CircleGeometry(1.46, 48),
        new THREE.MeshBasicMaterial({
          color: 0x04060c,
          transparent: true,
          opacity: 0.8,
          depthWrite: false,
        }),
      );
      chartPad.position.set(0, 0.02, -0.44);
      chartMount.add(chartPad);

      const isChart = chartStopMask[i] ?? false;
      const color = PALETTE[i % PALETTE.length]!;
      buildHole(group, color, rng, isChart);

      const decor = new THREE.Group();
      decor.name = "stop-decor";
      addTrees(decor, rng, isChart);
      group.add(decor);

      scene.add(group);
      stops.push({
        index: i,
        id: `hole-${i + 1}`,
        focus: point.clone().add(new THREE.Vector3(-2, 0.4, 4)),
        bounds: new THREE.Box3().setFromCenterAndSize(point, new THREE.Vector3(16, 9, 16)),
        group,
        panelMount,
        chartMount,
        accent: color,
        chartStop: isChart,
      });
    }

    addFairwayLinks(scene, fairwaySpine);

    return stops;
  },

  tick(_elapsed, stops, ctx: WorldTickContext) {
    for (let i = 0; i < stops.length; i++) {
      const stop = stops[i];
      const decor = stop?.group?.getObjectByName("stop-decor");
      if (decor) {
        const chartStop = stop.chartStop;
        decor.visible = i === ctx.activeIndex && !(chartStop && ctx.chartStageActive);
      }
    }
  },

  getCameraPose(stop, viewport) {
    const mount = stop.panelMount ?? stop.group!;
    return computePanelCamera(mount, stop.group!, viewport, viewport.panelPx).pose;
  },
};

function buildHole(
  group: THREE.Group,
  accent: number,
  rng: () => number,
  chartStop: boolean,
) {
  const fairway = new THREE.Mesh(
    new THREE.BoxGeometry(12, 0.1, 24),
    new THREE.MeshStandardMaterial({
      color: 0x2f6b3a,
      roughness: 0.88,
      emissive: 0x142818,
      emissiveIntensity: 0.1,
    }),
  );
  fairway.position.set(-5.5, 0.05, 0);
  group.add(fairway);

  const strip = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 22),
    new THREE.MeshStandardMaterial({
      color: 0x3d8550,
      roughness: 0.82,
      emissive: 0x1a4028,
      emissiveIntensity: 0.14,
    }),
  );
  strip.rotation.x = -Math.PI / 2;
  strip.position.set(-5.5, 0.11, 0);
  group.add(strip);

  const green = new THREE.Mesh(
    new THREE.CylinderGeometry(2.55, 2.75, 0.14, 28),
    new THREE.MeshStandardMaterial({
      color: 0x5ee88a,
      roughness: 0.65,
      emissive: 0x1a5030,
      emissiveIntensity: 0.22,
    }),
  );
  green.position.set(0, 0.09, 0);
  group.add(green);

  const cup = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.22, 0.08, 14),
    new THREE.MeshStandardMaterial({ color: 0x0a0a0c }),
  );
  cup.position.set(0, 0.11, 0);
  group.add(cup);

  if (!chartStop) {
    const flag = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 2.3, 0.02),
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9 }),
    );
    flag.position.set(0, 1.35, 0);
    group.add(flag);
    const cloth = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.58),
      new THREE.MeshStandardMaterial({ color: accent, side: THREE.DoubleSide }),
    );
    cloth.position.set(0.48, 2.28, 0);
    group.add(cloth);
  }

  const tee = new THREE.Mesh(
    new THREE.CylinderGeometry(0.38, 0.5, 0.12, 12),
    new THREE.MeshStandardMaterial({ color: 0x1a3222, roughness: 0.92 }),
  );
  tee.position.set(-11, 0.06, 0);
  group.add(tee);

  const bunker = new THREE.Mesh(
    new THREE.SphereGeometry(1.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xd4b896, roughness: 1 }),
  );
  bunker.position.set(-5 + rng() * 3, 0, 4.5 + rng() * 2);
  bunker.scale.y = 0.32;
  group.add(bunker);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.38, 0.54, 16),
    new THREE.MeshStandardMaterial({
      color: accent,
      emissive: accent,
      emissiveIntensity: 0.45,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(-11, 0.13, 0);
  group.add(ring);
}

function addTrees(decor: THREE.Group, rng: () => number, chartStop: boolean) {
  const leaf = new THREE.MeshStandardMaterial({
    color: 0x2d5a38,
    roughness: 0.95,
    emissive: 0x0a2018,
    emissiveIntensity: 0.22,
  });
  const trunk = new THREE.MeshStandardMaterial({ color: 0x4a3728, roughness: 1 });
  const count = chartStop ? 5 : 8;
  for (let t = 0; t < count; t++) {
    let tx = -6 + rng() * 10;
    let tz = (rng() - 0.5) * 14;
    if (chartStop) {
      const d = Math.hypot(tx, tz);
      if (d < CHART_CLEAR_R) {
        const s = CHART_CLEAR_R / Math.max(d, 0.25);
        tx *= s;
        tz *= s;
      }
      if (tz > -2 && tz < 5) tz = tz < 0 ? -CHART_CLEAR_R : CHART_CLEAR_R;
    }
    const tree = new THREE.Group();
    tree.position.set(tx, 0, tz);
    const sc = 0.75 + rng() * 0.5;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.17, 1.05, 8), trunk);
    stem.position.y = 0.52;
    tree.add(stem);
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.82 * sc, 2.1 * sc, 8), leaf);
    top.position.y = 1.75 * sc;
    tree.add(top);
    decor.add(tree);
  }
}

function addFairwayLinks(scene: THREE.Scene, spine: THREE.Vector3[]) {
  if (spine.length < 2) return;
  const mat = new THREE.MeshStandardMaterial({
    color: 0x356b42,
    roughness: 0.92,
    emissive: 0x142818,
    emissiveIntensity: 0.1,
  });
  for (let i = 0; i < spine.length - 1; i++) {
    const a = spine[i]!;
    const b = spine[i + 1]!;
    const mid = a.clone().lerp(b, 0.5);
    const len = a.distanceTo(b);
    const link = new THREE.Mesh(new THREE.BoxGeometry(len, 0.07, 4.2), mat);
    link.position.set(mid.x, 0.04, mid.z);
    link.lookAt(b.x, mid.y, b.z);
    link.rotateY(Math.PI / 2);
    scene.add(link);
  }
}