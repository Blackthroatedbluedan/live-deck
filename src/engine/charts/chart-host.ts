import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { Slide } from "../../schema/deck.js";
import { isChartSlide } from "../../schema/chart-slides.js";
import { buildChart3D } from "./build-chart.js";

export class ChartHost {
  private mount: THREE.Group | null = null;
  private built: ReturnType<typeof buildChart3D> | null = null;
  private visible = false;

  attach(mount: THREE.Group) {
    if (this.mount === mount) return;
    this.clear();
    this.mount = mount;
  }

  setSlide(slide: Slide, accent: number, testMode: boolean) {
    this.clear();
    if (!this.mount) return;
    if (!isChartSlide(slide)) {
      this.visible = false;
      return;
    }
    const vp = { width: window.innerWidth, height: window.innerHeight };
    this.built = buildChart3D(slide, accent, testMode, vp);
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

  getCardSpec() {
    return this.built?.cardSpec;
  }

  expectedDataLabelCount(): number {
    return this.built?.expectedDataLabelCount ?? 0;
  }

  isChartVisible(): boolean {
    return this.visible;
  }

  tick(elapsedMs: number, arrival: number, flightProgress: number) {
    if (!this.built?.tick || !this.visible) return;
    const arrive = flightProgress >= 1 ? 1 : Math.max(0, flightProgress - 0.35) / 0.65;
    this.built.tick(elapsedMs, arrive * arrival);
  }

  /** @param disposeWhenHidden when false, keep geometry for outgoing flight fade */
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

  setFade(alpha: number) {
    const a = Math.max(0, Math.min(1, alpha));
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
        o.element.style.opacity = String(a);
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