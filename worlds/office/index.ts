import * as THREE from "three";
import { OFFICE_CHART_PALETTE } from "../../src/engine/charts/chart-palette.js";
import { roomScreen } from "../../src/engine/room-layout.js";
import { attachStopMounts, mulberry32 } from "../shared/stop-kit.js";
import type { CameraPose, WorldModule, WorldStop } from "../types.js";
import { loadOfficeAssets, type OfficeAssets } from "./asset-store.js";
import { createCity } from "./city.js";
import { createSky, HAZE, SUN_DIRECTION } from "./sky.js";
import { createStreetLife, type StreetLife } from "./street-life.js";
import { createTower, type Tower } from "./tower.js";
import { planTower, type Level } from "./tower-plan.js";
import { createTrees } from "./trees.js";

/** Chart mounts face -z; this turns them towards the cut side of the tower. */
const TOWARDS_VIEWER = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
/** Charts stand just inside the cut, in front of the furniture. */
const CHART = new THREE.Vector3(0, 1.2, -1.5);
/** Pies lie flat above the boardroom table. */
const PIE = new THREE.Vector3(0, 0.72, -2.4);
const LOBBY_CLEAR = 6.5;
const STOREY_CLEAR = 4.5;

/** Width of the view and how far down it looks, in degrees. */
const VIEWS = {
  portrait: { fov: 62, chart: 4, pie: 30, text: 7 },
  landscape: { fov: 48, chart: 3, pie: 27, text: 3 },
  laptop: { fov: 46, chart: 4, pie: 27, text: 4 },
};

interface OfficeScene {
  tower: Tower;
  street: StreetLife;
  sun: THREE.DirectionalLight;
}

let assets: OfficeAssets | null = null;
let office: OfficeScene | null = null;
let renderer: THREE.WebGLRenderer | null = null;
let rooms = new Map<number, Level>();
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
  theme: {
    "--text": "#f7f0e3",
    "--muted": "#d3c6b0",
    "--accent": "#e3b45a",
    "--accent2": "#c9694a",
    "--border": "rgba(227, 180, 90, 0.35)",
    "--panel-edge": "rgba(227, 180, 90, 0.5)",
    "--panel-glow": "0 0 0 transparent",
    "--panel-fill": "linear-gradient(165deg, rgba(46, 37, 30, 0.95), rgba(31, 25, 21, 0.95))",
    "--kpi": "#f3cf85",
    "--kpi-glow": "none",
  },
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

    // A pie lies over the boardroom table, where a board would cut the table in two.
    const boardStops = chartStopMask.map((chart, i) => chart && slideTypes[i] !== "pie");
    const tower = createTower(levels, boardStops, assets, probe.renderTarget.texture, rng);
    scene.add(tower.group);
    sun.shadow.needsUpdate = true;
    office = { tower, street, sun };

    rooms = new Map();
    for (const level of levels) if (level.stop !== undefined) rooms.set(level.stop, level);

    return Array.from({ length: stopCount }, (_, i): WorldStop => {
      const level = rooms.get(i)!;
      const group = new THREE.Group();
      group.position.set(0, level.y, 0);
      const { panelMount, chartMount } = attachStopMounts(group, TOWARDS_VIEWER, 0.48, { skipPanelBackdrop: true });
      chartMount.position.copy(slideTypes[i] === "pie" ? PIE : CHART);
      panelMount.position.set(0, 2.3, -0.4);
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
    return this.roomView!(stop, viewport, "");
  },

  /**
   * As far back as the camera can stand with the floor and ceiling edges still outside the picture, so the
   * open side of the room fills the window exactly.
   */
  roomView(stop, viewport, slideType): CameraPose {
    aspect = viewport.width / Math.max(viewport.height, 1);
    const level = rooms.get(stop.index)!;
    const view = VIEWS[roomScreen(viewport.width, viewport.height)];
    const pie = slideType === "pie";
    const pitch = THREE.MathUtils.degToRad(pie ? view.pie : stop.chartStop ? view.chart : level.room === "lobby" ? -view.text : view.text);
    const half = THREE.MathUtils.degToRad(view.fov / 2);
    const below = Math.tan(half + pitch);
    const above = Math.tan(half - pitch);
    const clear = level.room === "lobby" ? LOBBY_CLEAR : STOREY_CLEAR;
    let height = pie ? clear - 0.3 : (clear * below) / (above + below);
    if (level.room === "roof") height = 3.6;
    const back = (height / below) * 0.94;
    const position = new THREE.Vector3(0, level.y + height, back);
    const target = new THREE.Vector3(0, position.y - Math.sin(pitch) * 8, back - Math.cos(pitch) * 8);
    return { position, target, fov: view.fov };
  },

  chartPlaced(stop, extentAt) {
    office?.tower.placeBoard(stop.index, extentAt);
  },

  // Near the cut, where floor and ceiling leave room for a frame that fills the screen.
  framedChartAdvance: 1.1,

  chartFramed(stop, frameAt) {
    office?.tower.frameBoard(stop.index, frameAt(0.12));
  },

  dispose() {
    office = null;
    assets = null;
    renderer = null;
    rooms.clear();
  },
};
