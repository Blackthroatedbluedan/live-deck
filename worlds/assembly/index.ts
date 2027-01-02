import * as THREE from "three";
import { ASSEMBLY_LINE_CHART_PALETTE } from "../../src/engine/charts/chart-palette.js";
import { computePanelCamera } from "../../src/engine/panel-camera.js";
import { attachStopMounts } from "../shared/stop-kit.js";
import type { WorldModule, WorldStop, WorldTickContext } from "../types.js";
import { loadAssemblyAssets, type AssemblyAssets } from "./asset-store.js";
import { STATION_SPACING, STEEL_BLUE } from "./constants.js";
import { LineLayout } from "./line-layout.js";
import { buildConveyorRun, buildHallShell, buildStation } from "./props.js";

export { ASSEMBLY_CHART_PAD_TOP_Y } from "./constants.js";

const ACCENTS = [0xffcc00, 0x3d5a80, 0xf28c28, 0x4a4e57, 0xf4f1ea, 0x8a9098];

interface AssemblyEnv {
  beltItems: THREE.InstancedMesh | null;
  beltCount: number;
  beltPhase: number;
  beltLength: number;
  armPivots: THREE.Object3D[];
  weldLights: THREE.PointLight[];
}

let assets: AssemblyAssets | null = null;
let env: AssemblyEnv = { beltItems: null, beltCount: 0, beltPhase: 0, beltLength: 1, armPivots: [], weldLights: [] };

function skyTint(): THREE.Color {
  return new THREE.Color(0xe8eef5);
}

