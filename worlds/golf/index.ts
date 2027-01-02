import * as THREE from "three";
import { COASTAL_LINKS_CHART_PALETTE } from "../../src/engine/charts/chart-palette.js";
import { computePanelCamera } from "../../src/engine/panel-camera.js";
import { attachStopMounts } from "../shared/stop-kit.js";
import type { WorldModule, WorldStop } from "../types.js";
import { loadGolfAssets, type GolfAssets } from "./asset-store.js";
import { CourseLayout } from "./course-layout.js";
import { createOcean, type Ocean } from "./ocean.js";
import { createCypresses, createFescue, createFlags, createGroves, createShoreRocks, type Flags } from "./props.js";
import { createSky, type Sky } from "./sky.js";
import { coastalHazeColor } from "./sky-colors.js";
import { createCliffs, createTurf } from "./terrain.js";

const ACCENTS = [0xf2c14e, 0x1e88e5, 0xe53935, 0x4dd0e1, 0xf5f1e6];
const SUN_DIRECTION = new THREE.Vector3(0.5, 0.66, -0.56).normalize();
const SUN_DISTANCE = 70;

interface CourseScene {
  /** Sky bounce from the camera side, so chart faces stay close to their palette colour. */
  bounce: THREE.DirectionalLight;
  /** View direction at each stop, in plan. */
  looks: THREE.Vector3[];
  ocean: Ocean;
  sky: Sky;
  flags: Flags;
  sun: THREE.DirectionalLight;
}

let assets: GolfAssets | null = null;
let course: CourseScene | null = null;
let lastTick = 0;

/** Signed shortest turn from one heading to another. */
function turnBetween(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/** Where the bounce light sits and how strong it is for a view direction. Charts facing away from the sun need more. */
function bounceFor(look: THREE.Vector3): { position: THREE.Vector3; intensity: number } {
  const away = Math.max(0, look.x * SUN_DIRECTION.x + look.z * SUN_DIRECTION.z);
  return { position: new THREE.Vector3(0.15, 0.12, 0).sub(look), intensity: 1.15 + away * 2.2 };
}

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
    const bounce = new THREE.DirectionalLight(0xeaf4ff);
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
      createGroves(layout, assets),
      createFescue(layout, assets),
      flags.group,
    );
    const looks = layout.plans.map((plan, i) => {
      const [x, z] = chartStopMask[i] ? plan.chartLook ?? [0, 1] : plan.panel.look;
      return new THREE.Vector3(x, 0, z).normalize();
    });
    course = { ocean, sky, flags, sun, bounce, looks };
    lastTick = 0;

    const stops: WorldStop[] = [];
    for (let i = 0; i < stopCount; i++) {
      const { panel, chartLook = [0, 1] } = layout.plans[i]!;
      const group = new THREE.Group();
      group.position.set(layout.stopX(i), 0, 0);
      // The panel camera sits on the group's +z side, so +z points away from the view.
      const facing = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        Math.atan2(-panel.look[0], -panel.look[1]),
      );
      group.quaternion.copy(facing);
      const { panelMount, chartMount } = attachStopMounts(group, facing, 0.48, { skipPanelBackdrop: true });
      const chartTurn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(chartLook[0], chartLook[1]));
      chartMount.position.set(0, 0.13, 0.52).applyQuaternion(facing.clone().invert());
      chartMount.quaternion.multiply(chartTurn);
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

  /**
   * Low pass along the bluff. The view turns from the old heading toward the direction of travel and
   * on to the new heading, so the coast or the holes slide by and it never swings through the chart.
   */
  buildSegmentFlight(from, to, fromStop, toStop) {
    const a = fromStop.focus;
    const b = toStop.focus;
    const travel = b.x - a.x;
    const reach = Math.abs(travel);
    const cruise = 6.2 + Math.min(reach * 0.03, 5);
    const headingOf = (pose: typeof from) => Math.atan2(pose.target.x - pose.position.x, pose.target.z - pose.position.z);
    const start = headingOf(from);
    const end = headingOf(to);
    const along = ((Math.sign(travel) || 1) * Math.PI) / 2;
    const cruiseHeading = along + 0.15 * (turnBetween(along, start) + turnBetween(along, end));
    const at = (t: number, y: number, z: number) => new THREE.Vector3(a.x + travel * t, y, z);
    const ahead = (p: THREE.Vector3, heading: number, distance: number, y: number) =>
      new THREE.Vector3(p.x + Math.sin(heading) * distance, y, p.z + Math.cos(heading) * distance);
    const leave = at(0.24, Math.max(cruise, from.position.y * 0.9), -1 - 6 * Math.cos(start));
    const middle = at(0.55, cruise, 0);
    const arrive = at(0.82, Math.max(cruise * 0.9, to.position.y * 0.85), -1 - 5 * Math.cos(end));
    const positions = [from.position.clone(), leave, middle, arrive, to.position.clone()];
    const targets = [
      from.target.clone(),
      ahead(leave, start + turnBetween(start, cruiseHeading) * 0.7, 22, 1.5),
      ahead(middle, cruiseHeading, 22, -0.5),
      ahead(arrive, end + turnBetween(end, cruiseHeading) * 0.5, 15, 1),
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
    const look = course.looks[ctx.activeIndex];
    if (stop && look) {
      const { sun, bounce } = course;
      const ease = lastTick === 0 ? 1 : 1 - Math.exp(-Math.max(0, t - lastTick) * 2.5);
      lastTick = t;
      const aim = bounceFor(look);
      bounce.position.lerp(aim.position, ease);
      bounce.intensity += (aim.intensity - bounce.intensity) * ease;
      // Shadows cover the chart and the ground in front of the camera; the sea needs none.
      const inland = Math.max(0, -look.z) * 11;
      sun.target.position.set(stop.focus.x + look.x * inland, 0, 1 + look.z * inland);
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
