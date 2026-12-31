import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { createCardBoundsMesh } from "./chart-card-camera.js";
import {
  CARD_TILT_DEG,
  cardPlotRect,
  cardWorldSize,
  FONT_U,
  labelFontPx,
  plotSizeU,
  type CardSpec,
} from "./chart-card-space.js";
import {
  MIN_CHART_LABEL_PX_LAPTOP,
  MIN_CHART_LABEL_PX_PHONE,
} from "./chart-3d-label-layout.js";
import { CHART_FLOOR_Y, CHART_PLOT_H, CHART_W } from "./chart-scene.js";

export function createChartCardRoot(spec: CardSpec, accent: number): THREE.Group {
  const root = new THREE.Group();
  root.name = "chart-card-root";
  root.rotation.x = (-CARD_TILT_DEG * Math.PI) / 180;
  root.userData.cardSpec = spec;

  const { w, h } = cardWorldSize(spec);
  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({
      color: 0x0a1424,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
    }),
  );
  backdrop.position.set(0, h / 2, -0.08);
  backdrop.userData.excludeBounds = true;
  root.add(backdrop);

  void accent;

  root.add(createCardBoundsMesh(spec));

  const content = new THREE.Group();
  content.name = "chart-card-content";
  const plot = cardPlotRect(spec);
  const u2w = w / spec.w;
  content.scale.setScalar(u2w);
  content.position.set((plot.left - spec.w / 2) * u2w, (spec.h - plot.bottom) * u2w, 0);
  root.add(content);

  return root;
}

export function chartCardContentRoot(cardRoot: THREE.Group): THREE.Group {
  return cardRoot.getObjectByName("chart-card-content") as THREE.Group;
}

export function addCardLights(cardRoot: THREE.Group): void {
  const hemi = new THREE.HemisphereLight(0xb8dcff, 0x0a0618, 1.15);
  hemi.position.set(0, 8, 4);
  hemi.userData.excludeBounds = true;
  cardRoot.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 0.85);
  key.position.set(5, 14, 8);
  key.userData.excludeBounds = true;
  cardRoot.add(key);
  const fill = new THREE.DirectionalLight(0x88aaff, 0.35);
  fill.position.set(-6, 4, 10);
  fill.userData.excludeBounds = true;
  cardRoot.add(fill);
}

/** Mount legacy (CHART_W) geometry into the card plot (design units, +y = up). */
const _localBox = new THREE.Box3();

const _clampM = new THREE.Matrix4();
const _clampBox = new THREE.Box3();

/** Portrait: keep legacy plot geometry + 3D labels inside the card plot band (design units in content). */
export function clampLegacyPlotToPlotBand(
  content: THREE.Group,
  legacyPlot: THREE.Group,
  spec: CardSpec,
): void {
  if (!spec.portrait) return;
  const plotH = plotSizeU(spec).h;
  const padTop = plotH * 0.14;
  const padBot = plotH * 0.07;

  const measure = (): THREE.Box3 => {
    const box = new THREE.Box3();
    content.updateWorldMatrix(true, true);
    legacyPlot.updateWorldMatrix(true, true);
    _clampM.copy(content.matrixWorld).invert();
    legacyPlot.traverse((o) => {
      if (o instanceof THREE.Mesh && o.userData.chartBar) {
        _clampBox.setFromObject(o);
        _clampBox.applyMatrix4(_clampM);
        box.union(_clampBox);
      }
      if (o instanceof CSS2DObject) {
        const p = o.getWorldPosition(new THREE.Vector3()).applyMatrix4(_clampM);
        box.expandByPoint(p);
        box.expandByPoint(p.clone().add(new THREE.Vector3(0, 0.85, 0)));
        box.expandByPoint(p.clone().add(new THREE.Vector3(1.6, 0, 0)));
      }
    });
    return box;
  };

  let localBox = measure();
  if (localBox.isEmpty()) return;

  const shiftY = (dy: number) => {
    if (dy === 0) return;
    if (legacyPlot === content) {
      for (const ch of legacyPlot.children) ch.position.y += dy;
    } else {
      legacyPlot.position.y += dy;
    }
  };

  const targetMid = plotH * 0.5;
  const mid = (localBox.min.y + localBox.max.y) / 2;
  shiftY(targetMid - mid);
  localBox = measure();

  if (localBox.max.y > plotH - padTop) {
    shiftY(-(localBox.max.y - (plotH - padTop)));
  }
  localBox = measure();
  if (localBox.min.y < padBot) {
    shiftY(padBot - localBox.min.y);
  }
}

