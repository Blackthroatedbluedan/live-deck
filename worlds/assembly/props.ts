import * as THREE from "three";
import type { AssemblyAssets } from "./asset-store.js";
import { cloneModel } from "./asset-store.js";
import { ASSEMBLY_CHART_PAD_TOP_Y, LED_WHITE, SAFETY_YELLOW, SIGNAL_ORANGE } from "./constants.js";
import type { StationPlan } from "./line-layout.js";

const KENNEY_SCALE = 1.35;

function addModel(root: THREE.Object3D, assets: AssemblyAssets, key: Parameters<typeof cloneModel>[1], scale = KENNEY_SCALE) {
  const m = cloneModel(assets, key);
  m.scale.setScalar(scale);
  root.add(m);
  return m;
}

export function buildConveyorRun(
  parent: THREE.Object3D,
  assets: AssemblyAssets,
  length: number,
): THREE.Object3D {
  const run = new THREE.Group();
  run.name = "conveyor-run";
  const segLen = 3.8 * KENNEY_SCALE;
  const count = Math.max(1, Math.ceil(length / segLen));
  for (let i = 0; i < count; i++) {
    const piece =
      i === 0
        ? cloneModel(assets, "conveyorLong")
        : i === count - 1
          ? cloneModel(assets, "conveyorEnd")
          : cloneModel(assets, "conveyorMid");
    piece.scale.setScalar(KENNEY_SCALE);
    piece.position.set(i * segLen - length / 2 + segLen * 0.5, 0.48, 0);
    run.add(piece);
  }
  parent.add(run);
  return run;
}

export interface StationBuildResult {
  decor: THREE.Group;
  armPivot?: THREE.Object3D;
  weldGlow?: THREE.PointLight;
  chartPad?: THREE.Mesh;
}

export function buildStation(
  group: THREE.Group,
  assets: AssemblyAssets,
  plan: StationPlan,
  index: number,
): StationBuildResult {
  const decor = new THREE.Group();
  decor.name = "stop-decor";
  group.add(decor);

  addModel(decor, assets, "machineBed", 1.2).position.set(-0.4, 0, -1.8);

  const pad = new THREE.Mesh(
    new THREE.BoxGeometry(2.8, 0.12, 1.6),
    new THREE.MeshStandardMaterial({ color: 0x6a717c, roughness: 0.35, metalness: 0.55 }),
  );
  pad.name = "chart-work-pad";
  pad.position.set(0, 0.36, -1.2);
  pad.userData.assemblyFloor = true;
  pad.userData.assemblyChartPad = true;
  group.add(pad);

  const display = addModel(group, assets, "displayFrame", 1.15);
  display.position.set(-2.6, 1.25, -2.9);
  display.rotation.y = Math.PI / 2;

  const armPivot = new THREE.Group();
  armPivot.position.set(2.1, 0, -1.3);
  decor.add(armPivot);
  const armKey = index % 2 === 0 ? "robotArmA" : "robotArmB";
  const arm = addModel(armPivot, assets, armKey, 1.05);
  arm.rotation.y = -Math.PI / 2;
  arm.traverse((o) => {
    if (o instanceof THREE.Mesh && o.position.y > 1.2) o.userData.assemblyOccluder = true;
  });

  if (plan.role === "weld") {
    const glow = new THREE.PointLight(SIGNAL_ORANGE, 2.4, 8, 2);
    glow.position.set(0.5, 1.4, -1);
    decor.add(glow);
    const spark = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 12, 12),
      new THREE.MeshBasicMaterial({ color: SIGNAL_ORANGE, transparent: true, opacity: 0.85 }),
    );
    spark.position.copy(glow.position);
    decor.add(spark);
    return { decor, armPivot, weldGlow: glow, chartPad: pad };
  }

  if (plan.role === "pack") {
    addModel(decor, assets, "boxWide", 1.1).position.set(-1.2, 0.35, -0.6);
    addModel(decor, assets, "boxSmall", 1.0).position.set(-0.5, 0.55, -0.4);
  }

  if (plan.role === "ship") {
    addModel(decor, assets, "crane", 0.85).position.set(3.5, 0, -4);
  }

  if (plan.role !== "intro") {
    addModel(decor, assets, "machine", 1.0).position.set(-2.2, 0, -1.5);
  }

  for (let k = 0; k < 3; k++) {
    const bay = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.28, 0.12, 14),
      new THREE.MeshStandardMaterial({ color: 0x2e333a, metalness: 0.55, roughness: 0.4 }),
    );
    bay.position.set(-1.2 + k * 1.2, 3.45, 0.6);
    group.add(bay);
    const lens = new THREE.Mesh(
      new THREE.CircleGeometry(0.2, 16),
      new THREE.MeshBasicMaterial({ color: LED_WHITE }),
    );
    lens.rotation.x = -Math.PI / 2;
    lens.position.set(-1.2 + k * 1.2, 3.38, 0.6);
    group.add(lens);
  }

  const stripe = new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 3.2),
    new THREE.MeshBasicMaterial({ color: SAFETY_YELLOW }),
  );
  stripe.position.set(-3.2, 1.55, -2.4);
  stripe.rotation.y = Math.PI / 2;
  group.add(stripe);

  return { decor, armPivot, chartPad: pad };
}

export function buildHallShell(scene: THREE.Scene, assets: AssemblyAssets, length: number): void {
  const shell = new THREE.Group();
  shell.name = "factory-shell";
  const bayW = 8.5;
  const bays = Math.max(4, Math.ceil(length / bayW));
  for (let i = 0; i < bays; i++) {
    for (const side of [-1, 1]) {
      const wall = cloneModel(assets, "structureHigh");
      wall.scale.setScalar(KENNEY_SCALE * 1.05);
      wall.position.set(i * bayW - length / 2 + bayW / 2, 0, side * 7.5);
      wall.rotation.y = side > 0 ? Math.PI : 0;
      shell.add(wall);
      const win = cloneModel(assets, "structureWindowWide");
      win.scale.setScalar(KENNEY_SCALE);
      win.position.set(i * bayW - length / 2 + bayW / 2, 2.8, side * 7.35);
      win.rotation.y = side > 0 ? Math.PI : 0;
      shell.add(win);
    }
    const truss = cloneModel(assets, "structureTruss");
    truss.scale.setScalar(KENNEY_SCALE * 0.95);
    truss.position.set(i * bayW - length / 2 + bayW / 2, 3.2, 0);
    shell.add(truss);
    const walk = cloneModel(assets, "catwalk");
    walk.scale.setScalar(KENNEY_SCALE);
    walk.position.set(i * bayW - length / 2 + bayW / 2, 2.6, 0);
    shell.add(walk);
  }
  const crane = cloneModel(assets, "crane");
  crane.scale.setScalar(1.1);
  crane.position.set(length * 0.42, 4.2, -2);
  shell.add(crane);
  scene.add(shell);
}