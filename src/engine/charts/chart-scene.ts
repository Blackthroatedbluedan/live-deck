import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";

export const CHART_W = 5.2;
export const CHART_H = 2.85;
export const CHART_FLOOR_Y = -CHART_H / 2;

export function createChartStage(accent: number): THREE.Group {
  const stage = new THREE.Group();
  stage.name = "chart-stage";

  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(CHART_W + 3, CHART_H + 2.5),
    new THREE.MeshBasicMaterial({
      color: 0x04060f,
      transparent: true,
      opacity: 0.92,
    }),
  );
  backdrop.position.set(0, 0.15, -1.4);
  backdrop.userData.excludeBounds = true;
  stage.add(backdrop);

  const grad = new THREE.Mesh(
    new THREE.PlaneGeometry(CHART_W + 2, CHART_H * 0.5),
    new THREE.MeshBasicMaterial({ color: 0x0a1428, transparent: true, opacity: 0.65 }),
  );
  grad.position.set(0, CHART_FLOOR_Y - 0.02, -0.35);
  grad.rotation.x = -Math.PI / 2;
  grad.userData.excludeBounds = true;
  stage.add(grad);

  const grid = new THREE.GridHelper(CHART_W + 0.6, 14, 0x3d5a80, 0x1a2840);
  grid.position.set(0, CHART_FLOOR_Y + 0.005, 0);
  grid.userData.excludeBounds = true;
  stage.add(grid);

  const rim = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.PlaneGeometry(CHART_W, CHART_H * 0.02)),
    new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: 0.35 }),
  );
  rim.position.set(0, CHART_FLOOR_Y, 0);
  rim.rotation.x = -Math.PI / 2;
  stage.add(rim);

  return stage;
}

export function barMaterials(baseColor: number): THREE.Material[] {
  const side = new THREE.Color(baseColor);
  const top = side.clone().multiplyScalar(1.28);
  const edge = side.clone().multiplyScalar(0.82);
  const mSide = new THREE.MeshLambertMaterial({ color: side });
  const mTop = new THREE.MeshLambertMaterial({ color: top });
  const mEdge = new THREE.MeshLambertMaterial({ color: edge });
  return [mEdge, mEdge, mTop, mSide, mSide, mSide];
}

export function makeBarMesh(w: number, h: number, d: number, color: number): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geo, barMaterials(color));
  mesh.position.y = CHART_FLOOR_Y + h / 2;
  mesh.userData.barHeight = h;
  return mesh;
}

export function make3dLabel(
  text: string,
  kind: "value" | "category" | "axis",
  priority: number,
): CSS2DObject {
  const el = document.createElement("div");
  el.className = `chart-3d-label chart-3d-label-${kind}`;
  el.textContent = text;
  el.dataset.layoutId = `3d-${kind}-${text.slice(0, 12)}`;
  el.dataset.layoutPriority = String(priority);
  const obj = new CSS2DObject(el);
  obj.center.set(0.5, kind === "value" ? 1 : 0);
  return obj;
}

function barHalfHeight(mesh: THREE.Mesh): number {
  const h = mesh.userData.barHeight;
  return typeof h === "number" ? h / 2 : 0.25;
}

export function attachValueLabel(mesh: THREE.Mesh, text: string, yPad = 0.12) {
  const lb = make3dLabel(text, "value", 9);
  lb.position.set(0, barHalfHeight(mesh) + yPad, 0);
  mesh.add(lb);
}

export function attachCategoryLabel(mesh: THREE.Mesh, text: string, d: number) {
  const lb = make3dLabel(text, "category", 8);
  lb.position.set(0, -barHalfHeight(mesh) - 0.14, d / 2 + 0.08);
  mesh.add(lb);
}