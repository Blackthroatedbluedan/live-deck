import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { Slide } from "../../schema/deck.js";
import { isChartSlide } from "../../schema/chart-slides.js";
import type { WorldChartPalette } from "./chart-palette.js";
import { buildChart3D } from "./build-chart.js";

export class ChartHost {
  private mount: THREE.Group | null = null;
  private built: ReturnType<typeof buildChart3D> | null = null;
  private visible = false;
  private lastFade = 0;
  private lastGrow = 0;

  attach(mount: THREE.Group) {
    if (this.mount === mount) return;
    this.clear();
    this.mount = mount;
  }

  setSlide(
    slide: Slide,
    accent: number,
    testMode: boolean,
    viewport?: { width: number; height: number },
    palette?: WorldChartPalette,
    compactPieLabels = false,
  ) {
    this.clear();
    if (!this.mount) return;
    if (!isChartSlide(slide)) {
      this.visible = false;
      return;
    }
    this.built = buildChart3D(slide, accent, testMode, viewport, palette, compactPieLabels);
    if (this.built) {
      this.mount.add(this.built.root);
      this.visible = true;
    } else {
      this.visible = false;
    }
  }

  getRoot(): THREE.Group | null {
    return this.built?.root ?? null;
  }

  getChartBounds(): import("three").Box3 | null {
    return this.built?.getBounds?.() ?? null;
  }

  getRaceState(): { period: string; progress: number } | undefined {
    return this.built?.getRaceState?.();
  }

  isChartVisible(): boolean {
    return this.visible;
  }

  tick(elapsedMs: number, arrival: number, flightProgress: number) {
    if (!this.built?.tick || !this.visible) return;
    const arrive =
      flightProgress >= 1 ? 1 : Math.max(0, (flightProgress - 0.45) / 0.55);
    this.lastGrow = arrive * arrival;
    this.built.tick(elapsedMs, this.lastGrow);
  }

  getLastFade(): number {
    return this.lastFade;
  }

  getLastGrow(): number {
    return this.lastGrow;
  }

  isMountShown(): boolean {
    return Boolean(this.mount?.visible && this.built);
  }

  hide(disposeWhenHidden = true) {
    if (disposeWhenHidden) this.clear();
    if (this.mount) this.mount.visible = false;
  }

  show() {
    if (this.mount) this.mount.visible = true;
  }

  setMountVisible(visible: boolean) {
    if (this.mount) this.mount.visible = visible && this.built !== null;
  }

  setFade(alpha: number, labelAlpha = alpha) {
    const a = Math.max(0, Math.min(1, alpha));
    this.lastFade = a;
    if (!this.built?.root) return;
    this.built.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (!("opacity" in m)) continue;
          m.transparent = a < 1;
          m.opacity = a;
        }
      }
      if (o instanceof CSS2DObject) {
        o.element.style.opacity = String(Math.max(0, Math.min(1, labelAlpha)));
      }
    });
  }

  release() {
    this.clear();
    if (this.mount) this.mount.visible = false;
  }

  private clear() {
    if (this.built) {
      this.built.dispose();
      this.built.root.removeFromParent();
      this.built = null;
    }
    this.visible = false;
  }

  dispose() {
    this.clear();
    this.mount = null;
  }
}