import * as THREE from "three";
import type { WorldModule, WorldStop, WorldTickContext } from "../types.js";
import { computePanelCamera } from "../../src/engine/panel-camera.js";
import { attachStopMounts, mulberry32 } from "../shared/stop-kit.js";

const FLOOR_H = 4.2;
const ROOM_W = 9;
const PALETTE = [0x6ee7ff, 0xc4b5fd, 0xfda4af, 0xfde047, 0x86efac];

interface OfficeEnv {
  shell?: THREE.Group;
}

let env: OfficeEnv = {};

export const officeWorld: WorldModule = {
  id: "office",
  displayName: "Office cutaway",

  build(scene, stopCount, options = {}) {
    const rng = mulberry32(options.seed ?? 88);
    env = {};

    scene.background = new THREE.Color(0x2a3544);
    scene.fog = new THREE.Fog(0x3d4a5c, 40, 160);

    scene.add(new THREE.HemisphereLight(0xe8f0ff, 0x303848, 0.55));
    const key = new THREE.DirectionalLight(0xfff5e6, 0.6);
    key.position.set(25, 40, 35);
    scene.add(key);
    scene.add(new THREE.AmbientLight(0x556677, 0.28));

    const floors = Math.max(2, Math.ceil(Math.sqrt(stopCount)));
    const perFloor = Math.ceil(stopCount / floors);

    const shell = new THREE.Group();
    shell.name = "office-shell";
    env.shell = shell;
    const bW = ROOM_W * perFloor + 6;
    const bH = floors * FLOOR_H + 2;
    const bD = 10;

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.7 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x8899aa,
      transparent: true,
      opacity: 0.22,
      roughness: 0.2,
    });

    const back = new THREE.Mesh(new THREE.BoxGeometry(bW, bH, 0.35), frameMat);
    back.position.set(bW / 2 - 3, bH / 2, -bD / 2);
    shell.add(back);

    const floorSlab = new THREE.Mesh(new THREE.BoxGeometry(bW, 0.25, bD), frameMat);
    floorSlab.position.set(bW / 2 - 3, 0.12, 0);
    shell.add(floorSlab);

    for (let f = 0; f <= floors; f++) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(bW, 0.15, bD), frameMat);
      slab.position.set(bW / 2 - 3, f * FLOOR_H, 0);
      shell.add(slab);
    }

    const slice = new THREE.Mesh(new THREE.PlaneGeometry(bW, bH), glassMat);
    slice.position.set(bW / 2 - 3, bH / 2, bD / 2 + 0.02);
    shell.add(slice);

    scene.add(shell);

    const stops: WorldStop[] = [];
    let slideIdx = 0;
    for (let f = 0; f < floors && slideIdx < stopCount; f++) {
      for (let r = 0; r < perFloor && slideIdx < stopCount; r++) {
        const x = r * ROOM_W + 1.5;
        const y = f * FLOOR_H + 1.1;
        const z = 0.5;
        const point = new THREE.Vector3(x, y, z);
        const group = new THREE.Group();
        group.position.copy(point);

        const yaw = -Math.PI / 2;
        const orient = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0));
        group.quaternion.copy(orient);

        const { panelMount, chartMount } = attachStopMounts(group, orient, 0.54);
        panelMount.position.set(0.2, 1.55, 3.2);

        const color = PALETTE[slideIdx % PALETTE.length]!;
        buildRoom(group, color, rng, slideIdx);

        scene.add(group);
        stops.push({
          index: slideIdx,
          id: `room-${f + 1}-${r + 1}`,
          focus: point.clone(),
          bounds: new THREE.Box3().setFromCenterAndSize(
            new THREE.Vector3(x, y, z),
            new THREE.Vector3(ROOM_W, FLOOR_H, 8),
          ),
          group,
          panelMount,
          chartMount,
          accent: color,
        });
        slideIdx++;
      }
    }

    return stops;
  },

  tick(elapsed, stops, ctx: WorldTickContext) {
    const t = elapsed * 0.001;
    if (env.shell && ctx.flying) {
      const pull = Math.sin(ctx.flightProgress * Math.PI) * 0.08;
      env.shell.scale.setScalar(1 + pull);
    } else if (env.shell) {
      env.shell.scale.setScalar(1);
    }
    for (let i = 0; i < stops.length; i++) {
      const decor = stops[i]?.group?.getObjectByName("stop-decor");
      if (decor) {
        const chartStop = stops[i]?.chartStop;
        decor.visible =
          i === ctx.activeIndex && !(chartStop && ctx.chartStageActive) && !ctx.flying;
      }
    }
    void t;
  },

  getCameraPose(stop, viewport) {
    const mount = stop.panelMount ?? stop.group!;
    return computePanelCamera(mount, stop.group!, viewport, viewport.panelPx).pose;
  },

  dispose() {
    env = {};
  },
};

function buildRoom(group: THREE.Group, accent: number, rng: () => number, idx: number) {
  const decor = new THREE.Group();
  decor.name = "stop-decor";
  group.add(decor);

  const desk = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 0.12, 1.1),
    new THREE.MeshStandardMaterial({ color: 0x64748b }),
  );
  desk.position.set(0.8, 0.5, -0.8);
  group.add(desk);

  const chair = new THREE.Mesh(
    new THREE.BoxGeometry(0.7, 0.9, 0.7),
    new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.15 }),
  );
  chair.position.set(0.8, 0.25, -0.2);
  group.add(chair);

  const plant = new THREE.Mesh(
    new THREE.SphereGeometry(0.35, 10, 10),
    new THREE.MeshStandardMaterial({ color: 0x22c55e }),
  );
  plant.position.set(-1.2 + rng() * 0.3, 0.55, -0.6);
  group.add(plant);
  void idx;
}