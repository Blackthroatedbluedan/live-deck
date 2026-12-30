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
  private worldScale = 0.0042;

  constructor() {
    this.element = document.createElement("div");
    this.element.className = "holo-panel-outer";
    this.inner = document.createElement("div");
    this.inner.className = "holo-panel-inner";
    this.element.appendChild(this.inner);
    this.object = new CSS3DObject(this.element);
    this.object.rotation.order = "YXZ";
  }

  setPixelSize(width: number, height: number, viewportWidth: number) {
    this.element.style.width = `${width}px`;
    this.element.style.height = `${height}px`;
    this.inner.style.width = "100%";
    this.inner.style.height = "100%";
    const scaleBoost = viewportWidth < 420 ? 0.0036 : viewportWidth < 900 ? 0.0039 : 0.0042;
    this.worldScale = scaleBoost;
    this.applyScale();
  }

  private applyScale() {
    const s = this.worldScale;
    this.object.scale.set(s, s, s);
  }

  setHtml(html: string) {
    this.inner.innerHTML = html;
  }

  /** Keep in CSS3D scene; follow mount world transform + billboard toward camera. */
  updateOrientation(
    camera: THREE.PerspectiveCamera,
    mount: THREE.Object3D,
    flightProgress: number,
    flying: boolean,
  ) {
    mount.updateWorldMatrix(true, false);
    mount.matrixWorld.decompose(_pos, _quat, _scale);
    this.object.position.copy(_pos);

    const settle = flying ? Math.max(0, 1 - flightProgress * 1.2) : 0;

    const look = new THREE.Matrix4().lookAt(_pos, camera.position, new THREE.Vector3(0, 1, 0));
    const faceCam = new THREE.Quaternion().setFromRotationMatrix(look);
    faceCam.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI, 0)));

    const cruise = _quat.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.28, 0.18, 0.06)));
    this.object.quaternion.copy(cruise.clone().slerp(faceCam, 1 - settle));
  }

  setReveal(flightProgress: number, flying: boolean, reducedMotion: boolean) {
    if (reducedMotion) {
      this.element.style.opacity = "1";
      this.element.style.transform = "none";
      return;
    }
    if (flying && flightProgress < 0.72) {
      const p = Math.max(0, (flightProgress - 0.2) / 0.5);
      this.element.style.opacity = String(0.05 + p * 0.3);
      this.element.style.transform = `scale(${0.9 + p * 0.05})`;
      return;
    }
    if (flying && flightProgress < 0.88) {
      this.element.style.opacity = "0.25";
      return;
    }
    const arrive = flying ? (flightProgress - 0.88) / 0.12 : 1;
    const e = easeOutQuart(Math.min(1, Math.max(0, arrive)));
    this.element.style.opacity = String(0.5 + e * 0.5);
    this.element.style.transform = `scale(${0.96 + e * 0.04})`;
  }
}