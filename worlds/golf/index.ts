import * as THREE from "three";
import { COASTAL_LINKS_CHART_PALETTE } from "../../src/engine/charts/chart-palette.js";
import { computePanelCamera } from "../../src/engine/panel-camera.js";
import { attachStopMounts } from "../shared/stop-kit.js";
import type { WorldModule, WorldStop } from "../types.js";
import { loadGolfAssets, type GolfAssets } from "./asset-store.js";
import { CourseLayout } from "./course-layout.js";
import { createOcean, type Ocean } from "./ocean.js";
import { createCypresses, createFescue, createFlags, createShoreRocks, type Flags } from "./props.js";
import { createSky, type Sky } from "./sky.js";
import { coastalHazeColor } from "./sky-colors.js";
import { createCliffs, createTurf } from "./terrain.js";

const ACCENTS = [0xf2c14e, 0x1e88e5, 0xe53935, 0x4dd0e1, 0xf5f1e6];
const SUN_DIRECTION = new THREE.Vector3(0.5, 0.66, -0.56).normalize();
const SUN_DISTANCE = 70;

interface CourseScene {
  ocean: Ocean;
  sky: Sky;
  flags: Flags;
  sun: THREE.DirectionalLight;
}

let assets: GolfAssets | null = null;
let course: CourseScene | null = null;

function createSun(): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(0xfff3dc, 3.3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 150;
  sun.shadow.camera.left = sun.shadow.camera.bottom = -27;
  sun.shadow.camera.right = sun.shadow.camera.top = 27;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  return sun;
}

export const golfWorld: WorldModule = {
  id: "golf",
  displayName: "Coastal links",
  themeId: "coastal-links",
  chartPalette: COASTAL_LINKS_CHART_PALETTE,
  rendering: { exposure: 1, postFx: false, maxPixelRatio: 2, cameraFar: 3200, chartStageLights: false, largeLaptopPie: true, outlinedLabels: true },

  async load(renderer) {
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    assets = await loadGolfAssets(renderer);
  },

  build(scene, stopCount, options = {}) {
    if (!assets) throw new Error("golf: load() must finish before build()");
    const chartStopMask = options.chartStopMask ?? [];
    const layout = new CourseLayout(Math.max(1, stopCount));

    scene.background = coastalHazeColor();
    scene.fog = new THREE.Fog(coastalHazeColor(), 130, 900);
    scene.environment = assets.environment;
    scene.environmentIntensity = 0.85;

    const sun = createSun();
    // Sky bounce on the camera side, so chart faces stay close to their palette colour.
    const bounce = new THREE.DirectionalLight(0xeaf4ff, 1.15);
    bounce.position.set(0.15, 0.12, -1);
    scene.add(sun, sun.target, bounce);
    const sky = createSky(assets);
    const { group: rocks, footprints } = createShoreRocks(layout, assets);
    const ocean = createOcean(layout, assets, footprints);
    const flags = createFlags(layout);
    scene.add(
      createTurf(layout, assets),
      createCliffs(layout, assets),
      rocks,
      ocean.mesh,
      sky.group,
      createCypresses(layout, assets),
      createFescue(layout, assets),
      flags.group,
    );
    course = { ocean, sky, flags, sun };

    const stops: WorldStop[] = [];
    for (let i = 0; i < stopCount; i++) {
      const { panel } = layout.plans[i]!;
      const group = new THREE.Group();
      group.position.set(layout.stopX(i), 0, 0);
      // The panel camera sits on the group's +z side, so +z points away from the view.
      const facing = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        Math.atan2(-panel.look[0], -panel.look[1]),
      );
      group.quaternion.copy(facing);
      const { panelMount, chartMount } = attachStopMounts(group, facing, 0.48, { skipPanelBackdrop: true });
      chartMount.position.set(0, 0.13, 0.52).applyQuaternion(facing.clone().invert());
      panelMount.position.set(...panel.mount).applyQuaternion(facing.clone().invert());
      scene.add(group);

      const centre = new THREE.Vector3(layout.stopX(i), 1.2, 2);
      stops.push({
        index: i,
        id: `coast-${i + 1}`,
        focus: centre,
        bounds: new THREE.Box3().setFromCenterAndSize(centre, new THREE.Vector3(24, 14, 24)),
        group,
        panelMount,
        chartMount,
        panelView: { lift: panel.lift, roll: 0, fill: 0.61 },
        accent: ACCENTS[i % ACCENTS.length]!,
        chartStop: chartStopMask[i] ?? false,
      });
    }
    return stops;
  },

  /** Low pass along the bluff, banking toward the water so the inlet and cliffs slide by. */
  buildSegmentFlight(from, to, fromStop, toStop) {
    const a = fromStop.focus;
    const b = toStop.focus;
    const travel = b.x - a.x;
    const heading = Math.sign(travel) || 1;
    const reach = Math.abs(travel);
    const cruise = 6.2 + Math.min(reach * 0.03, 5);
    const at = (t: number, y: number, z: number) => new THREE.Vector3(a.x + travel * t, y, z);
    const positions = [
      from.position.clone(),
      at(0.24, Math.max(cruise, from.position.y * 0.9), -7),
      at(0.55, cruise, 0),
      at(0.82, Math.max(cruise * 0.9, to.position.y * 0.85), -6),
      to.position.clone(),
    ];
    const targets = [
      from.target.clone(),
      at(0.24, 1.5, 9).add(new THREE.Vector3(heading * 16, 0, 0)),
      at(0.55, -0.5, 10).add(new THREE.Vector3(heading * 20, 0, 0)),
      at(0.95, 1, 7),
      to.target.clone(),
    ];
    return {
      segment: new THREE.CatmullRomCurve3(positions, false, "centripetal"),
      target: new THREE.CatmullRomCurve3(targets, false, "centripetal"),
    };
  },

  tick(elapsed, stops, ctx) {
    if (!course) return;
    const t = elapsed * 0.001;
    course.ocean.setTime(t);
    course.flags.setTime(t);
    course.sky.update(t, ctx.cameraPosition);
    const stop = stops[ctx.activeIndex];
    if (stop) {
      const { sun } = course;
      sun.target.position.set(stop.focus.x, 0, 1);
      sun.position.copy(sun.target.position).addScaledVector(SUN_DIRECTION, SUN_DISTANCE);
      sun.target.updateMatrixWorld();
    }
  },

  getCameraPose(stop, viewport) {
    return computePanelCamera(stop.panelMount ?? stop.group!, stop.group!, viewport, viewport.panelPx, stop.panelView).pose;
  },

  dispose() {
    course = null;
    assets = null;
  },
};
