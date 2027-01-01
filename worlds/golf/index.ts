import * as THREE from "three";
import { COASTAL_LINKS_CHART_PALETTE } from "../../src/engine/charts/chart-palette.js";
import { coastalSkyFogHex } from "./sky-colors.js";
import {
  disposeCoastalEnvironment,
  loadCoastalEnvironment,
  setCoastalTextureQuality,
  type CoastalPbrKit,
} from "./coastal-pbr.js";
import type { WorldModule, WorldStop, WorldTickContext } from "../types.js";
import { computePanelCamera } from "../../src/engine/panel-camera.js";
import type { SegmentFlightPaths } from "../../src/engine/camera-flight.js";
import { attachStopMounts, mulberry32 } from "../shared/stop-kit.js";
import {
  buildBunker,
  buildCartPath,
  buildFlag,
  buildGreenComplex,
  buildIcePlantPatch,
  buildStripedFairway,
  buildTeeBox,
  buildYardageStone,
  decorativeCypress,
  createCliffRocks,
  createCliffWall,
  createDriftingClouds,
  createFairwayTextures,
  createMiddaySky,
  createOceanMesh,
  createStaticOceanBackdrop,
  createSunBillboard,
  createSurfFoam,
  createVegetation,
  createWindUniforms,
  tickDriftingClouds,
  fairwayMat,
  sandMat,
  type DriftingCloud,
  type FlagParts,
  type WindUniforms,
} from "./coastal-assets.js";
import type { OceanMesh } from "./coastal-assets.js";

const WORLD_CHART_CLEAR_R = 32;
const COAST_SPACING = 44;

/** World Y of raised chart grass disc (terrain caps). */
export const GOLF_CHART_DISC_TOP_Y = 0.28;

type StopKind =
  | "bluff-intro"
  | "bluff-agenda"
  | "par3-point"
  | "chasm-carry"
  | "bluff-edge"
  | "hourglass-par3"
  | "seawall-close";

const STOP_KINDS: StopKind[] = [
  "bluff-intro",
  "bluff-agenda",
  "par3-point",
  "chasm-carry",
  "bluff-edge",
  "hourglass-par3",
  "seawall-close",
];

const ACCENTS = [0xf2c14e, 0x1e88e5, 0xe53935, 0x4dd0e1, 0x1a3a6b, 0xf5f1e6, 0xe53935];

let skyRig: THREE.Group | null = null;
let skyClouds: DriftingCloud[] = [];
let flagParts: FlagParts[] = [];
let windUniforms: WindUniforms | null = null;
let oceanMesh: OceanMesh | null = null;
let sunLight: THREE.DirectionalLight | null = null;

function stopKind(i: number): StopKind {
  return STOP_KINDS[i % STOP_KINDS.length] ?? "bluff-intro";
}

function coastPosition(i: number, kind: StopKind): THREE.Vector3 {
  const x = i * COAST_SPACING;
  let z = 4 + Math.sin(i * 0.55) * 3;
  if (kind === "par3-point") z = -6;
  if (kind === "chasm-carry") z = 2;
  if (kind === "hourglass-par3") z = -2;
  if (kind === "seawall-close") z = 8;
  return new THREE.Vector3(x, 0, z);
}

function stopYaw(kind: StopKind, i: number): number {
  const base = -Math.PI * 0.22;
  if (kind === "chasm-carry") return base + 0.15;
  if (kind === "par3-point") return base + 0.35;
  return base + i * 0.03;
}

