import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { canvasTexture } from "./effects.js";

let glassMap: THREE.Texture | undefined;

/** Smoked glass: densest behind the plot, lighter toward the edges so the hall shows through. */
function glass(): THREE.Texture {
  glassMap ??= canvasTexture(1024, 640, (g) => {
    const fill = g.createRadialGradient(512, 320, 80, 512, 320, 640);
    fill.addColorStop(0, "rgba(22,26,33,0.66)");
    fill.addColorStop(0.6, "rgba(22,26,33,0.6)");
    fill.addColorStop(1, "rgba(26,30,38,0.5)");
    g.fillStyle = fill;
    g.fillRect(0, 0, 1024, 640);
    g.fillStyle = "rgba(255,255,255,0.1)";
    for (let y = 80; y < 640; y += 80) g.fillRect(0, y, 1024, 1.5);
    const sheen = g.createLinearGradient(100, 0, 620, 640);
    sheen.addColorStop(0.3, "rgba(255,255,255,0)");
    sheen.addColorStop(0.4, "rgba(255,255,255,0.07)");
    sheen.addColorStop(0.46, "rgba(255,255,255,0.02)");
    sheen.addColorStop(0.5, "rgba(255,255,255,0.06)");
    sheen.addColorStop(0.62, "rgba(255,255,255,0)");
    g.fillStyle = sheen;
    g.fillRect(0, 0, 1024, 640);
  });
  glassMap.anisotropy = 4;
  return glassMap;
}

abstract class Carrier {
  readonly group = new THREE.Group();
  private fades: THREE.Material[] = [];
  protected own() {
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const m = (o.material as THREE.Material).clone();
      m.userData.glass = m.transparent;
      o.material = m;
      this.fades.push(m);
    });
    this.group.visible = false;
  }
  show(alpha: number): void {
    this.group.visible = alpha > 0.02;
    for (const m of this.fades) {
      const clear = alpha < 0.99 || m.userData.glass === true;
      if (m.transparent !== clear) {
        m.transparent = clear;
        m.needsUpdate = true;
      }
      m.opacity = alpha;
    }
  }
}

const mat = (color: number, metalness = 0.3, roughness = 0.45) => new THREE.MeshStandardMaterial({ color, metalness, roughness });

/** A station andon board: smoked glass in an aluminium frame on a wheeled stand. Faces +z. */
export class StationDisplay extends Carrier {
  private readonly face: THREE.Mesh;
  private readonly frame: THREE.Mesh;
  private readonly trim: THREE.Mesh;
  private readonly lamps: THREE.Mesh;

