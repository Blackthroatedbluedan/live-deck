import * as THREE from "three";
import { CSS3DObject } from "three/addons/renderers/CSS3DRenderer.js";
import { easeOutQuart } from "./camera-fit.js";

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();

export class HoloSlidePanel {
  readonly element: HTMLDivElement;
  readonly inner: HTMLDivElement;
  readonly object: CSS3DObject;

  constructor() {
    this.element = document.createElement("div");
    this.element.className = "holo-panel-outer";
    this.inner = document.createElement("div");
    this.inner.className = "holo-panel-inner";
    this.element.appendChild(this.inner);
    this.object = new CSS3DObject(this.element);
    this.object.rotation.order = "YXZ";
  }

  private panelCss = { width: 320, height: 200 };

  getPanelCssPx() {
    return { ...this.panelCss };
  }

  /** Fit panel box to HTML content within width / height clamps. */
  fitContent(maxWidth: number, minHeight: number, maxHeight: number) {
    const compact = this.element.classList.contains("holo-compact-landscape");
    let targetW = maxWidth;
    let targetMax = maxHeight;
    for (let attempt = 0; attempt < 5; attempt++) {
      this.element.style.width = `${targetW}px`;
      this.element.style.height = "auto";
      this.inner.style.width = "100%";
      this.inner.style.height = "auto";
      const innerH = this.inner.scrollHeight;
      const borderPad = compact ? 4 : 6;
      const height = Math.min(targetMax, Math.max(minHeight, innerH + borderPad));
      if (!compact || innerH + borderPad <= targetMax + 1 || attempt === 4) {
        this.element.style.height = `${height}px`;
        this.panelCss = { width: targetW, height };
        return this.panelCss;
      }
      targetW = Math.round(targetW * 0.94);
      targetMax = Math.round(targetMax * 0.97);
    }
    this.panelCss = { width: maxWidth, height: minHeight };
    return this.panelCss;
  }

  setWorldScale(scale: number) {
    this.object.scale.set(scale, scale, scale);
  }

  setHtml(html: string) {
    this.inner.innerHTML = html;
  }

  updateOrientation(
    camera: THREE.PerspectiveCamera,
    mount: THREE.Object3D,
    flightProgress: number,
    flying: boolean,
  ) {
    mount.updateWorldMatrix(true, false);
    mount.matrixWorld.decompose(_pos, _quat, _scale);
    this.object.position.copy(_pos);
    this.object.quaternion.set(0, 0, 0, 1);
    this.object.lookAt(camera.position);

    const settle = flying ? Math.max(0, 1 - flightProgress * 1.15) : 0;
    if (settle > 0.01) {
      this.object.rotateX(-0.12 * settle);
      this.object.rotateZ(0.03 * settle);
    }
  }

  setReveal(flightProgress: number, flying: boolean, reducedMotion: boolean) {
    if (reducedMotion) {
      this.element.style.opacity = "1";
      this.element.style.transform = "none";
      return;
    }
    if (flying && flightProgress < 0.7) {
      const p = Math.max(0, (flightProgress - 0.15) / 0.45);
      this.element.style.opacity = String(0.1 + p * 0.25);
      return;
    }
    if (flying && flightProgress < 0.88) {
      this.element.style.opacity = "0.35";
      return;
    }
    const arrive = flying ? (flightProgress - 0.88) / 0.12 : 1;
    const e = easeOutQuart(Math.min(1, Math.max(0, arrive)));
    this.element.style.opacity = String(0.55 + e * 0.45);
  }
}