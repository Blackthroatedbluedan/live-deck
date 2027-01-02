import * as THREE from "three";
import { CLEAN_STUDIO_CHART_PALETTE } from "../../src/engine/charts/chart-palette.js";
import { computePanelCamera } from "../../src/engine/panel-camera.js";
import { attachStopMounts } from "../shared/stop-kit.js";
import type { WorldModule, WorldStop } from "../types.js";

const SPACING = 14;
const GRID_HALF = 48;
const ACCENT = 0x3b6fe0;

interface StudioEnv {
  grid?: THREE.Group;
}

let env: StudioEnv = {};

function createGradientSky(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(420, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {},
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec3 edge = vec3(0.055, 0.078, 0.129);
        vec3 mid = vec3(0.090, 0.122, 0.184);
        float h = clamp((vWorld.y + 30.0) / 70.0, 0.0, 1.0);
        vec3 col = mix(edge, mid, smoothstep(0.0, 1.0, h));
        float dist = length(vWorld.xz);
        float vign = 1.0 - 0.42 * smoothstep(40.0, 200.0, dist);
        col *= clamp(vign, 0.5, 1.0);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "clean-sky";
  mesh.frustumCulled = false;
  return mesh;
}

/** Perspective floor grid — thin blue-grey lines fading toward the horizon. */
function createPerspectiveGrid(): THREE.Group {
  const group = new THREE.Group();
  group.name = "clean-studio-grid";
  const lineMat = new THREE.LineBasicMaterial({
    color: 0x7a8aa8,
    transparent: true,
    opacity: 0.09,
    depthWrite: false,
  });
  const positions: number[] = [];
  const pushLine = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    positions.push(ax, ay, az, bx, by, bz);
  };

  const y = 0;
  const zStart = -GRID_HALF;
  const zEnd = GRID_HALF;
  const xSpan = GRID_HALF;
  const zLines = 22;
  const xLines = 16;
  for (let i = 0; i <= zLines; i++) {
    const t = i / zLines;
    const z = THREE.MathUtils.lerp(zStart, zEnd, t);
    const width = xSpan * (0.35 + 0.65 * t);
    pushLine(-width, y, z, width, y, z);
  }
  for (let i = -xLines; i <= xLines; i++) {
    const x = (i / xLines) * xSpan * 0.85;
    pushLine(x, y, zStart, x * 0.04, y, zEnd * 0.92);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const lines = new THREE.LineSegments(geo, lineMat);
  lines.renderOrder = -5;
  group.add(lines);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(xSpan * 2.2, GRID_HALF * 2.1),
    new THREE.MeshBasicMaterial({
      color: 0x0a0e18,
      transparent: true,
      opacity: 0.55,
      depthWrite: true,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.02;
  floor.userData.cleanStudioFloor = true;
  group.add(floor);

  return group;
}

export const cleanWorld: WorldModule = {
  id: "clean",
  displayName: "Clean studio",
  themeId: "clean-studio",
  chartPalette: CLEAN_STUDIO_CHART_PALETTE,
  flyDurationMs: 750,
  forceFlyTransitions: true,
  rendering: {
    exposure: 1.02,
    postFx: false,
    maxPixelRatio: 1.75,
    cameraFar: 800,
    chartStageLights: false,
    outlinedLabels: false,
  },

  build(scene, stopCount, options = {}) {
    const chartStopMask = options.chartStopMask ?? [];
    env = {};

    scene.background = null;
    scene.fog = new THREE.FogExp2(0x0a101c, 0.0045);

    scene.add(createGradientSky());
    const grid = createPerspectiveGrid();
    env.grid = grid;
    scene.add(grid);

    scene.add(new THREE.HemisphereLight(0xc8d4ef, 0x141a28, 0.55));
    const key = new THREE.DirectionalLight(0xf2f6ff, 0.72);
    key.position.set(6, 16, 10);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x5a6a88, 0.22);
    fill.position.set(-10, 6, -8);
    scene.add(fill);

    const stops: WorldStop[] = [];
    for (let i = 0; i < stopCount; i++) {
      const x = i * SPACING;
      const group = new THREE.Group();
      group.position.set(x, 0, 0);
      const facing = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        Math.PI,
      );
      group.quaternion.copy(facing);

      const { panelMount, chartMount } = attachStopMounts(group, facing, 0.5, {
        skipPanelBackdrop: true,
        panelBackdropOpacity: 0,
      });
      chartMount.position.set(0, 0.08, 0.55);
      panelMount.position.set(0, 1.35, 1.85);

      scene.add(group);

      const focus = new THREE.Vector3(x, 1.1, 1.2);
      stops.push({
        index: i,
        id: `studio-${i + 1}`,
        focus,
        bounds: new THREE.Box3().setFromCenterAndSize(focus, new THREE.Vector3(12, 10, 12)),
        group,
        panelMount,
        chartMount,
        panelView: { lift: 0.85, roll: 0, fill: 0.58 },
        accent: ACCENT,
        chartStop: chartStopMask[i] ?? false,
      });
    }

    grid.position.set(((stopCount - 1) * SPACING) / 2, 0, 2.5);
    return stops;
  },

  buildSegmentFlight(from, to, fromStop, toStop) {
    const dx = toStop.focus.x - fromStop.focus.x;
    const slide = (t: number, yLift: number) =>
      from.position.clone().lerp(to.position, t).add(new THREE.Vector3(dx * 0.02 * (1 - t), yLift, 0));
    const positions = [
      from.position.clone(),
      slide(0.28, 0.08),
      slide(0.72, 0.06),
      to.position.clone(),
    ];
    const targets = [
      from.target.clone(),
      from.target.clone().lerp(to.target, 0.35),
      from.target.clone().lerp(to.target, 0.72),
      to.target.clone(),
    ];
    return {
      segment: new THREE.CatmullRomCurve3(positions, false, "centripetal"),
      target: new THREE.CatmullRomCurve3(targets, false, "centripetal"),
    };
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
    env = {};
  },
};