  constructor() {
    super();
    this.face = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glass(), transparent: true, toneMapped: false, depthWrite: false }));
    this.face.renderOrder = 6;
    this.frame = new THREE.Mesh(new THREE.BufferGeometry(), mat(0xb9bcc0, 0.55, 0.35));
    this.trim = new THREE.Mesh(new THREE.BufferGeometry(), mat(0x2a2e35, 0.3, 0.5));
    this.lamps = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xffc20e, toneMapped: false }));
    this.group.add(this.face, this.frame, this.trim, this.lamps);
    this.own();
  }

  fit(center: THREE.Vector3, turn: THREE.Quaternion, w: number, h: number): void {
    this.group.position.copy(center);
    this.group.quaternion.copy(turn);
    this.face.scale.set(w, h, 1);
    const u = Math.min(w, h) / 40;
    // On a tilted board the legs stay plumb, so they are built in an upright frame.
    const down = new THREE.Vector3(0, -1, 0).applyQuaternion(turn.clone().invert());
    const plumb = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), down));
    const box = (bw: number, bh: number, bd: number, x: number, y: number, z = 0) =>
      new RoundedBoxGeometry(bw, bh, bd, 2, Math.min(bw, bh, bd) * 0.3).translate(x, y, z);
    const set = (mesh: THREE.Mesh, parts: THREE.BufferGeometry[]) => {
      mesh.geometry.dispose();
      mesh.geometry = mergeGeometries(parts);
    };
    const t = u * 0.55;
    const frame: THREE.BufferGeometry[] = [];
    const trim: THREE.BufferGeometry[] = [];
    const foot = new THREE.Vector3(0, -h / 2, 0);
    const drop = Math.max(foot.clone().applyQuaternion(turn).y + center.y, u * 3);
    const leg = (g: THREE.BufferGeometry) => g.applyMatrix4(plumb).translate(foot.x, foot.y, foot.z);
    for (const s of [-1, 1]) {
      const x = s * (w / 2 + t / 2);
      frame.push(box(t, h + t, t * 1.3, x, 0));
      frame.push(leg(box(t * 0.95, drop, t * 1.25, x, -drop / 2)));
      trim.push(leg(box(t * 2, u * 0.9, u * 6, x, -drop + u * 1.1)));
      for (const e of [-1, 1]) trim.push(leg(new THREE.CylinderGeometry(u * 0.6, u * 0.6, u * 0.7, 14).rotateZ(Math.PI / 2).toNonIndexed().translate(x, -drop + u * 0.6, e * u * 2.3)));
      frame.push(box(w + t, t, t * 1.1, 0, s * (h / 2 + t / 2)));
    }
    // Header housing with a signal lamp, and a shelf under the glass.
    trim.push(box(w + t * 2.4, u * 1.4, u * 1.3, 0, h / 2 + u * 1.2));
    trim.push(box(w + t * 2, u * 0.8, u * 2.4, 0, -h / 2 - u * 0.8, u * 0.7));
    const lampX = w / 2 + t / 2;
    trim.push(box(u * 0.5, u * 1.6, u * 0.5, lampX, h / 2 + u * 3));
    set(this.frame, frame);
    set(this.trim, trim);
    set(this.lamps, [
      new THREE.BoxGeometry(w * 0.98, u * 0.4, u * 0.2).translate(0, h / 2 + u * 1.2, u * 0.66),
      new THREE.CylinderGeometry(u * 0.65, u * 0.65, u * 1.8, 16).translate(lampX, h / 2 + u * 4.6, 0),
    ]);
    this.group.updateMatrixWorld(true);
  }
}

/** A round inspection table that carries a pie chart. */
export class Turntable extends Carrier {
  private readonly top: THREE.Mesh;
  private readonly rim: THREE.Mesh;
  private readonly column: THREE.Mesh;
  private readonly foot: THREE.Mesh;

  constructor() {
    super();
    this.top = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 72).translate(0, -0.5, 0), mat(0x2b3038, 0.2, 0.6));
    this.rim = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.93, 1, 72).translate(0, -0.5, 0), mat(0xf2b705, 0.2, 0.4));
    this.column = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.7, 1, 32).translate(0, 0.5, 0), mat(0x9a9fa6, 0.6, 0.35));
    this.foot = new THREE.Mesh(new RoundedBoxGeometry(1, 1, 1, 3, 0.1).translate(0, 0.5, 0), mat(0x3a3e45));
    this.group.add(this.top, this.rim, this.column, this.foot);
    this.own();
  }

  fit(center: THREE.Vector3, radius: number): void {
    this.group.position.set(center.x, 0, center.z);
    const y = center.y;
    const t = Math.min(0.25, y * 0.3);
    this.top.position.y = y;
    this.top.scale.set(radius, t * 0.4, radius);
    this.rim.position.y = y - t * 0.3;
    this.rim.scale.set(radius * 1.02, t * 0.7, radius * 1.02);
    this.column.scale.set(radius * 0.55, Math.max(y - t * 0.9, 0.02), radius * 0.55);
    this.foot.scale.set(radius * 1.1, Math.min(0.12, y * 0.2), radius * 1.1);
    this.group.updateMatrixWorld(true);
  }
}
