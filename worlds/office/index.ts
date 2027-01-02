import * as THREE from "three";
import { OFFICE_CHART_PALETTE } from "../../src/engine/charts/chart-palette.js";
import { computePanelCamera } from "../../src/engine/panel-camera.js";
import { attachStopMounts, mulberry32 } from "../shared/stop-kit.js";
import type { WorldModule, WorldStop } from "../types.js";
import { loadOfficeAssets, type OfficeAssets } from "./asset-store.js";
import { createCity } from "./city.js";
import { createSky, HAZE, SUN_DIRECTION } from "./sky.js";
import { createStreetLife, type StreetLife } from "./street-life.js";
import { createTower, type Tower } from "./tower.js";
import { planTower, type Level } from "./tower-plan.js";
import { createTrees } from "./trees.js";

const ACCENTS = [0x2962ff, 0x00bfa5, 0xffb300, 0xff5252];
/** Chart mounts face -z; this turns them towards the cut side of the tower. */
const TOWARDS_VIEWER = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const CHART = new THREE.Vector3(0, 0.84, -4.15);
/** Pies lie flat and are seen from higher up, so they float nearer the cut, above the table. */
const PIE = new THREE.Vector3(0, 0.9, -2.35);

interface OfficeScene {
  tower: Tower;
  street: StreetLife;
  sun: THREE.DirectionalLight;
}

let assets: OfficeAssets | null = null;
let office: OfficeScene | null = null;
let renderer: THREE.WebGLRenderer | null = null;
/** Width over height of the window, so a phone pulls out far enough to show the city too. */
let aspect = 1.6;

function createSun(height: number): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(0xfff0d6, 3.3);
  const reach = 125;
  sun.target.position.set(0, 0, 0);
  sun.position.copy(SUN_DIRECTION).multiplyScalar(260 + height);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 620;
  sun.shadow.camera.left = sun.shadow.camera.bottom = -reach;
  sun.shadow.camera.right = sun.shadow.camera.top = reach;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.25;
  // Nothing that casts a shadow moves, so one render of the shadow map is enough.
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;
  return sun;
}