/** Portrait-only: lift plot content slightly within the plot band (keeps geometry inside card tests). */
export function centerPlotContentVertically(content: THREE.Group, spec: CardSpec): void {
  if (!spec.portrait) return;
  const plot = cardPlotRect(spec);
  const plotH = plot.bottom - plot.top;
  _localBox.makeEmpty();
  content.traverse((o) => {
    if (o instanceof THREE.Mesh && o.userData.chartBar) {
      _localBox.expandByObject(o);
    }
  });
  if (_localBox.isEmpty()) return;
  const c = _localBox.getCenter(new THREE.Vector3());
  const targetY = plotH * 0.5;
  let dy = targetY - c.y;
  const pad = plotH * 0.06;
  dy = Math.max(dy, pad - _localBox.min.y);
  dy = Math.min(dy, plotH - pad - _localBox.max.y);
  const u2w = content.scale.y || 1;
  if (dy > plotH * 0.015) {
    content.position.y += dy * u2w;
  }
}

export function fitLegacyPlotIntoCard(
  content: THREE.Group,
  legacyPlot: THREE.Group,
  spec: CardSpec,
  slideType?: string,
): void {
  const plot = cardPlotRect(spec);
  const plotW = plot.right - plot.left;
  const plotH = plot.bottom - plot.top;
  if (spec.portrait) {
    if (slideType === "timeline") {
      const sX = (plotW / CHART_W) * 0.9;
      const sY = (plotH / CHART_PLOT_H) * 0.94;
      legacyPlot.scale.set(sX, sY, (sX + sY) / 2);
      legacyPlot.position.set(plotW / 2, -CHART_FLOOR_Y * sY, 0);
    } else {
      const s = Math.min((plotW / CHART_W) * 0.905, (plotH / CHART_PLOT_H) * 0.905);
      legacyPlot.scale.setScalar(s);
      const floorY = plotH * 0.04;
      legacyPlot.position.set(plotW / 2, floorY - CHART_FLOOR_Y * s, 0);
    }
  } else {
    const scaleX = plotW / CHART_W;
    const scaleY = (plotH * 0.96) / CHART_PLOT_H;
    const s = Math.min(scaleX, scaleY);
    legacyPlot.scale.setScalar(s);
    const floorY = plotH * 0.035;
    legacyPlot.position.set(plotW / 2, floorY - CHART_FLOOR_Y * s, 0);
  }
  content.add(legacyPlot);
}

export function cardBoundsBox(cardRoot: THREE.Object3D): THREE.Box3 {
  const bounds = cardRoot.getObjectByName("chart-card-bounds");
  const box = new THREE.Box3();
  if (bounds) {
    box.setFromObject(bounds);
    return box;
  }
  return box.setFromObject(cardRoot);
}

export function countCardDataLabels(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => {
    if (o instanceof CSS2DObject && o.element.dataset.chartDataLabel === "1") n++;
  });
  return n;
}

export function stampCardLabelFonts(
  root: THREE.Object3D,
  spec: CardSpec,
  viewport: { width: number; height: number },
): void {
  const floorPx = viewport.width < 480 ? MIN_CHART_LABEL_PX_PHONE : MIN_CHART_LABEL_PX_LAPTOP;
  const pxValue = Math.max(labelFontPx("value", spec, viewport), floorPx);
  const pxCat = Math.max(labelFontPx("category", spec, viewport), floorPx);
  const pxAxis = Math.max(labelFontPx("axis", spec, viewport), floorPx * 0.88);
  root.traverse((o) => {
    if (!(o instanceof CSS2DObject)) return;
    const el = o.element;
    el.classList.add("chart-card-label");
    if (el.dataset.chartDataLabel !== "1" && (el.classList.contains("chart-3d-label-value") || el.classList.contains("chart-3d-label-category"))) {
      el.dataset.chartDataLabel = "1";
    }
    if (el.classList.contains("chart-3d-label-value")) {
      el.style.fontSize = `${pxValue}px`;
      el.style.lineHeight = "1.15";
    } else if (el.classList.contains("chart-3d-label-category")) {
      el.style.fontSize = `${pxCat}px`;
      el.style.lineHeight = "1.2";
      const plot = cardPlotRect(spec);
      const plotW = plot.right - plot.left;
      if (el.classList.contains("chart-portrait-category")) {
        el.style.maxWidth = `${Math.min(plotW * 0.24, FONT_U.category * 3.4)}px`;
        el.style.whiteSpace = "normal";
        el.style.overflowWrap = "break-word";
        el.style.wordBreak = "normal";
        el.style.hyphens = "manual";
        el.style.textAlign = "center";
      } else {
        el.style.maxWidth = `${FONT_U.category * 3.2}px`;
      }
    } else if (el.classList.contains("chart-3d-label-axis")) {
      el.style.fontSize = `${pxAxis}px`;
    }
    el.style.visibility = "";
    el.style.opacity = "";
  });
}