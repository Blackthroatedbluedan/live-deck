import * as THREE from "three";

/** sRGB components in 0..1; the studio shaders write them straight to the canvas. */
export function rgb(hex: number): THREE.Vector3 {
  return new THREE.Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
}

export function css(hex: number): string {
  return `#${hex.toString(16).padStart(6, "0")}`;
}

const solidVertex = /* glsl */ `
attribute float shade;
varying float vShade;
varying vec3 vNormal;
void main() {
  vShade = shade;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const solidFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform vec3 uKey;
uniform float uLift;
uniform float uBlock;
varying float vShade;
varying vec3 vNormal;
void main() {
  vec3 n = normalize(vNormal);
  float top = smoothstep(0.75, 0.98, n.y);
  float bevel = smoothstep(0.25, 0.6, n.y) * (1.0 - top);
  float side = dot(n, uKey);
  vec3 c = uColor * mix(0.74, 1.0, clamp(side * 0.5 + 0.62, 0.0, 1.0));
  // Columns get a clearly darker side face and a lighter top.
  c = mix(c, uColor * mix(0.6, 0.96, smoothstep(0.0, 1.0, abs(n.z))), uBlock);
  c *= mix(0.82, 1.04, vShade);
  c = mix(c, mix(uColor, vec3(1.0), mix(0.16, 0.32, uBlock) * uLift), top);
  c = mix(c, mix(uColor, vec3(1.0), mix(0.28, 0.46, uBlock) * uLift), bevel);
  gl_FragColor = vec4(c, uOpacity);
}`;

export type SolidMaterial = THREE.ShaderMaterial;

export function solidMaterial(hex: number, opacity = 1, lift = 1): SolidMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: solidVertex,
    fragmentShader: solidFragment,
    transparent: opacity < 1,
    depthWrite: opacity >= 1,
    uniforms: {
      uColor: { value: rgb(hex) },
      uOpacity: { value: opacity },
      uLift: { value: lift },
      uBlock: { value: 0 },
      uKey: { value: new THREE.Vector3(-0.35, 0, 0.94).normalize() },
    },
  });
}

/** Collects flat-shaded faces with a per-vertex gradient value. */
class Faces {
  pos: number[] = [];
  nor: number[] = [];
  shade: number[] = [];
  constructor(private shadeAt: (p: THREE.Vector3) => number) {}

  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, outward: THREE.Vector3) {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (n.lengthSq() < 1e-14) return;
    n.normalize();
    let [p, q] = [b, c];
    if (n.dot(outward) < 0) {
      [p, q] = [c, b];
      n.negate();
    }
    for (const v of [a, p, q]) {
      this.pos.push(v.x, v.y, v.z);
      this.nor.push(n.x, n.y, n.z);
      this.shade.push(this.shadeAt(v));
    }
  }

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, outward: THREE.Vector3) {
    this.tri(a, b, c, outward);
    this.tri(a, c, d, outward);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("shade", new THREE.Float32BufferAttribute(this.shade, 1));
    g.computeBoundingBox();
    return g;
  }
}

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * Column standing on y = 0, centred on x and z, with chamfered upright edges and a bevelled top.
 * `shade` maps the gradient range, so stacked segments share one gradient.
 */
