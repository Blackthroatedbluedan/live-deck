import * as THREE from "three";
import type { WorldModule, WorldStop } from "../types.js";
import { ASSEMBLY_LINE_CHART_PALETTE } from "../../src/engine/charts/chart-palette.js";
import { departingChartAlpha, incomingChartAlpha } from "../../src/engine/charts/chart-flight.js";
import { loadAssemblyAssets, type AssemblyAssets } from "./asset-store.js";
import { buildFactory, type Factory } from "./factory.js";
import { flightBetween, HALL_END, planStations, stationPose, type Station } from "./layout.js";
import { AssemblyStage } from "./stage.js";

let assets: AssemblyAssets | null = null;
let renderer: THREE.WebGLRenderer | null = null;
let factory: Factory | null = null;
let stations: Station[] = [];
let active = 0;
let departing = -1;
const stage = new AssemblyStage();
const ray = new THREE.Ray();
const hit = new THREE.Vector3();
const lens = new THREE.PerspectiveCamera(90, 1, 0.1, 200);
const frustum = new THREE.Frustum();
const clip = new THREE.Matrix4();
let shadowPending = true;
let cheap = false;
let lastFlight: THREE.Vector3[] = [];

/** Layout tests in software GL only need the geometry, so they get diffuse shading. */
function cheapen(root: THREE.Object3D) {
  const swapped = new Map<THREE.Material, THREE.Material>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshStandardMaterial)) return;
    const m = o.material;
    let to = swapped.get(m);
    if (!to) {
      to = new THREE.MeshLambertMaterial({ color: m.color, map: m.map, vertexColors: m.vertexColors, side: m.side, transparent: m.transparent, opacity: m.opacity, depthWrite: m.depthWrite, emissive: m.emissive });
      swapped.set(m, to);
    }
    o.material = to;
  });
}

export const assemblyWorld: WorldModule = {
  id: "assembly",
  displayName: "Assembly line",
  themeId: "bright-factory",
  chartPalette: ASSEMBLY_LINE_CHART_PALETTE,
  rendering: { exposure: 1, postFx: false, maxPixelRatio: 1.5, cameraFar: 200, chartStageLights: false },
  stage,

  async load(r) {
    renderer = r;
    r.toneMapping = THREE.NeutralToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.shadowMap.autoUpdate = false;
    assets = await loadAssemblyAssets(r);
    // Software rasterizers (CI, machines without a GPU) draw the hall at reduced resolution unless ?quality=high.
    const gl = r.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const gpu = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "");
    const query = new URLSearchParams(location.search);
    if (query.get("quality") !== "high" && /swiftshader|llvmpipe|software/i.test(gpu)) {
      const set = r.setPixelRatio.bind(r);
      r.setPixelRatio = () => set(Math.min(1, Math.sqrt(420000 / (window.innerWidth * window.innerHeight))));
      cheap = query.get("test") === "1";
    }
  },

  build(scene, stopCount, options) {
    if (!assets) throw new Error("Assembly world used before load()");
    scene.environment = assets.environment;
    scene.environmentIntensity = 0.9;
    scene.background = new THREE.Color(0xd9d7d2);
    scene.fog = new THREE.Fog(0xe4e0d8, 40, 160);
    factory = buildFactory(assets, options?.seed ?? 1);
    if (cheap) cheapen(factory.root);
    scene.add(factory.root);
    shadowPending = true;

    const slides = window.__LIVE_DECK_DATA__?.slides ?? [];
    stations = planStations(stopCount, Array.from({ length: stopCount }, (_, i) => slides[i]?.type ?? (options?.chartStopMask?.[i] ? "bar" : "title")));
    stage.reset();
    const solids = factory.solids;
    stage.host = {
      scene,
      blocked(from, to) {
        const d = from.distanceTo(to);
        ray.set(from, to.clone().sub(from).normalize());
        return solids.some((b) => ray.intersectBox(b, hit) !== null && hit.distanceTo(from) < d - 0.05);
      },
      occupied: (box) => solids.some((b) => b.intersectsBox(box)),
      sceneryIssues(camera) {
        const out: string[] = [];
        if (solids.some((b) => b.min.y < -0.02)) out.push("scenery is below the floor");
        const inside = (p: THREE.Vector3) => p.y < 0.5 || p.y > 10 || Math.abs(p.x) > 11 || Math.abs(p.z) > HALL_END - 0.5 || solids.some((b) => b.distanceToPoint(p) < 0.3);
        if (inside(camera.position)) out.push("camera is inside scenery");
        if (lastFlight.some(inside)) out.push("the flight here passed through scenery");
        return out;
      },
    };
    active = 0;
    lastFlight = [];
    departing = -1;

    return stations.map((s): WorldStop => {
      const group = new THREE.Group();
      const panelMount = new THREE.Group();
      const chartMount = new THREE.Group();
      group.add(panelMount, chartMount);
      scene.add(group);
      const focus = new THREE.Vector3(0, 1, s.z);
      return {
        index: s.index,
        id: `station-${s.index + 1}`,
        focus,
        bounds: new THREE.Box3().setFromCenterAndSize(focus, new THREE.Vector3(4, 3, 4)),
        group,
        panelMount,
        chartMount,
        accent: ASSEMBLY_LINE_CHART_PALETTE.accent,
        chartStop: options?.chartStopMask?.[s.index] ?? false,
      };
    });
  },

  tick(elapsed, _stops, ctx) {
    if (factory && renderer) {
      if (shadowPending) {
        // The one shadow pass needs every prop, in view or not.
        factory.cull(null);
        renderer.shadowMap.needsUpdate = true;
        shadowPending = false;
      } else {
        const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
        lens.aspect = aspect;
        lens.fov = (aspect < 0.85 ? 70 : 54) + 8;
        lens.updateProjectionMatrix();
        lens.position.copy(ctx.cameraPosition);
        lens.lookAt(hit.copy(ctx.cameraPosition).add(ctx.cameraForward));
        lens.updateMatrixWorld();
        factory.cull(frustum.setFromProjectionMatrix(clip.multiplyMatrices(lens.projectionMatrix, lens.matrixWorldInverse)));
      }
      factory.update(elapsed / 1000 + 2.6, ctx.cameraPosition);
    }
    if (ctx.activeIndex !== active) {
      departing = active;
      active = ctx.activeIndex;
    }
    if (!ctx.flying) departing = -1;
    for (const [i, c] of stage.carriers) {
      const a = i === active ? (ctx.flying ? incomingChartAlpha(ctx.flightProgress) : 1) : i === departing ? departingChartAlpha(ctx.flightProgress) : 0;
      c.display?.show(a);
      c.table?.show(a);
    }
  },

  getCameraPose(stop, viewport) {
    return stationPose(stations[stop.index]!, viewport.width, viewport.height);
  },

  buildSegmentFlight(from, to) {
    const path = flightBetween(from, to);
    lastFlight = path.segment.getPoints(60);
    return path;
  },

  dispose() {
    stage.reset();
    factory?.root.removeFromParent();
    factory = null;
  },
};