function buildHoleVignette(
  group: THREE.Group,
  kind: StopKind,
  chartStop: boolean,
  rng: () => number,
  textures: CoastalPbrKit,
) {
  const fairA = fairwayMat(textures.fairA);
  const fairB = fairwayMat(textures.fairB);
  const fringe = fairwayMat(textures.fringe, 0.88);
  const greenMat = fairwayMat(textures.fairA, 0.72);
  greenMat.color.setHex(0x72e090);
  const rough = fairwayMat(textures.rough, 0.94);
  const sand = sandMat(textures.sand);

  const roughPad = new THREE.Mesh(new THREE.CircleGeometry(22, 24), rough);
  roughPad.rotation.x = -Math.PI / 2;
  roughPad.position.y = 0.02;
  roughPad.receiveShadow = true;
  group.add(roughPad);

  if (kind === "par3-point") {
    buildStripedFairway(group, 10, 4, { a: fairA, b: fairB });
    buildGreenComplex(group, chartStop, { fairA, fairB, fringe, green: greenMat });
    buildBunker(group, 2.5, 2.2, rng, sand);
    buildBunker(group, -2.8, -1.8, rng, sand);
    buildTeeBox(group, -8, 3, chartStop);
    buildIcePlantPatch(group, -6, -10, rng);
  } else if (kind === "chasm-carry") {
    buildStripedFairway(group, 14, 0, { a: fairA, b: fairB });
    buildGreenComplex(group, chartStop, { fairA, fairB, fringe, green: greenMat });
    buildBunker(group, -4, 6, rng, sand);
    buildTeeBox(group, -12, -2, chartStop);
    buildYardageStone(group, -6, 3, 165);
  } else if (kind === "bluff-edge") {
    buildStripedFairway(group, 16, -1, { a: fairA, b: fairB });
    buildGreenComplex(group, chartStop, { fairA, fairB, fringe, green: greenMat });
    buildBunker(group, 5, 5, rng, sand);
    buildTeeBox(group, -13, 2, chartStop);
    buildIcePlantPatch(group, 8, -9, rng);
  } else if (kind === "hourglass-par3") {
    buildStripedFairway(group, 8, 2, { a: fairA, b: fairB });
    const tight = new THREE.Mesh(
      new THREE.CylinderGeometry(2.2, 2.6, 0.12, 24),
      greenMat,
    );
    tight.position.set(0, 0.1, 0.2);
    group.add(tight);
    buildGreenComplex(group, chartStop, { fairA, fairB, fringe, green: greenMat });
    buildBunker(group, -3.5, 3.5, rng, sand);
    buildBunker(group, 3.5, -3, rng, sand);
    buildTeeBox(group, -7, -4, chartStop);
  } else if (kind === "seawall-close") {
    buildStripedFairway(group, 20, 1, { a: fairA, b: fairB });
    buildGreenComplex(group, chartStop, { fairA, fairB, fringe, green: greenMat });
    decorativeCypress(group, 2, -3);
    buildTeeBox(group, -14, 0, chartStop);
    buildYardageStone(group, -4, 6, 520);
  } else {
    buildStripedFairway(group, 12, 0, { a: fairA, b: fairB });
    buildGreenComplex(group, chartStop, { fairA, fairB, fringe, green: greenMat });
    buildTeeBox(group, -9, 0, chartStop);
    buildBunker(group, -3, -5, rng, sand);
    if (kind === "bluff-agenda") buildYardageStone(group, 4, -6, 110);
  }

  group.traverse((o) => {
    if (o instanceof THREE.Mesh && o.userData.golfTerrain) {
      o.receiveShadow = true;
      o.castShadow = true;
    }
  });
}