export function columnGeometry(
  w: number,
  h: number,
  d: number,
  opts: { bevel?: number; flatTop?: boolean; shade?: [number, number] } = {},
): THREE.BufferGeometry {
  const b = Math.min(opts.bevel ?? Math.min(w, d) * 0.08, w * 0.2, d * 0.2, h * 0.4);
  const [s0, s1] = opts.shade ?? [0, 1];
  const f = new Faces((p) => s0 + (s1 - s0) * (p.y / Math.max(h, 1e-6)));
  const ring = (inset: number, y: number) => {
    const x = w / 2 - inset;
    const z = d / 2 - inset;
    const c = Math.max(b * 0.7 - inset * 0.3, 1e-4);
    return [
      v3(-x + c, y, z), v3(x - c, y, z), v3(x, y, z - c), v3(x, y, -z + c),
      v3(x - c, y, -z), v3(-x + c, y, -z), v3(-x, y, -z + c), v3(-x, y, z - c),
    ];
  };
  const shoulder = opts.flatTop ? h : h - b;
  const lo = ring(0, 0);
  const mid = ring(0, shoulder);
  const hi = opts.flatTop ? mid : ring(b, h);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    const out = lo[i]!.clone().add(lo[j]!).multiplyScalar(0.5).setY(0);
    f.quad(lo[i]!, lo[j]!, mid[j]!, mid[i]!, out);
    if (!opts.flatTop) f.quad(mid[i]!, mid[j]!, hi[j]!, hi[i]!, out.clone().normalize().setY(1));
  }
  const up = v3(0, 1, 0);
  const centre = v3(0, h, 0);
  for (let i = 0; i < 8; i++) f.tri(centre, hi[i]!, hi[(i + 1) % 8]!, up);
  return f.build();
}

/** Upright bar with the studio's column shading. */
export function column(w: number, h: number, d: number, hex: number, opts: { flatTop?: boolean; shade?: [number, number] } = {}): THREE.Mesh {
  const m = solid(columnGeometry(w, h, d, { ...opts, bevel: Math.min(6, Math.min(w, d) * 0.08) }), hex);
  (m.material as SolidMaterial).uniforms.uBlock!.value = 1;
  return m;
}

/** Stretches a column to a new height while keeping its top bevel crisp. */
export function stretchColumn(g: THREE.BufferGeometry, from: number, to: number) {
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  const base: Float32Array = (g.userData.base ??= Float32Array.from(pos.array as Float32Array));
  for (let i = 0; i < pos.count; i++) {
    const y = base[i * 3 + 1]!;
    pos.setY(i, y > from / 2 ? Math.max(0.5, y - from + to) : y);
  }
  pos.needsUpdate = true;
  g.computeBoundingBox();
  g.computeBoundingSphere();
}

/** Horizontal bar growing from x = 0 toward +x, centred on y and z. */
export function rowGeometry(len: number, h: number, d: number, bevel?: number): THREE.BufferGeometry {
  const g = columnGeometry(len, h, d, { bevel: bevel ?? h * 0.1 });
  g.translate(len / 2, -h / 2, 0);
  g.computeBoundingBox();
  return g;
}

/** Stretches a row bar to a new length while keeping its end bevels crisp. */
export function stretchRow(g: THREE.BufferGeometry, from: number, to: number) {
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  const base: Float32Array = (g.userData.base ??= Float32Array.from(pos.array as Float32Array));
  for (let i = 0; i < pos.count; i++) {
    const x = base[i * 3]!;
    pos.setX(i, x > from / 2 ? Math.max(from / 4, x - from + to) : x);
  }
  pos.needsUpdate = true;
  g.computeBoundingBox();
  g.computeBoundingSphere();
}

/**
 * Annular sector lying on y = 0. Angles run clockwise from the far side (-z), as seen from above.
 */
export function sectorGeometry(r0: number, r1: number, a0: number, a1: number, h: number, bevel: number): THREE.BufferGeometry {
  const f = new Faces((p) => 0.2 + 0.8 * (p.y / h));
  const steps = Math.max(2, Math.ceil(((a1 - a0) / (Math.PI * 2)) * 96));
  const at = (r: number, a: number, y: number) => v3(Math.sin(a) * r, y, -Math.cos(a) * r);
  const up = v3(0, 1, 0);
  const b = Math.min(bevel, h * 0.4, (r1 - r0) * 0.2);
  const inner = r0 > 0 ? r0 + b : 0;
  for (let i = 0; i < steps; i++) {
    const s = a0 + ((a1 - a0) * i) / steps;
    const e = a0 + ((a1 - a0) * (i + 1)) / steps;
    const out = at(1, (s + e) / 2, 0);
    f.quad(at(r1, s, 0), at(r1, e, 0), at(r1, e, h - b), at(r1, s, h - b), out);
    f.quad(at(r1, s, h - b), at(r1, e, h - b), at(r1 - b, e, h), at(r1 - b, s, h), out.clone().setY(1));
    f.quad(at(inner, s, h), at(r1 - b, s, h), at(r1 - b, e, h), at(inner, e, h), up);
    if (r0 > 0) {
      const inn = out.clone().negate();
      f.quad(at(r0, s, 0), at(r0, e, 0), at(r0, e, h - b), at(r0, s, h - b), inn);
      f.quad(at(r0, s, h - b), at(r0, e, h - b), at(inner, e, h), at(inner, s, h), inn.clone().setY(1));
    }
  }
  for (const [a, dir] of [[a0, -1], [a1, 1]] as const) {
    const out = v3(Math.cos(a) * dir, 0, Math.sin(a) * dir);
    f.quad(at(r0, a, 0), at(r1, a, 0), at(r1, a, h - b), at(r0, a, h - b), out);
    f.quad(at(r0, a, h - b), at(r1, a, h - b), at(r1 - b, a, h), at(inner, a, h), out);
  }
  return f.build();
}

