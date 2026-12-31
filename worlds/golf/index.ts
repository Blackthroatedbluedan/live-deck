import * as THREE from "three";
import type { WorldModule, WorldStop } from "../types.js";
import { computePanelCamera } from "../../src/engine/panel-camera.js";
import { attachStopMounts, mulberry32 } from "../shared/stop-kit.js";

const HOLE_SPACING = 28;
const PALETTE = [0x3d7c47, 0x4ade80, 0xfbbf24, 0xe879f9, 0x38bdf8, 0xf97316];

export const golfWorld: WorldModule = {
  id: "golf",
  displayName: "Golf course",

  build(scene, stopCount, options = {}) {
    const rng = mulberry32(options.seed ?? 71);
    scene.background = new THREE.Color(0x4a3728);
    scene.fog = new THREE.Fog(0x6b4f3a, 35, 220);

    scene.add(new THREE.HemisphereLight(0xffd6a8, 0x2a4a32, 0.55));
    const sun = new THREE.DirectionalLight(0xffcc88, 0.85);
    sun.position.set(-40, 55, 30);
    scene.add(sun);
    scene.add(new THREE.AmbientLight(0x554433, 0.25));

    const terrain = new THREE.Mesh(
      new THREE.PlaneGeometry(HOLE_SPACING * stopCount + 40, 90, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0x2d5a34, roughness: 0.92 }),
    );
    terrain.rotation.x = -Math.PI / 2;
    terrain.position.set(((stopCount - 1) * HOLE_SPACING) / 2, -0.02, 0);
    scene.add(terrain);

    const stops: WorldStop[] = [];
    for (let i = 0; i < stopCount; i++) {
      const x = i * HOLE_SPACING;
      const z = Math.sin(i * 1.1) * 8 + (rng() - 0.5) * 3;
      const point = new THREE.Vector3(x, 0, z);
      const group = new THREE.Group();
      group.position.copy(point);
      const faceCam = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -Math.PI / 2 + i * 0.08, 0));
      group.quaternion.copy(faceCam);

      const { panelMount, chartMount } = attachStopMounts(group, faceCam, 0.5);
      panelMount.position.set(-2.2, 2.2, 4.5);

      const color = PALETTE[i % PALETTE.length]!;
      buildHole(group, i + 1, color, rng);

      const decor = new THREE.Group();
      decor.name = "stop-decor";
      decor.position.set(3.5, 0, -2);
      group.add(decor);

      scene.add(group);
      stops.push({
        index: i,
        id: `hole-${i + 1}`,
        focus: point.clone().add(new THREE.Vector3(0, 0.5, 0)),
        bounds: new THREE.Box3().setFromCenterAndSize(point, new THREE.Vector3(14, 8, 14)),
        group,
        panelMount,
        chartMount,
        accent: color,
      });
    }

    return stops;
  },

  getCameraPose(stop, viewport) {
    const mount = stop.panelMount ?? stop.group!;
    return computePanelCamera(mount, stop.group!, viewport, viewport.panelPx).pose;
  },
};

function buildHole(group: THREE.Group, num: number, accent: number, rng: () => number) {
  const fairway = new THREE.Mesh(
    new THREE.BoxGeometry(10, 0.08, 22),
    new THREE.MeshStandardMaterial({ color: 0x3a7d44, roughness: 0.85 }),
  );
  fairway.position.set(2, 0.04, 0);
  group.add(fairway);

  const green = new THREE.Mesh(
    new THREE.CylinderGeometry(2.4, 2.6, 0.12, 24),
    new THREE.MeshStandardMaterial({ color: 0x4ade80, roughness: 0.7 }),
  );
  green.position.set(6.5, 0.08, 0);
  group.add(green);

  const flag = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 2.2, 0.02),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc }),
  );
  flag.position.set(6.5, 1.2, 0);
  group.add(flag);

  const flagCloth = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.55),
    new THREE.MeshStandardMaterial({ color: accent, side: THREE.DoubleSide }),
  );
  flagCloth.position.set(7, 2.1, 0);
  group.add(flagCloth);

  const tee = new THREE.Mesh(
    new THREE.CylinderGeometry(0.35, 0.45, 0.1, 12),
    new THREE.MeshStandardMaterial({ color: 0x1e3a22 }),
  );
  tee.position.set(-4.5, 0.05, 0);
  group.add(tee);

  const bunker = new THREE.Mesh(
    new THREE.SphereGeometry(1.1, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xc4a574, roughness: 1 }),
  );
  bunker.position.set(3 + rng() * 2, 0, 4 + rng() * 2);
  bunker.scale.y = 0.35;
  group.add(bunker);

  const holeNum = new THREE.Mesh(
    new THREE.RingGeometry(0.35, 0.5, 16),
    new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.35 }),
  );
  holeNum.rotation.x = -Math.PI / 2;
  holeNum.position.set(-4.5, 0.12, 0);
  group.add(holeNum);
  void num;
}