export const golfWorld: WorldModule = {
  id: "golf",
  displayName: "Coastal links",
  themeId: "coastal-links",
  chartPalette: COASTAL_LINKS_CHART_PALETTE,

  configureRenderer(renderer) {
    setCoastalTextureQuality(renderer);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  },

  prepareScene(scene, renderer) {
    return loadCoastalEnvironment(scene, renderer);
  },

  build(scene, stopCount, options = {}) {
    const rng = mulberry32(options.seed ?? 91);
    const chartStopMask = options.chartStopMask ?? [];
    flagParts = [];
    windUniforms = createWindUniforms();

    scene.background = null;
    scene.fog = new THREE.Fog(coastalSkyFogHex(), 120, 420);

    skyRig = createMiddaySky();
    scene.add(skyRig);
    skyRig.add(createSunBillboard());
    skyClouds = createDriftingClouds(4);
    for (const c of skyClouds) {
      skyRig.add(c.root);
    }

    scene.add(new THREE.HemisphereLight(0xf0f6ff, 0x3a6848, 0.55));
    const sun = new THREE.DirectionalLight(0xfff9ef, 1.05);
    sun.position.set(-42, 72, 28);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 110;
    const sh = 38;
    sun.shadow.camera.left = -sh;
    sun.shadow.camera.right = sh;
    sun.shadow.camera.top = sh;
    sun.shadow.camera.bottom = -sh;
    sun.shadow.bias = -0.00015;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);
    scene.add(sun.target);
    sunLight = sun;
    const fill = new THREE.DirectionalLight(0xc8dcff, 0.28);
    fill.position.set(40, 28, -36);
    scene.add(fill);
    scene.add(new THREE.AmbientLight(0xe8f0ff, 0.18));

    const textures = createFairwayTextures();
    const courseLen = COAST_SPACING * Math.max(stopCount, 1) + 80;
    const chartClearWorld: THREE.Vector3[] = [];
    const stops: WorldStop[] = [];
    const pathPts: THREE.Vector3[] = [];

    scene.add(createStaticOceanBackdrop(textures));
    oceanMesh = createOceanMesh(windUniforms, textures);
    scene.add(oceanMesh);
    scene.add(createCliffWall(courseLen, textures));
    scene.add(createCliffRocks(56, courseLen, rng, textures));
    scene.add(createSurfFoam(42, courseLen, rng));

    const roughSegX = Math.max(32, Math.ceil(courseLen / 4));
    const baseRoughGeo = new THREE.PlaneGeometry(courseLen, 95, roughSegX, 16);
    baseRoughGeo.rotateX(-Math.PI / 2);
    const roughPos = baseRoughGeo.attributes.position;
    for (let v = 0; v < roughPos.count; v++) {
      const x = roughPos.getX(v);
      const z = roughPos.getZ(v);
      const und =
        Math.sin(x * 0.07) * 0.12 +
        Math.cos(z * 0.05) * 0.09 +
        Math.sin((x + z) * 0.04) * 0.06;
      roughPos.setY(v, und);
    }
    baseRoughGeo.computeVertexNormals();
    const baseRough = new THREE.Mesh(baseRoughGeo, fairwayMat(textures.rough, 0.94));
    baseRough.position.set(((stopCount - 1) * COAST_SPACING) / 2, -0.05, 8);
    baseRough.receiveShadow = true;
    baseRough.userData.golfTerrain = true;
    scene.add(baseRough);

    for (let i = 0; i < stopCount; i++) {
      const kind = stopKind(i);
      const point = coastPosition(i, kind);
      pathPts.push(point.clone());
      const isChart = chartStopMask[i] ?? false;
      if (isChart) chartClearWorld.push(point.clone());

      const group = new THREE.Group();
      group.position.copy(point);
      const yaw = stopYaw(kind, i);
      const faceCam = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0));
      group.quaternion.copy(faceCam);

      const { panelMount, chartMount } = attachStopMounts(group, faceCam, 0.48, {
        skipPanelBackdrop: true,
      });
      chartMount.position.set(0, 0.13, 0.52);
      panelMount.position.set(-2.8, 2.45, 5.2);

      const accent = ACCENTS[i % ACCENTS.length]!;
      buildHoleVignette(group, kind, isChart, rng, textures);

      if (!isChart) {
        flagParts.push(buildFlag(group, accent, i, { x: 0.1, z: 0.05 }));
      } else {
        flagParts.push(buildFlag(group, 0xf5f1e6, i, { x: 2.6, z: -2.6 }));
      }

      if (isChart) {
        const cap = new THREE.Mesh(
          new THREE.CylinderGeometry(WORLD_CHART_CLEAR_R * 0.9, WORLD_CHART_CLEAR_R * 0.94, 0.38, 32),
          fairwayMat(textures.fairA, 0.78),
        );
        cap.position.set(0, 0.1, 0.15);
        cap.userData.golfChartDiscCap = true;
        cap.receiveShadow = true;
        group.add(cap);
      }

      const decor = new THREE.Group();
      decor.name = "stop-decor";
      group.add(decor);

      scene.add(group);
      const focus = point.clone().add(new THREE.Vector3(-5, 1.2, 7));
      if (isChart) focus.y += 0.4;
      stops.push({
        index: i,
        id: `coast-${i + 1}`,
        focus,
        bounds: new THREE.Box3().setFromCenterAndSize(point, new THREE.Vector3(24, 14, 24)),
        group,
        panelMount,
        chartMount,
        accent,
        chartStop: isChart,
      });
    }

    createVegetation(scene, courseLen, rng, chartClearWorld, windUniforms, WORLD_CHART_CLEAR_R, textures);

    if (pathPts.length > 1) {
      const cartPts = pathPts.map((p) => p.clone().add(new THREE.Vector3(6, 0, 14)));
      scene.add(buildCartPath(cartPts, textures));
    }

    return stops;
  },

  buildSegmentFlight(from, to, fromStop, toStop): SegmentFlightPaths {
    const a = fromStop.group!.position;
    const b = toStop.group!.position;
    const along = b.clone().sub(a);
    const dist = along.length() || 1;
    along.normalize();
    const side = new THREE.Vector3().crossVectors(along, new THREE.Vector3(0, 1, 0)).normalize();

    const lowH = 2.8 + Math.min(dist * 0.05, 3.5);
    const tee = a.clone().add(along.clone().multiplyScalar(-12));
    tee.y = lowH;
    const mid = a.clone().lerp(b, 0.38);
    mid.add(side.multiplyScalar(Math.sin(dist * 0.06) * 4));
    mid.y = lowH + 3.2;
    mid.z -= 8;
    const overWater = new THREE.Vector3(
      (a.x + b.x) / 2,
      lowH + 5.5,
      Math.min(a.z, b.z) - 18,
    );
    const approach = b.clone().add(along.clone().multiplyScalar(-6));
    approach.y = lowH + 1.2;

    const positions =
      dist > 50
        ? [from.position.clone(), tee, mid, overWater, approach, to.position.clone()]
        : [from.position.clone(), tee, mid, approach, to.position.clone()];
    const lookA = fromStop.focus.clone();
    const lookB = toStop.focus.clone();
    const lookMid = lookA.clone().lerp(lookB, 0.5);
    lookMid.y += 1.2;
    const targets =
      dist > 50
        ? [from.target, lookA, lookMid, lookB.clone().add(new THREE.Vector3(0, 0, -6)), lookB, to.target]
        : [from.target, lookA, lookMid, lookB, to.target];

    return {
      segment: new THREE.CatmullRomCurve3(positions, false, "centripetal"),
      target: new THREE.CatmullRomCurve3(targets, false, "centripetal"),
    };
  },

  tick(elapsed, stops, ctx: WorldTickContext) {
    const t = elapsed * 0.001;
    if (windUniforms) windUniforms.uTime.value = t;
    if (skyClouds.length) {
      const lookTarget = ctx.cameraPosition.clone().add(ctx.cameraForward);
      tickDriftingClouds(skyClouds, t, lookTarget);
    }
    if (oceanMesh) {
      const nearZ = ctx.cameraPosition.z - oceanMesh.position.z;
      oceanMesh.visible = Math.abs(nearZ) < 110;
      oceanMesh.position.x = ctx.cameraPosition.x * 0.12 + 48;
      const nm = (oceanMesh.material as THREE.MeshStandardMaterial).normalMap;
      if (nm) {
        nm.offset.x = (t * 0.022) % 1;
        nm.offset.y = (t * 0.015) % 1;
      }
    }
    if (sunLight && stops[ctx.activeIndex]?.group) {
      const p = stops[ctx.activeIndex]!.group!.position;
      sunLight.target.position.lerp(p, 0.08);
      sunLight.target.updateMatrixWorld();
    }
    for (const f of flagParts) {
      f.flagPhaseUniform.value = t * 2.8 + f.phase;
      f.cloth.rotation.y = Math.sin(t * 3.5 + f.phase) * 0.32;
      f.cloth.position.x = f.baseX + Math.sin(t * 2.6 + f.phase) * 0.06;
    }
    if (skyRig) skyRig.position.copy(ctx.cameraPosition);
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
    skyRig = null;
    skyClouds = [];
    flagParts = [];
    windUniforms = null;
    oceanMesh = null;
    sunLight = null;
    disposeCoastalEnvironment();
  },
};