export const assemblyWorld: WorldModule = {
  id: "assembly",
  displayName: "Assembly line",
  themeId: "bright-factory",
  chartPalette: ASSEMBLY_LINE_CHART_PALETTE,
  rendering: {
    exposure: 1.05,
    postFx: false,
    maxPixelRatio: 2,
    cameraFar: 420,
    chartStageLights: false,
    largeLaptopPie: true,
    outlinedLabels: true,
  },

  async load(renderer) {
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    assets = await loadAssemblyAssets(renderer);
  },

  build(scene, stopCount, options = {}) {
    if (!assets) throw new Error("assembly: load() must finish before build()");
    const chartStopMask = options.chartStopMask ?? [];
    const layout = new LineLayout(Math.max(1, stopCount));
    const lineLen = layout.lineLength();
    env = { beltItems: null, beltCount: 0, beltPhase: 0, beltLength: lineLen, armPivots: [], weldLights: [] };

    scene.background = skyTint();
    scene.fog = new THREE.Fog(skyTint().getHex(), 55, 220);
    scene.environment = assets.environment;
    scene.environmentIntensity = 0.95;

    scene.add(new THREE.HemisphereLight(0xdce8ff, 0x3a4048, 0.55));
    const sun = new THREE.DirectionalLight(0xfff7ec, 2.6);
    sun.position.set(28, 42, 18);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 140;
    const span = lineLen * 0.55;
    sun.shadow.camera.left = -span;
    sun.shadow.camera.right = span;
    sun.shadow.camera.top = 40;
    sun.shadow.camera.bottom = -40;
    sun.shadow.bias = -0.00035;
    scene.add(sun);

    const floorMat = new THREE.MeshStandardMaterial({
      map: assets.textures.floorConcrete,
      roughness: 0.38,
      metalness: 0.08,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(lineLen + 30, 52), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.position.set(((stopCount - 1) * STATION_SPACING) / 2, 0, 0);
    floor.userData.assemblyFloor = true;
    scene.add(floor);

    const lane = new THREE.Mesh(
      new THREE.PlaneGeometry(lineLen - 6, 3.2),
      new THREE.MeshStandardMaterial({
        map: assets.textures.floorLane,
        roughness: 0.42,
        metalness: 0.05,
        transparent: true,
        opacity: 0.92,
      }),
    );
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(((stopCount - 1) * STATION_SPACING) / 2, 0.02, 0);
    scene.add(lane);

    const clerestoryMat = new THREE.MeshBasicMaterial({
      map: assets.textures.clerestoryBand,
      fog: false,
      side: THREE.BackSide,
    });
    const clerestory = new THREE.Mesh(new THREE.CylinderGeometry(lineLen * 0.55, lineLen * 0.55, 14, 48, 1, true), clerestoryMat);
    clerestory.rotation.x = Math.PI / 2;
    clerestory.position.set(((stopCount - 1) * STATION_SPACING) / 2, 7, 0);
    scene.add(clerestory);

    buildHallShell(scene, assets, lineLen);
    const mainBelt = new THREE.Group();
    mainBelt.position.set(0, 0, 0);
    scene.add(mainBelt);
    buildConveyorRun(mainBelt, assets, lineLen - 12);
    mainBelt.position.set(((stopCount - 1) * STATION_SPACING) / 2 - lineLen / 2 + 6, 0, 0);

    const crateGeo = new THREE.BoxGeometry(0.55, 0.42, 0.55);
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x8a939f, metalness: 0.35, roughness: 0.5 });
    const beltCount = Math.min(40, stopCount * 5 + 6);
    const beltItems = new THREE.InstancedMesh(crateGeo, crateMat, beltCount);
    beltItems.castShadow = true;
    beltItems.name = "belt-items";
    scene.add(beltItems);
    env.beltItems = beltItems;
    env.beltCount = beltCount;

    const stops: WorldStop[] = [];
    for (let i = 0; i < stopCount; i++) {
      const x = layout.stopX(i);
      const plan = layout.plans[i]!;
      const isChart = chartStopMask[i] ?? false;
      const point = new THREE.Vector3(x, 0, 0);
      const group = new THREE.Group();
      group.position.copy(point);
      const facing = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        Math.atan2(-plan.panelLook[0], -plan.panelLook[1]),
      );
      group.quaternion.copy(facing);
      const facingInv = facing.clone().invert();

      const { panelMount, chartMount } = attachStopMounts(group, facing, 0.4, {
        skipPanelBackdrop: isChart,
      });
      const chartTurn = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        Math.atan2((plan.chartLook ?? plan.panelLook)[0], (plan.chartLook ?? plan.panelLook)[1]),
      );
      chartMount.position.set(0, 0.14, 0.52).applyQuaternion(facingInv);
      chartMount.quaternion.multiply(chartTurn);
      panelMount.position.set(1.4, 5.2, 4.3).applyQuaternion(facingInv);

      const built = buildStation(group, assets, plan, i);
      if (built.armPivot) env.armPivots.push(built.armPivot);
      if (built.weldGlow) env.weldLights.push(built.weldGlow);

      buildConveyorRun(group, assets, STATION_SPACING * 0.85);

      scene.add(group);
      const centre = new THREE.Vector3(x, 1.2, 5.5);
      stops.push({
        index: i,
        id: `station-${i + 1}`,
        focus: centre,
        bounds: new THREE.Box3().setFromCenterAndSize(centre, new THREE.Vector3(16, 10, 14)),
        group,
        panelMount,
        chartMount,
        panelView: { lift: plan.lift, roll: -0.045, fill: 0.58 },
        accent: ACCENTS[i % ACCENTS.length] ?? STEEL_BLUE,
        chartStop: isChart,
      });
    }

    return stops;
  },

  buildSegmentFlight(from, to, fromStop, toStop) {
    const a = fromStop.group!.position;
    const b = toStop.group!.position;
    const along = b.clone().sub(a);
    const dist = along.length() || 1;
    along.normalize();
    const side = new THREE.Vector3().crossVectors(along, new THREE.Vector3(0, 1, 0)).normalize();

    const rideH = 1.25 + Math.min(dist * 0.028, 1.05);
    const approach = a.clone().add(along.clone().multiplyScalar(-4.5));
    approach.y = rideH;
    approach.add(side.clone().multiplyScalar(1.8));
    const mid = a.clone().lerp(b, 0.5);
    mid.y = rideH + 0.45;
    const depart = b.clone().add(along.clone().multiplyScalar(-3.8));
    depart.y = rideH + 0.2;

    return {
      segment: new THREE.CatmullRomCurve3(
        [from.position.clone(), approach, mid, depart, to.position.clone()],
        false,
        "centripetal",
      ),
      target: new THREE.CatmullRomCurve3(
        [from.target, fromStop.focus.clone(), fromStop.focus.clone().lerp(toStop.focus, 0.5), toStop.focus, to.target],
        false,
        "centripetal",
      ),
    };
  },

  tick(elapsed, stops, ctx: WorldTickContext) {
    const t = elapsed * 0.001;
    env.beltPhase = (t * 2.6) % env.beltLength;
    if (env.beltItems && env.beltCount > 0) {
      const dummy = new THREE.Object3D();
      const originX = stops[0]?.group?.position.x ?? 0;
      for (let i = 0; i < env.beltCount; i++) {
        const phase = ((i / env.beltCount) * env.beltLength + env.beltPhase) % env.beltLength;
        dummy.position.set(originX + phase - env.beltLength * 0.35, 0.78, ((i * 3) % 5) * 0.28 - 0.56);
        dummy.rotation.y = t * 0.7 + i * 0.4;
        dummy.updateMatrix();
        env.beltItems.setMatrixAt(i, dummy.matrix);
      }
      env.beltItems.instanceMatrix.needsUpdate = true;
    }

    for (let i = 0; i < env.armPivots.length; i++) {
      const pivot = env.armPivots[i]!;
      pivot.rotation.z = (i === ctx.activeIndex ? Math.sin(t * 2.2) * 0.38 : 0.06) + (i % 2 ? 0.15 : -0.08);
    }
    for (const light of env.weldLights) {
      light.intensity = 1.8 + Math.sin(t * 14) * 0.9;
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
    return computePanelCamera(
      stop.panelMount ?? stop.group!,
      stop.group!,
      viewport,
      viewport.panelPx,
      stop.panelView,
    ).pose;
  },

  dispose() {
    assets = null;
    env = { beltItems: null, beltCount: 0, beltPhase: 0, beltLength: 1, armPivots: [], weldLights: [] };
  },
};