/** Extruded ribbon along a polyline in the xy plane, `t` thick and `d` deep. */
export function ribbonGeometry(pts: THREE.Vector2[], t: number, d: number): THREE.BufferGeometry {
  const f = new Faces(() => 0.85);
  const offs = pts.map((_, i) => {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(pts.length - 1, i + 1)]!;
    const dir = b.clone().sub(a).normalize();
    return new THREE.Vector2(-dir.y, dir.x).multiplyScalar(t / 2);
  });
  const P = (i: number, s: number, z: number) => v3(pts[i]!.x + offs[i]!.x * s, pts[i]!.y + offs[i]!.y * s, z);
  for (let i = 0; i < pts.length - 1; i++) {
    const j = i + 1;
    const up = v3(offs[i]!.x, offs[i]!.y, 0);
    f.quad(P(i, 1, d / 2), P(j, 1, d / 2), P(j, -1, d / 2), P(i, -1, d / 2), v3(0, 0, 1));
    f.quad(P(i, 1, -d / 2), P(j, 1, -d / 2), P(j, -1, -d / 2), P(i, -1, -d / 2), v3(0, 0, -1));
    f.quad(P(i, 1, d / 2), P(j, 1, d / 2), P(j, 1, -d / 2), P(i, 1, -d / 2), up);
    f.quad(P(i, -1, d / 2), P(j, -1, d / 2), P(j, -1, -d / 2), P(i, -1, -d / 2), up.clone().negate());
  }
  return f.build();
}

/** Translucent fill under a line, fading toward the floor. */
export function areaMesh(pts: THREE.Vector2[], base: number, hex: number): THREE.Mesh {
  const top = Math.max(...pts.map((p) => p.y)) - base || 1;
  const pos: number[] = [];
  const alpha: number[] = [];
  const push = (x: number, y: number) => {
    pos.push(x, y, 0);
    alpha.push(0.04 + 0.4 * ((y - base) / top));
  };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    push(a.x, a.y); push(b.x, b.y); push(b.x, base);
    push(a.x, a.y); push(b.x, base); push(a.x, base);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("alpha", new THREE.Float32BufferAttribute(alpha, 1));
  g.computeBoundingBox();
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uColor: { value: rgb(hex) } },
      vertexShader: `attribute float alpha; varying float vA;
        void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 uColor; varying float vA;
        void main(){ gl_FragColor = vec4(uColor, vA); }`,
    }),
  );
  m.renderOrder = -1;
  return m;
}

/** Adds the gradient attribute to a stock geometry. */
export function withShade(g: THREE.BufferGeometry, value = 0.8): THREE.BufferGeometry {
  const n = g.getAttribute("position").count;
  g.setAttribute("shade", new THREE.Float32BufferAttribute(new Float32Array(n).fill(value), 1));
  g.computeBoundingBox();
  return g;
}

export function solid(g: THREE.BufferGeometry, hex: number, opacity = 1, lift = 1): THREE.Mesh {
  const m = new THREE.Mesh(g, solidMaterial(hex, opacity, lift));
  m.userData.color = hex;
  return m;
}

export function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
      o.geometry.dispose();
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
    }
  });
}
