import * as THREE from "three";
import type { WorldModule, WorldStop, WorldTickContext } from "../types.js";
import { computePanelCamera } from "../../src/engine/panel-camera.js";
import type { SegmentFlightPaths } from "../../src/engine/camera-flight.js";
import { attachStopMounts, mulberry32 } from "../shared/stop-kit.js";

const STATION_SPACING = 24;
const SAFETY_YELLOW = 0xffcc00;
const LED_WHITE = 0xfff4e6;
const SODIUM = 0xffb454;
const PALETTE = [0x6ee7ff, 0xffd54a, 0xa78bfa, 0x34d399, 0xf472b6, 0x38bdf8];

/** Work-platform top where chart feet should sit (station-local Y). */
export const ASSEMBLY_CHART_PAD_TOP_Y = 1.12;

interface AssemblyEnv {
  beltItems?: THREE.InstancedMesh;
  beltCount: number;
  beltPhase: number;
  armPivots: THREE.Object3D[];
}

let env: AssemblyEnv = { beltCount: 0, beltPhase: 0, armPivots: [] };

export const assemblyWorld: WorldModule = {
  id: "assembly",
  displayName: "Assembly line",

  build(scene, stopCount, options = {}) {
    const rng = mulberry32(options.seed ?? 29);
    const chartStopMask = options.chartStopMask ?? [];
    env = { beltCount: 0, beltPhase: 0, armPivots: [] };

    scene.background = new THREE.Color(0x15181f);
    scene.fog = new THREE.Fog(0x1c212b, 28, 120);

    scene.add(new THREE.HemisphereLight(0xc8d4f0, 0x1a1c22, 0.5));
    const sodium = new THREE.PointLight(SODIUM, 1.1, 55, 2);
    sodium.position.set(0, 9, 6);
    scene.add(sodium);
    const fill = new THREE.DirectionalLight(0xffffff, 0.55);
    fill.position.set(-18, 24, 22);
    scene.add(fill);
    scene.add(new THREE.AmbientLight(0x3a4455, 0.35));

    const lineLen = STATION_SPACING * stopCount + 36;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(lineLen, 48, 1, 1),
      new THREE.MeshStandardMaterial({
        color: 0x6a6f78,
        roughness: 0.42,
        metalness: 0.12,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(((stopCount - 1) * STATION_SPACING) / 2, 0, 0);
    floor.userData.assemblyFloor = true;
    scene.add(floor);

    const beltLen = lineLen - 8;
    const belt = new THREE.Mesh(
      new THREE.BoxGeometry(beltLen, 0.14, 2.6),
      new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.72, metalness: 0.35 }),
    );
    belt.position.set(((stopCount - 1) * STATION_SPACING) / 2, 0.56, 0);
    belt.userData.assemblyFloor = true;
    scene.add(belt);

    const railGeo = new THREE.BoxGeometry(beltLen, 0.08, 0.12);
    const railMat = new THREE.MeshStandardMaterial({ color: SAFETY_YELLOW, metalness: 0.25, roughness: 0.5 });
    for (const z of [-1.45, 1.45]) {
      const rail = new THREE.Mesh(railGeo, railMat);
      rail.position.set(((stopCount - 1) * STATION_SPACING) / 2, 0.68, z);
      scene.add(rail);
    }

    const crateGeo = new THREE.BoxGeometry(0.75, 0.55, 0.75);
    const crateMat = new THREE.MeshStandardMaterial({
      color: 0x8899aa,
      metalness: 0.35,
      roughness: 0.55,
    });
    const itemCount = Math.min(36, stopCount * 6 + 4);
    const beltItems = new THREE.InstancedMesh(crateGeo, crateMat, itemCount);
    beltItems.name = "belt-items";
    beltItems.userData.assemblyBelt = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < itemCount; i++) {
      const t = i / itemCount;
      dummy.position.set(t * beltLen - beltLen * 0.48, 0.86, (i % 3) * 0.35 - 0.35);
      dummy.rotation.y = i * 0.7;
      dummy.updateMatrix();
      beltItems.setMatrixAt(i, dummy.matrix);
    }
    beltItems.instanceMatrix.needsUpdate = true;
    scene.add(beltItems);
    env.beltItems = beltItems;
    env.beltCount = itemCount;

    const stops: WorldStop[] = [];
    for (let i = 0; i < stopCount; i++) {
      const x = i * STATION_SPACING;
      const point = new THREE.Vector3(x, 0, 0);
      const isChart = chartStopMask[i] ?? false;
      const group = new THREE.Group();
      group.position.copy(point);
      const orient = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0));
      group.quaternion.copy(orient);

      const accent = PALETTE[i % PALETTE.length]!;
      const { panelMount, chartMount } = attachStopMounts(group, orient, 0.48, {
        skipPanelBackdrop: isChart,
      });
      chartMount.position.set(0, 0.97, 0.52);
      panelMount.position.set(-2.4, 3.2, 4.8);

      buildStation(group, accent, rng, i);
      if (isChart) {
        const pad = group.getObjectByName("chart-work-pad");
        if (pad) pad.userData.assemblyChartPad = true;
      }

      scene.add(group);
      stops.push({
        index: i,
        id: `station-${i + 1}`,
        focus: point.clone().add(new THREE.Vector3(0, 1.25, 6.2)),
        bounds: new THREE.Box3().setFromCenterAndSize(point, new THREE.Vector3(14, 9, 12)),
        group,
        panelMount,
        chartMount,
        accent,
        chartStop: isChart,
      });
    }

    return stops;
  },

  buildSegmentFlight(from, to, fromStop, toStop): SegmentFlightPaths {
    const a = fromStop.group!.position;
    const b = toStop.group!.position;
    const along = b.clone().sub(a);
    const dist = along.length() || 1;
    along.normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(along, up).normalize();

    const rideH = 1.35 + Math.min(dist * 0.03, 1.2);
    const approach = a.clone().add(along.clone().multiplyScalar(-5));
    approach.y = rideH;
    approach.add(side.clone().multiplyScalar(2.2));
    const mid = a.clone().lerp(b, 0.5);
    mid.y = rideH + 0.55;
    mid.add(side.clone().multiplyScalar(Math.sin(dist * 0.06) * 1.8));
    const depart = b.clone().add(along.clone().multiplyScalar(-4));
    depart.y = rideH + 0.25;

    const positions = [from.position.clone(), approach, mid, depart, to.position.clone()];
    const lookA = fromStop.focus.clone();
    const lookB = toStop.focus.clone();
    const lookMid = lookA.clone().lerp(lookB, 0.5);
    lookMid.y += 0.35;
    const targets = [from.target, lookA, lookMid, lookB, to.target];

    return {
      segment: new THREE.CatmullRomCurve3(positions, false, "centripetal"),
      target: new THREE.CatmullRomCurve3(targets, false, "centripetal"),
    };
  },

  tick(elapsed, stops, ctx: WorldTickContext) {
    const t = elapsed * 0.001;
    env.beltPhase = (t * 3.2) % STATION_SPACING;
    const beltItems = env.beltItems;
    const lineLen = STATION_SPACING * stops.length + 28;
    if (beltItems && env.beltCount > 0) {
      const dummy = new THREE.Object3D();
      for (let i = 0; i < env.beltCount; i++) {
        const phase = (i / env.beltCount + env.beltPhase / lineLen) % 1;
        dummy.position.set(phase * lineLen - lineLen * 0.48, 0.86, ((i * 5) % 7) * 0.22 - 0.66);
        dummy.rotation.y = t * 0.8 + i * 0.55;
        dummy.updateMatrix();
        beltItems.setMatrixAt(i, dummy.matrix);
      }
      beltItems.instanceMatrix.needsUpdate = true;
    }

    for (let i = 0; i < env.armPivots.length; i++) {
      const pivot = env.armPivots[i]!;
      const active = i === ctx.activeIndex;
      pivot.rotation.z = (active ? Math.sin(t * 2.4) * 0.42 : 0.08) + (i % 2 ? 0.2 : -0.05);
    }

    for (let i = 0; i < stops.length; i++) {
      const decor = stops[i]?.group?.getObjectByName("stop-decor");
      if (decor) {
        const chartStop = stops[i]?.chartStop;
        decor.visible = i === ctx.activeIndex && !(chartStop && ctx.chartStageActive);
      }
    }
  },

  getCameraPose(stop, viewport) {
    const mount = stop.panelMount ?? stop.group!;
    return computePanelCamera(mount, stop.group!, viewport, viewport.panelPx).pose;
  },

  dispose() {
    env = { beltCount: 0, beltPhase: 0, armPivots: [] };
  },
};

