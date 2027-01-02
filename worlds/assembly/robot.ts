import * as THREE from "three";
import { partGroup, type Model } from "./asset-store.js";

/** An articulated arm that reaches for points given in its own frame. */
export class Robot {
  readonly group = new THREE.Group();
  readonly tip = new THREE.Object3D();
  private readonly j: THREE.Group[];
  private readonly shoulder: THREE.Vector3;
  private readonly upper: number;
  private readonly fore: number;
  private readonly upper0: number;
  private readonly fore0: number;
  private readonly drop: number;

  constructor(model: Model, paint: number, scale = 1) {
    const coat = new THREE.MeshStandardMaterial({ color: paint, vertexColors: true, roughness: 0.32, metalness: 0.15 });
    const make = (k: string) => {
      const g = partGroup(model[k]!);
      for (const c of g.children as THREE.Mesh[]) if ((c.material as THREE.Material).name === "paint") c.material = coat;
      return g;
    };
    this.j = ["base", "j1", "j2", "j3", "j5", "j6"].map(make);
    this.group.add(this.j[0]!);
    for (let i = 1; i < this.j.length; i++) this.j[i - 1]!.add(this.j[i]!);
    this.group.scale.setScalar(scale);
    this.shoulder = model.j1!.at.clone().add(model.j2!.at);
    const u = model.j3!.at;
    const f = model.j5!.at;
    this.upper = Math.hypot(u.y, u.z);
    this.fore = Math.hypot(f.y, f.z);
    this.upper0 = Math.atan2(u.z, u.y);
    this.fore0 = Math.atan2(f.z, f.y);
    this.drop = -model.j6!.at.y + 0.25;
    this.tip.position.y = -0.25;
    this.j[5]!.add(this.tip);
  }

  /** Puts the gripper at a point in the robot's unscaled frame, pointing down. */
  reach(target: THREE.Vector3, spin = 0): void {
    const [, j1, j2, j3, j5, j6] = this.j as [THREE.Group, THREE.Group, THREE.Group, THREE.Group, THREE.Group, THREE.Group];
    j1.rotation.y = Math.atan2(target.x, target.z);
    const r = Math.hypot(target.x, target.z) - this.shoulder.z;
    const y = target.y + this.drop - this.shoulder.y;
    const d = THREE.MathUtils.clamp(Math.hypot(r, y), 0.5, (this.upper + this.fore) * 0.98);
    const aim = Math.atan2(r, y);
    const bend = Math.acos(THREE.MathUtils.clamp((this.upper ** 2 + d * d - this.fore ** 2) / (2 * this.upper * d), -1, 1));
    const elbow = Math.acos(THREE.MathUtils.clamp((this.upper ** 2 + this.fore ** 2 - d * d) / (2 * this.upper * this.fore), -1, 1));
    const a2 = aim - bend;
    const a3 = a2 + Math.PI - elbow;
    j2.rotation.x = a2 - this.upper0;
    j3.rotation.x = a3 - this.fore0 - j2.rotation.x;
    j5.rotation.x = -(j2.rotation.x + j3.rotation.x);
    j6.rotation.y = spin;
  }
}

export const ease = (t: number) => {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

/** Position along a loop of waypoints, easing between them. */
export function along(points: THREE.Vector3[], t: number, out: THREE.Vector3): THREE.Vector3 {
  const n = points.length;
  const f = (((t % 1) + 1) % 1) * n;
  const i = Math.floor(f);
  return out.lerpVectors(points[i]!, points[(i + 1) % n]!, ease((f - i) * 1.25));
}
