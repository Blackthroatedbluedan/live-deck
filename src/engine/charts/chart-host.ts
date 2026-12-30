import type * as THREE from "three";
import type { Slide } from "../../schema/deck.js";
import { isChartSlide } from "../../schema/chart-slides.js";
import { buildChart3D } from "./build-chart.js";
import type { LabelPlacement } from "./types.js";

export class ChartHost {
  private mount: THREE.Group | null = null;
  private built: ReturnType<typeof buildChart3D> | null = null;
  private labels: LabelPlacement[] = [];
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
      this.labels = [];
      this.visible = false;
      return;
    }
    this.built = buildChart3D(slide, accent, testMode);
    if (this.built) {
      this.mount.add(this.built.root);
      this.labels = this.built.labels;
      this.visible = true;
    } else {
      this.labels = [];
      this.visible = false;
    }
  }

  getLabels(): LabelPlacement[] {
    return this.labels;
  }

  isChartVisible(): boolean {
    return this.visible;
  }

  tick(elapsedMs: number, arrival: number, flightProgress: number) {
    if (!this.built?.tick || !this.visible) return;
    const arrive = flightProgress >= 1 ? 1 : Math.max(0, flightProgress - 0.35) / 0.65;
    this.built.tick(elapsedMs, arrive * arrival);
  }

  hide() {
    if (this.mount) this.mount.visible = false;
  }

  show() {
    if (this.mount) this.mount.visible = true;
  }

  private clear() {
    if (this.built) {
      this.built.dispose();
      this.built.root.removeFromParent();
      this.built = null;
    }
    this.labels = [];
    this.visible = false;
  }

  dispose() {
    this.clear();
    this.mount = null;
  }
}