export const officeWorld: WorldModule = {
  id: "office",
  displayName: "Office tower cutaway",
  themeId: "office-tower",
  chartPalette: OFFICE_CHART_PALETTE,
  rendering: {
    exposure: 1,
    postFx: false,
    maxPixelRatio: 2,
    cameraFar: 2400,
    chartStageLights: false,
    largeLaptopPie: true,
    outlinedLabels: true,
    openStage: true,
    flyDurationMs: 4200,
  },

  async load(gl) {
    renderer = gl;
    gl.toneMapping = THREE.NeutralToneMapping;
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
    assets = await loadOfficeAssets(gl);
    // Upload every floor's light now, so the first pull-out does not stall on it.
    for (const { lightmap } of Object.values(assets.rooms)) gl.initTexture(lightmap);
    for (const texture of [assets.atlasColor, assets.atlasArm, ...Object.values(assets.tiles)]) gl.initTexture(texture);
  },

  build(scene, stopCount, options = {}) {
    if (!assets || !renderer) throw new Error("office: load() must finish before build()");
    const chartStopMask = options.chartStopMask ?? [];
    const slideTypes = options.slideTypes ?? new Array<string>(stopCount).fill("bullets");
    const levels = planTower(slideTypes.slice(0, stopCount), chartStopMask);
    const rng = mulberry32(2027);

    scene.background = HAZE.clone();
    scene.fog = new THREE.Fog(HAZE.clone(), 90, 820);
    scene.environment = assets.environment;
    scene.environmentIntensity = 0.95;

    const roofY = levels[levels.length - 1]!.y;
    const sun = createSun(roofY);
    const street = createStreetLife(assets, rng);
    scene.add(sun, sun.target, createSky(assets), createCity(assets, rng), createTrees(assets, rng), street.group);

    // One look around from the middle of the tower gives its glass a real city to mirror.
    const probe = new THREE.CubeCamera(1, 1600, new THREE.WebGLCubeRenderTarget(256, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, type: THREE.HalfFloatType }));
    probe.position.set(0, roofY * 0.5, -7);
    probe.update(renderer, scene);

    const tower = createTower(levels, chartStopMask, assets, probe.renderTarget.texture, rng);
    scene.add(tower.group);
    sun.shadow.needsUpdate = true;
    office = { tower, street, sun };

    const levelOf = new Map<number, Level>();
    for (const level of levels) if (level.stop !== undefined) levelOf.set(level.stop, level);

    return Array.from({ length: stopCount }, (_, i): WorldStop => {
      const level = levelOf.get(i)!;
      const group = new THREE.Group();
      group.position.set(0, level.y, 0);
      const { panelMount, chartMount } = attachStopMounts(group, TOWARDS_VIEWER, 0.48, { skipPanelBackdrop: true });
      chartMount.position.copy(slideTypes[i] === "pie" ? PIE : CHART);
      const roof = level.room === "roof";
      panelMount.position.set(0, level.room === "lobby" ? 3.05 : roof ? 2.7 : 2.3, -0.4);
      scene.add(group);

      const focus = new THREE.Vector3(0, level.y + 2.2, -3);
      return {
        index: i,
        id: `floor-${level.room}-${i + 1}`,
        focus,
        bounds: new THREE.Box3().setFromCenterAndSize(focus, new THREE.Vector3(20, 5, 14)),
        group,
        panelMount,
        chartMount,
        panelView: { lift: roof ? 1.1 : 0.5, roll: 0, fill: 0.62 },
        accent: ACCENTS[i % ACCENTS.length]!,
        chartStop: chartStopMask[i] ?? false,
      };
    });
  },

  /** Out through the cut, round to a view of the whole tower, then back in on the next floor. */
  buildSegmentFlight(from, to, fromStop, toStop) {
    const top = (office?.tower.top ?? 50) + 5;
    const side = toStop.index % 2 === 0 ? 1 : -1;
    const distance = Math.max(76, top * 1.6, 52 / aspect);
    const wide = (azimuth: number, height: number, reach: number) =>
      new THREE.Vector3(Math.sin(azimuth) * reach, height, Math.cos(azimuth) * reach);
    const middle = new THREE.Vector3(0, top * 0.46, -5);
    const climb = toStop.focus.y - fromStop.focus.y;
    const base = top * 0.5;
    const out = from.position.clone().lerp(wide(0.16 * side, from.position.y + 3, distance), 0.3);
    const back = to.position.clone().lerp(wide(0.3 * side, to.position.y + 3, distance), 0.3);
    return {
      segment: new THREE.CatmullRomCurve3(
        [
          from.position.clone(),
          out,
          wide(0.34 * side, base + 4 - climb * 0.1, distance * 0.96),
          wide(0.48 * side, base + 7 + climb * 0.1, distance),
          back,
          to.position.clone(),
        ],
        false,
        "centripetal",
      ),
      target: new THREE.CatmullRomCurve3(
        [
          from.target.clone(),
          from.target.clone().lerp(middle, 0.35),
          middle.clone(),
          middle.clone(),
          to.target.clone().lerp(middle, 0.25),
          to.target.clone(),
        ],
        false,
        "centripetal",
      ),
    };
  },

  tick(elapsed, _stops, ctx) {
    office?.street.tick(elapsed / 1000);
    office?.tower.update(ctx);
  },

  getCameraPose(stop, viewport) {
    aspect = viewport.width / Math.max(viewport.height, 1);
    return computePanelCamera(stop.panelMount ?? stop.group!, stop.group!, viewport, viewport.panelPx, stop.panelView).pose;
  },

  dispose() {
    office = null;
    assets = null;
    renderer = null;
  },
};
