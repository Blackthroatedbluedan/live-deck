import * as THREE from "three";
import { CLEAN_STUDIO_CHART_PALETTE } from "../../src/engine/charts/chart-palette.js";
import type { CameraPose, WorldModule, WorldStop } from "../types.js";

/** Height of the floor grid. Every chart stands on or above it. */
export const GRID_Y = 0;
export const GLIDE_MS = 760;
/** Sideways travel between two slides, as a share of the camera distance. */
const GLIDE_SHIFT = 0.16;

const gridVertex = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const gridFragment = /* glsl */ `
uniform float uCell;
uniform float uReach;
uniform vec3 uFocus;
uniform float uPixel;
varying vec3 vWorld;
void main() {
  vec2 p = vWorld.xz / uCell;
  vec2 w = fwidth(p);
  vec2 d = abs(fract(p - 0.5) - 0.5) / max(w, vec2(1e-5));
  float line = 1.0 - clamp(min(d.x, d.y) - 0.15 * uPixel, 0.0, 1.0);
  // Lines thin out where cells get too dense to draw, and fade toward the horizon.
  float dense = 1.0 - smoothstep(0.06, 0.22, max(w.x, w.y));
  float dist = length(vWorld.xz - uFocus.xz) / uReach;
  float fade = 1.0 - smoothstep(0.3, 1.5, dist);
  float a = line * dense * fade * 0.1;
  if (a < 0.002) discard;
  gl_FragColor = vec4(0.62, 0.70, 0.84, a);
}`;

let grid: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> | null = null;

/** Keeps the grid centred under the view. Cell size is fixed per deck so it never swims. */
export function aimGrid(focus: THREE.Vector3, reach: number, cell: number, pixelRatio: number) {
  if (!grid) return;
  grid.position.set(focus.x, GRID_Y, focus.z);
  grid.scale.setScalar(reach * 4);
  const u = grid.material.uniforms;
  u.uFocus!.value.copy(focus);
  u.uReach!.value = reach;
  u.uCell!.value = cell;
  u.uPixel!.value = pixelRatio;
}

/** Where the next slide stands: a short step along the grid from the current one. */
export function nextStopX(fromX: number, direction: number, cameraDistance: number): number {
  return fromX + Math.sign(direction) * cameraDistance * GLIDE_SHIFT;
}

export const cleanWorld: WorldModule = {
  id: "clean",
  displayName: "Clean studio",
  themeId: "clean-studio",
  chartPalette: CLEAN_STUDIO_CHART_PALETTE,
  rendering: { postFx: false, maxPixelRatio: 2, chartStageLights: false },

  async load(renderer) {
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x000000, 0);
  },

  build(scene, stopCount, options = {}) {
    // The navy gradient is CSS behind a transparent canvas, so it costs the GPU nothing.
    scene.background = null;
    scene.fog = null;
    grid = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        vertexShader: gridVertex,
        fragmentShader: gridFragment,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uCell: { value: 1 },
          uReach: { value: 20 },
          uFocus: { value: new THREE.Vector3() },
          uPixel: { value: 1 },
        },
      }),
    );
    grid.name = "clean-grid";
    grid.renderOrder = -10;
    grid.frustumCulled = false;
    scene.add(grid);

    const stops: WorldStop[] = [];
    for (let i = 0; i < stopCount; i++) {
      const group = new THREE.Group();
      const chartMount = new THREE.Group();
      chartMount.name = "chart-mount";
      group.add(chartMount);
      scene.add(group);
      stops.push({
        index: i,
        id: `studio-${i + 1}`,
        focus: new THREE.Vector3(),
        bounds: new THREE.Box3(),
        group,
        chartMount,
        accent: CLEAN_STUDIO_CHART_PALETTE.accent,
        chartStop: options.chartStopMask?.[i] ?? false,
      });
    }
    return stops;
  },

  /** Resting view for slides without a chart: low over the grid, horizon near mid-screen. */
  getCameraPose(stop, viewport): CameraPose {
    const target = stop.focus.clone();
    const portrait = viewport.height > viewport.width;
    const dist = 30;
    const elev = THREE.MathUtils.degToRad(portrait ? 6 : 5);
    target.y = portrait ? 6 : 4;
    const position = target.clone().add(new THREE.Vector3(0, Math.sin(elev) * dist, Math.cos(elev) * dist));
    return { position, target, fov: 32 };
  },

  buildSegmentFlight(from, to) {
    const mid = from.position.clone().lerp(to.position, 0.5);
    const back = from.position.clone().sub(from.target);
    // A slight pull-back mid-way gives the glide depth without a swoop.
    mid.addScaledVector(back, 0.03);
    return {
      segment: new THREE.CatmullRomCurve3([from.position.clone(), mid, to.position.clone()], false, "centripetal"),
      target: new THREE.CatmullRomCurve3(
        [from.target.clone(), from.target.clone().lerp(to.target, 0.5), to.target.clone()],
        false,
        "centripetal",
      ),
    };
  },

  dispose() {
    grid?.geometry.dispose();
    grid?.material.dispose();
    grid = null;
  },
};
