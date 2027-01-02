import * as THREE from "three";

export function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function glowTexture(): THREE.Texture {
  return canvasTexture(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.2, "rgba(255,255,255,0.55)");
    r.addColorStop(0.5, "rgba(255,255,255,0.14)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
  });
}

export function glow(map: THREE.Texture, color: number, size: number, opacity: number): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, opacity, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false, fog: false }));
  s.scale.setScalar(size);
  s.raycast = () => {};
  return s;
}

export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Soft shafts of daylight falling from the high windows. */
export function lightShafts(windows: { from: THREE.Vector3; width: number; height: number }[], sun: THREE.Vector3): THREE.Mesh {
  const pos: number[] = [];
  const fade: number[] = [];
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, k: number) => {
    for (const [p, f] of [[a, k], [b, k], [c, 0], [a, k], [c, 0], [d, 0]] as const) {
      pos.push(p.x, p.y, p.z);
      fade.push(f);
    }
  };
  const fall = (p: THREE.Vector3) => p.clone().addScaledVector(sun, (p.y - 0.05) / -sun.y);
  for (const { from, width, height } of windows) {
    for (let i = 0; i < 5; i++) {
      const y = from.y + (height * (i + 0.5)) / 5;
      const a = new THREE.Vector3(from.x, y, from.z - width / 2);
      const b = new THREE.Vector3(from.x, y, from.z + width / 2);
      quad(a, b, fall(b), fall(a), 1);
    }
    for (let i = 0; i < 4; i++) {
      const z = from.z - width / 2 + (width * (i + 0.5)) / 4;
      const a = new THREE.Vector3(from.x, from.y, z);
      const b = new THREE.Vector3(from.x, from.y + height, z);
      quad(a, b, fall(b), fall(a), 0.7);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("fade", new THREE.Float32BufferAttribute(fade, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `attribute float fade; varying float vFade; varying vec3 vV;
      void main(){ vFade = fade; vec4 mv = modelViewMatrix * vec4(position,1.); vV = mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vFade; varying vec3 vV;
      void main(){ vec3 n = normalize(cross(dFdx(vV), dFdy(vV))); float face = abs(dot(n, normalize(vV)));
        float near = smoothstep(1.5, 6., length(vV));
        gl_FragColor = vec4(vec3(1., .9, .72) * .075 * vFade * vFade * smoothstep(.05,.6,face) * near, 1.); }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.raycast = () => {};
  mesh.renderOrder = 5;
  return mesh;
}

/** Dust drifting in the daylight. */
export function motes(count: number, box: THREE.Box3, map: THREE.Texture, rand: () => number) {
  const pos = new Float32Array(count * 3);
  const size = box.getSize(new THREE.Vector3());
  for (let i = 0; i < count; i++) pos.set([box.min.x + rand() * size.x, box.min.y + rand() * size.y, box.min.z + rand() * size.z], i * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ map, color: 0xffe9c4, size: 0.07, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
  const time = { value: 0 };
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = "uniform float uTime;\n" + s.vertexShader.replace(
      "#include <begin_vertex>",
      "vec3 transformed = position + vec3(sin(uTime*.3+position.z), sin(uTime*.21+position.x*3.)*.6, cos(uTime*.25+position.y*2.))*.5;",
    );
  };
  const points = new THREE.Points(geo, mat);
  points.raycast = () => {};
  return { points, time };
}

/** Welding arc with a shower of sparks. */
export class Welder {
  readonly group = new THREE.Group();
  private readonly core: THREE.Sprite;
  private readonly halo: THREE.Sprite;
  private readonly pool: THREE.Mesh;
  private readonly sparks: THREE.InstancedMesh;
  private readonly seeds: number[][];
  private readonly n = 110;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly size = new THREE.Vector3();
  private readonly c = new THREE.Color();

  constructor(map: THREE.Texture, rand: () => number) {
    this.core = glow(map, 0xfff4e0, 0.6, 1);
    this.halo = glow(map, 0xff7a1a, 4, 0.8);
    this.core.material.depthTest = this.halo.material.depthTest = false;
    this.core.renderOrder = this.halo.renderOrder = 4;
    this.pool = new THREE.Mesh(new THREE.PlaneGeometry(5, 5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map, color: 0xff8a2a, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.pool.raycast = () => {};
    this.pool.renderOrder = 3;
    this.sparks = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ toneMapped: false }), this.n);
    this.sparks.frustumCulled = false;
    this.sparks.raycast = () => {};
    // Most sparks fly toward the aisle, where the camera is.
    this.seeds = Array.from({ length: this.n }, () => [(rand() - 0.5) * 3.6, 0.8 + rand() * 2.0, 0.4 + rand() * 2.4, rand(), 0.45 + rand() * 0.6]);
    this.group.add(this.halo, this.core, this.pool, this.sparks);
  }

  private at(s: number[], from: THREE.Vector3, age: number, out: THREE.Vector3) {
    const [a, v, up] = s as [number, number, number];
    let y = from.y + up * age - 4.9 * age * age;
    if (y < 0.03) y = 0.03 + Math.abs(y) * 0.08;
    return out.set(from.x + Math.cos(a) * v * age, y, from.z + Math.sin(a) * v * age);
  }

  update(at: THREE.Vector3, t: number, power: number): void {
    const flick = 0.8 + 0.2 * Math.sin(t * 47) * Math.sin(t * 31.7);
    const k = power * flick;
    this.group.visible = power > 0.02;
    if (!this.group.visible) return;
    this.core.position.copy(at);
    this.halo.position.copy(at);
    this.core.scale.setScalar(0.7 + 0.8 * k);
    this.halo.material.opacity = k;
    this.pool.position.set(at.x, 0.02, at.z);
    (this.pool.material as THREE.MeshBasicMaterial).opacity = 0.6 * k;
    this.seeds.forEach((s, i) => {
      const life = s[4]!;
      const age = ((t / life + s[3]!) % 1) * life;
      this.at(s, at, age, this.a);
      this.at(s, at, Math.max(age - 0.06, 0), this.b);
      const len = this.a.distanceTo(this.b);
      this.q.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, this.b.subVectors(this.a, this.b).normalize());
      const r = 0.022 * power;
      this.m.compose(this.a, this.q, this.size.set(r, Math.max(len * 0.6, r), r));
      this.sparks.setMatrixAt(i, this.m);
      const heat = 1 - age / life;
      this.sparks.setColorAt(i, this.c.setRGB(1, 0.18 + 0.6 * heat, 0.01 + 0.3 * heat * heat));
    });
    this.sparks.instanceMatrix.needsUpdate = true;
    this.sparks.instanceColor!.needsUpdate = true;
  }
}