function buildStation(group: THREE.Group, accent: number, rng: () => number, index: number) {
  const decor = new THREE.Group();
  decor.name = "stop-decor";
  group.add(decor);

  const pad = new THREE.Mesh(
    new THREE.BoxGeometry(3.4, 0.14, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x5c6370, roughness: 0.38, metalness: 0.45 }),
  );
  pad.name = "chart-work-pad";
  pad.position.set(0, ASSEMBLY_CHART_PAD_TOP_Y - 0.07, -1.35);
  pad.userData.assemblyFloor = true;
  group.add(pad);

  const gantry = new THREE.Mesh(
    new THREE.BoxGeometry(5.2, 0.22, 0.28),
    new THREE.MeshStandardMaterial({
      color: SAFETY_YELLOW,
      emissive: SAFETY_YELLOW,
      emissiveIntensity: 0.18,
      metalness: 0.4,
      roughness: 0.45,
    }),
  );
  gantry.position.set(0, 3.55, -0.5);
  gantry.userData.assemblyOccluder = true;
  group.add(gantry);

  const pivot = new THREE.Group();
  pivot.position.set(2.35, 1.05, -1.1);
  decor.add(pivot);
  env.armPivots.push(pivot);

  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.35, 0.42, 0.22, 8),
    new THREE.MeshStandardMaterial({ color: 0x444c58, metalness: 0.55, roughness: 0.4 }),
  );
  pivot.add(base);

  const upper = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 2.1, 0.28),
    new THREE.MeshStandardMaterial({ color: 0x9aa8b8, metalness: 0.65, roughness: 0.32 }),
  );
  upper.position.y = 1.15;
  upper.userData.assemblyOccluder = true;
  pivot.add(upper);

  const claw = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.14, 0.5),
    new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.35 }),
  );
  claw.position.set(0, 2.25, 0.35);
  upper.add(claw);

  for (let k = 0; k < 3; k++) {
    const housing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.2, 0.1, 10),
      new THREE.MeshStandardMaterial({
        color: 0x333840,
        metalness: 0.5,
        roughness: 0.55,
      }),
    );
    housing.position.set(-1.1 + k * 1.1, 3.35, 0.6 + (k % 2) * 0.2);
    group.add(housing);
    const bulb = new THREE.Mesh(
      new THREE.CircleGeometry(0.14, 12),
      new THREE.MeshBasicMaterial({
        color: LED_WHITE,
        transparent: true,
        opacity: 0.92,
      }),
    );
    bulb.rotation.x = -Math.PI / 2;
    bulb.position.set(-1.1 + k * 1.1, 3.28, 0.6 + (k % 2) * 0.2);
    group.add(bulb);
  }

  const stripe = new THREE.Mesh(
    new THREE.PlaneGeometry(0.35, 2.6),
    new THREE.MeshBasicMaterial({ color: SAFETY_YELLOW, transparent: true, opacity: 0.85 }),
  );
  stripe.position.set(-2.8, 1.5, -2.2);
  stripe.rotation.y = Math.PI / 2;
  group.add(stripe);

  void rng;
  void index;
}