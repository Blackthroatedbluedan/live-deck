import * as THREE from "three";

/** Panes as corner quads, each with its own slight tilt so reflections break up like real curtain wall. */
export class PaneBuilder {
  private position: number[] = [];
  private normal: number[] = [];
  private clarity: number[] = [];
  private index: number[] = [];

  constructor(private rng: () => number) {}

  /** `clarity` 1 is clear interior glass, 0 is coated facade glass. */
  add(corners: readonly THREE.Vector3[], clarity: number) {
    const [a, b, , d] = corners as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const normal = b.clone().sub(a).cross(d.clone().sub(a)).normalize();
    const tilt = new THREE.Vector3(this.rng() - 0.5, this.rng() - 0.5, this.rng() - 0.5).multiplyScalar(0.035);
    const base = this.position.length / 3;
    for (const corner of corners) {
      const bow = new THREE.Vector3(this.rng() - 0.5, this.rng() - 0.5, this.rng() - 0.5).multiplyScalar(0.02);
      const n = normal.clone().add(tilt).add(bow).normalize();
      this.position.push(corner.x, corner.y, corner.z);
      this.normal.push(n.x, n.y, n.z);
      this.clarity.push(clarity);
    }
    this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Splits an upright rectangle from `a` to `b` into `columns` bays with a transom at `split` of its height. */
  wall(a: THREE.Vector3, b: THREE.Vector3, height: number, columns: number, split: number) {
    for (let i = 0; i < columns; i++) {
      const left = a.clone().lerp(b, i / columns);
      const right = a.clone().lerp(b, (i + 1) / columns);
      for (const [low, high] of [[0, split], [split, 1]] as const) {
        const lift = (p: THREE.Vector3, t: number) => p.clone().setY(p.y + height * t);
        this.add([lift(left, low), lift(right, low), lift(right, high), lift(left, high)], 0);
      }
    }
  }

  build(reflection: THREE.CubeTexture): THREE.Mesh {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute("clarity", new THREE.Float32BufferAttribute(this.clarity, 1));
    geometry.setIndex(this.index);
    const material = new THREE.ShaderMaterial({
      uniforms: { uReflection: { value: reflection } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute float clarity;
        varying vec3 vNormalW;
        varying vec3 vPositionW;
        varying float vClarity;
        void main() {
          vClarity = clarity;
          vNormalW = normal;
          vec4 world = modelMatrix * vec4(position, 1.0);
          vPositionW = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform samplerCube uReflection;
        varying vec3 vNormalW;
        varying vec3 vPositionW;
        varying float vClarity;
        void main() {
          vec3 view = normalize(vPositionW - cameraPosition);
          vec3 n = normalize(vNormalW);
          if (dot(n, view) > 0.0) n = -n;
          float facing = clamp(-dot(n, view), 0.0, 1.0);
          float fresnel = 0.06 + 0.94 * pow(1.0 - facing, 4.0);
          vec3 r = reflect(view, n);
          vec3 sky = textureCube(uReflection, vec3(-r.x, r.yz)).rgb;
          float mirror = mix(clamp(fresnel * 1.15 + 0.1, 0.0, 0.92), fresnel * 0.4, vClarity);
          vec3 tint = mix(vec3(0.34, 0.5, 0.54), vec3(0.8, 0.9, 0.92), vClarity);
          float body = mix(0.14, 0.04, vClarity);
          float alpha = clamp(mirror + body, 0.0, 1.0);
          gl_FragColor = vec4((sky * mirror + tint * body) / max(alpha, 0.001), alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = "curtain-wall";
    mesh.renderOrder = 3;
    return mesh;
  }
}
