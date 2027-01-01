import * as THREE from "three";
import { COASTAL_LINKS_CHART_PALETTE } from "../../src/engine/charts/chart-palette.js";
import { coastalSkyFogHex } from "./sky-colors.js";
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
  createCliffRocks,
  createFairwayTextures,
  createMiddaySky,
  createOceanMesh,
  createDriftingClouds,
  createSunBillboard,
  createSurfFoam,
  createVegetation,
  createWindUniforms,
  tickDriftingClouds,
  type DriftingCloud,
  fairwayMat,
  sandMat,
  type FlagParts,
  type WindUniforms,
} from "./coastal-assets.js";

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

const ACCENTS = [0xe3c58b, 0x2e86c1, 0xc8372d, 0x7fb8c9, 0x1f3a5f, 0xe3c58b, 0xc8372d];

let skyMesh: THREE.Mesh | null = null;
let skyClouds: DriftingCloud[] = [];
let flagParts: FlagParts[] = [];
let windUniforms: WindUniforms | null = null;
let oceanMesh: THREE.Mesh | null = null;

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
  textures: ReturnType<typeof createFairwayTextures>,
) {
  const fairA = fairwayMat(textures.fairA);
  const fairB = fairwayMat(textures.fairB);
  const fringe = fairwayMat(textures.fringe, 0.9);
  const greenMat = fairwayMat(textures.fairA, 0.68);
  greenMat.color.setHex(0x6ed492);
  const rough = fairwayMat(textures.rough, 0.95);
  const sand = sandMat(textures.sand);

  const roughPad = new THREE.Mesh(
    new THREE.CircleGeometry(22, 24),
    rough,
  );
  roughPad.rotation.x = -Math.PI / 2;
  roughPad.position.y = 0.02;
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
    const cypress = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.24, 2.8, 6),
      new THREE.MeshStandardMaterial({ color: 0x4a3528, roughness: 1 }),
    );
    cypress.position.set(2, 1.4, -3);
    cypress.userData.golfTree = true;
    group.add(cypress);
    for (let l = 0; l < 5; l++) {
      const cl = new THREE.Mesh(
        new THREE.BoxGeometry(1.3, 0.3, 1.0),
        new THREE.MeshStandardMaterial({ color: 0x2f5d3a, flatShading: true }),
      );
      cl.position.set(2 + (l % 2) * 0.2, 2.2 + l * 0.22, -3);
      cl.userData.golfTree = true;
      group.add(cl);
    }
    buildTeeBox(group, -14, 0, chartStop);
    buildYardageStone(group, -4, 6, 520);
  } else {
    buildStripedFairway(group, 12, 0, { a: fairA, b: fairB });
    buildGreenComplex(group, chartStop, { fairA, fairB, fringe, green: greenMat });
    buildTeeBox(group, -9, 0, chartStop);
    buildBunker(group, -3, -5, rng, sand);
    if (kind === "bluff-agenda") buildYardageStone(group, 4, -6, 110);
  }
}

export const golfWorld: WorldModule = {
  id: "golf",
  displayName: "Coastal links",
  themeId: "coastal-links",
  chartPalette: COASTAL_LINKS_CHART_PALETTE,

  build(scene, stopCount, options = {}) {
    const rng = mulberry32(options.seed ?? 91);
    const chartStopMask = options.chartStopMask ?? [];
    flagParts = [];
    windUniforms = createWindUniforms();

    scene.background = null;
    scene.fog = new THREE.Fog(coastalSkyFogHex(), 88, 345);

    skyMesh = createMiddaySky();
    scene.add(skyMesh);
    skyMesh.add(createSunBillboard());
    skyClouds = createDriftingClouds(4);
    for (const c of skyClouds) {
      skyMesh.add(c.root);
    }

    scene.add(new THREE.HemisphereLight(0xeef3ff, 0x3d6848, 0.82));
    const sun = new THREE.DirectionalLight(0xffffff, 0.98);
    sun.position.set(-38, 78, 32);
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xdce8ff, 0.42);
    fill.position.set(44, 34, -40);
    scene.add(fill);
    scene.add(new THREE.AmbientLight(0xd8e6f5, 0.28));

    const textures = createFairwayTextures();
    const courseLen = COAST_SPACING * Math.max(stopCount, 1) + 80;
    const chartClearWorld: THREE.Vector3[] = [];
    const stops: WorldStop[] = [];
    const pathPts: THREE.Vector3[] = [];

    oceanMesh = createOceanMesh(windUniforms);
    scene.add(oceanMesh);
    scene.add(createCliffRocks(72, courseLen, rng));
    scene.add(createSurfFoam(36, courseLen, rng));

    const baseRough = new THREE.Mesh(
      new THREE.PlaneGeometry(courseLen, 95, 1, 1),
      fairwayMat(textures.rough, 0.96),
    );
    baseRough.rotation.x = -Math.PI / 2;
    baseRough.position.set(((stopCount - 1) * COAST_SPACING) / 2, -0.05, 8);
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
        flagParts.push(buildFlag(group, 0xf2eee3, i, { x: 2.6, z: -2.6 }));
      }

      if (isChart) {
        const cap = new THREE.Mesh(
          new THREE.CylinderGeometry(WORLD_CHART_CLEAR_R * 0.9, WORLD_CHART_CLEAR_R * 0.94, 0.38, 32),
          fairwayMat(textures.fairA, 0.8),
        );
        cap.position.set(0, 0.1, 0.15);
        cap.userData.golfChartDiscCap = true;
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

    createVegetation(scene, courseLen, rng, chartClearWorld, windUniforms, WORLD_CHART_CLEAR_R);

    if (pathPts.length > 1) {
      const cartPts = pathPts.map((p) => p.clone().add(new THREE.Vector3(6, 0, 14)));
      scene.add(buildCartPath(cartPts));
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
      oceanMesh.position.x = ctx.cameraPosition.x * 0.15 + 40;
    }
    for (const f of flagParts) {
      f.flagPhaseUniform.value = t * 2.8 + f.phase;
      f.cloth.rotation.y = Math.sin(t * 3.5 + f.phase) * 0.32;
      f.cloth.position.x = f.baseX + Math.sin(t * 2.6 + f.phase) * 0.06;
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
    skyClouds = [];
    flagParts = [];
    windUniforms = null;
    oceanMesh = null;
  },
};