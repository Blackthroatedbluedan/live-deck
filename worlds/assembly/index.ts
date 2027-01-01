import * as THREE from "three";
import type { WorldModule, WorldStop, WorldTickContext } from "../types.js";
import { computePanelCamera } from "../../src/engine/panel-camera.js";
import { attachStopMounts, mulberry32 } from "../shared/stop-kit.js";

const STATION_SPACING = 22;
const PALETTE = [0x6ee7ff, 0xfbbf24, 0xa78bfa, 0x34d399, 0xf472b6];

interface AssemblyEnv {
  conveyorItems: THREE.Group[];
  beltPhase: number;
}

let env: AssemblyEnv = { conveyorItems: [], beltPhase: 0 };

export const assemblyWorld: WorldModule = {
  id: "assembly",
  displayName: "Assembly line",

  build(scene, stopCount, options = {}) {
    const rng = mulberry32(options.seed ?? 19);
    env = { conveyorItems: [], beltPhase: 0 };

    scene.background = new THREE.Color(0x1a2030);
    scene.fog = new THREE.Fog(0x252b3d, 25, 140);

    scene.add(new THREE.HemisphereLight(0xb8c4e8, 0x22242c, 0.45));
    const key = new THREE.DirectionalLight(0xffffff, 0.65);
    key.position.set(12, 28, 18);
    scene.add(key);
    scene.add(new THREE.AmbientLight(0x445566, 0.35));

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(STATION_SPACING * stopCount + 30, 40),
      new THREE.MeshStandardMaterial({ color: 0x2a3038, roughness: 0.9, metalness: 0.15 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(((stopCount - 1) * STATION_SPACING) / 2, 0, 0);
    scene.add(floor);

    const beltLen = STATION_SPACING * stopCount + 8;
    const belt = new THREE.Mesh(
      new THREE.BoxGeometry(beltLen, 0.18, 2.4),
      new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.55, metalness: 0.4 }),
    );
    belt.position.set(((stopCount - 1) * STATION_SPACING) / 2, 0.55, 0);
    scene.add(belt);

    const stops: WorldStop[] = [];
    for (let i = 0; i < stopCount; i++) {
      const x = i * STATION_SPACING;
      const point = new THREE.Vector3(x, 0, 0);
      const group = new THREE.Group();
      group.position.copy(point);
      const orient = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0));
      group.quaternion.copy(orient);

      const { panelMount, chartMount } = attachStopMounts(group, orient, 0.5);
      panelMount.position.set(0, 3.35, 4.2);

      const color = PALETTE[i % PALETTE.length]!;
      buildStation(group, color, rng);

      const item = new THREE.Group();
      item.name = "conveyor-item";
      item.position.set(-4 - i * 0.4, 0.85, 0);
      const crate = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.7, 0.9),
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.2 }),
      );
      item.add(crate);
      group.add(item);
      env.conveyorItems.push(item);

      scene.add(group);
      stops.push({
        index: i,
        id: `station-${i + 1}`,
        focus: point.clone().add(new THREE.Vector3(0, 1.2, 0)),
        bounds: new THREE.Box3().setFromCenterAndSize(point, new THREE.Vector3(12, 8, 10)),
        group,
        panelMount,
        chartMount,
        accent: color,
      });
    }

    return stops;
  },

  tick(elapsed, stops, ctx: WorldTickContext) {
    const t = elapsed * 0.001;
    env.beltPhase = (t * 2.8) % STATION_SPACING;
    for (let i = 0; i < env.conveyorItems.length; i++) {
      const item = env.conveyorItems[i]!;
      const baseX = -3 + ((i * 2.1 + env.beltPhase) % (STATION_SPACING * stops.length)) - STATION_SPACING * 0.5;
      item.position.x = baseX;
      item.rotation.y = t * 0.6 + i;
    }
    for (let i = 0; i < stops.length; i++) {
      const g = stops[i]?.group;
      const decor = g?.getObjectByName("stop-decor");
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
    env = { conveyorItems: [], beltPhase: 0 };
  },
};

function buildStation(group: THREE.Group, accent: number, rng: () => number) {
  const decor = new THREE.Group();
  decor.name = "stop-decor";
  group.add(decor);

  const arm = new THREE.Mesh(
    new THREE.BoxGeometry(0.35, 2.8, 0.35),
    new THREE.MeshStandardMaterial({ color: 0x8899aa, metalness: 0.6, roughness: 0.35 }),
  );
  arm.position.set(2.2, 1.6, -1.2);
  decor.add(arm);

  const table = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 0.2, 2),
    new THREE.MeshStandardMaterial({ color: 0x454c57, metalness: 0.5 }),
  );
  table.position.set(0, 1, -1.5);
  group.add(table);

  const gantry = new THREE.Mesh(
    new THREE.BoxGeometry(4.5, 0.25, 0.25),
    new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.25 }),
  );
  gantry.position.set(0, 3.4, 0);
  group.add(gantry);

  for (let k = 0; k < 3; k++) {
    const light = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.12, 0.08, 10),
      new THREE.MeshStandardMaterial({
        color: 0xffffee,
        emissive: 0xfff4cc,
        emissiveIntensity: 0.8,
      }),
    );
    light.position.set(-1 + k * 1.1, 3.1, 0.8);
    group.add(light);
  }
  void rng;
}