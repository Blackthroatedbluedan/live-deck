import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { partGroup, place, PropBatch, type AssemblyAssets, type ModelName, type Part } from "./asset-store.js";
import { canvasTexture, glow, glowTexture, lightShafts, motes, seeded, Welder } from "./effects.js";
import { BELT_Y, HALL_END, LINE_END, LINE_START, LINE_X, PACK_Z, WELD_Z } from "./layout.js";
import { along, ease, Robot } from "./robot.js";

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const HALF = Math.PI / 2;
/** Direction sunlight travels, in through the windows on the -x wall. */
const SUN = v(0.78, -0.58, -0.22).normalize();
const BAYS = [-16.4, -9.85, -3.3, 3.3, 9.85, 16.4];

export interface Factory {
  root: THREE.Group;
  /** Solid things the camera and sight lines must avoid. */
  solids: THREE.Box3[];
  update(t: number, camera?: THREE.Vector3): void;
  /** Limits drawing to what is in view; `null` draws everything. */
  cull(view: THREE.Frustum | null): void;
}

function std(color: number, roughness = 0.5, metalness = 0.2) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

/** Many copies of a moving model. */
class Fleet {
  readonly meshes: THREE.InstancedMesh[];
  constructor(part: Part, count: number, parent: THREE.Object3D) {
    this.meshes = part.pieces.map(({ geometry, material }) => {
      const m = new THREE.InstancedMesh(geometry, material, count);
      m.frustumCulled = false;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    });
  }
  private n = 0;
  begin() {
    this.n = 0;
  }
  add(m: THREE.Matrix4) {
    for (const mesh of this.meshes) mesh.setMatrixAt(this.n, m);
    this.n++;
  }
  end() {
    for (const mesh of this.meshes) {
      mesh.count = this.n;
      mesh.visible = this.n > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

function floorPaint(): THREE.Mesh {
  // 24 x 80 m at 24 px per metre.
  const S = 24;
  const tex = canvasTexture(24 * S, 80 * S, (g) => {
    const X = (x: number) => (x + 12) * S;
    const Z = (z: number) => (z + 40) * S;
    const rect = (x0: number, z0: number, x1: number, z1: number, c: string) => {
      g.fillStyle = c;
      g.fillRect(X(x0), Z(z0), (x1 - x0) * S, (z1 - z0) * S);
    };
    const yellow = "#e8a90c";
    // Work zone under the line.
    rect(LINE_X - 3.2, LINE_END - 1, LINE_X + 1.1, LINE_START + 1, "rgba(92,104,122,0.30)");
    rect(LINE_X - 3.3, LINE_END - 1.1, LINE_X - 3.18, LINE_START + 1.1, yellow);
    rect(LINE_X + 1.08, LINE_END - 1.1, LINE_X + 1.2, LINE_START + 1.1, yellow);
    // Walkway.
    const w0 = LINE_X + 1.7;
    const w1 = w0 + 1.6;
    rect(w0, -36, w1, 36, "rgba(70,104,160,0.42)");
    rect(w0 - 0.1, -36, w0, 36, "#f4f1ea");
    rect(w1, -36, w1 + 0.1, 36, "#f4f1ea");
    g.fillStyle = "rgba(255,255,255,0.75)";
    for (let z = -32; z < 34; z += 8) {
      const cx = X((w0 + w1) / 2);
      const cz = Z(z);
      g.beginPath();
      g.moveTo(cx, cz - 14);
      g.lineTo(cx + 10, cz);
      g.lineTo(cx + 4, cz);
      g.lineTo(cx + 4, cz + 14);
      g.lineTo(cx - 4, cz + 14);
      g.lineTo(cx - 4, cz);
      g.lineTo(cx - 10, cz);
      g.fill();
    }
    // Forklift lane.
    rect(7.6, -36, 7.72, 36, yellow);
    for (let z = -36; z < 36; z += 2) rect(4.2, z, 4.3, z + 1.1, "rgba(232,169,12,0.9)");
    // Hatched keep-clear boxes.
    const hatch = (x0: number, z0: number, x1: number, z1: number) => {
      g.save();
      g.beginPath();
      g.rect(X(x0), Z(z0), (x1 - x0) * S, (z1 - z0) * S);
      g.clip();
      g.strokeStyle = "rgba(232,169,12,0.85)";
      g.lineWidth = 5;
      for (let i = -200; i < 400; i += 16) {
        g.beginPath();
        g.moveTo(X(x0) + i, Z(z0));
        g.lineTo(X(x0) + i + 200, Z(z0) + 200);
        g.stroke();
      }
      g.restore();
    };
    hatch(LINE_X - 0.8, LINE_START + 0.2, LINE_X + 0.8, LINE_START + 1);
    hatch(LINE_X - 0.8, WELD_Z - 1.6, LINE_X - 0.55, WELD_Z + 1.6);
    hatch(LINE_X + 0.55, WELD_Z - 1.6, LINE_X + 0.8, WELD_Z + 1.6);
    hatch(LINE_X - 0.8, LINE_END - 1, LINE_X + 0.8, LINE_END - 0.2);
    // Pallet bays.
    g.strokeStyle = "#f4f1ea";
    g.lineWidth = 3;
    for (let i = 0; i < 6; i++) g.strokeRect(X(-8.6 + (i % 3) * 1.8), Z(-33 + Math.floor(i / 3) * 2), 1.6 * S, 1.8 * S);
    // Slab joints.
    g.fillStyle = "rgba(60,60,60,0.16)";
    for (let z = -36; z <= 36; z += 6) g.fillRect(0, Z(z), 24 * S, 1.5);
    for (let x = -6; x <= 6; x += 6) g.fillRect(X(x), 0, 1.5, 80 * S);
  });
  tex.anisotropy = 8;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 80).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
  mesh.position.y = 0.004;
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return mesh;
}

function signTexture(n: number, text: string): THREE.Texture {
  return canvasTexture(512, 128, (g) => {
    g.fillStyle = "#23272e";
    g.fillRect(0, 0, 512, 128);
    g.fillStyle = "#ffc20e";
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = "#1d2026";
    g.font = "800 64px sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(String(n).padStart(2, "0"), 64, 68);
    g.fillStyle = "#f3f0e8";
    g.font = "700 46px sans-serif";
    g.textAlign = "left";
    g.fillText(text, 152, 68);
  });
}

function dashTexture(rand: () => number): THREE.Texture {
  return canvasTexture(640, 384, (g) => {
    g.fillStyle = "#1f242c";
    g.fillRect(0, 0, 640, 384);
    g.fillStyle = "#ffc20e";
    g.fillRect(0, 0, 640, 56);
    g.fillStyle = "#1d2026";
    g.font = "800 30px sans-serif";
    g.fillText("LINE STATUS", 22, 39);
    const colors = ["#ffc20e", "#4a6fb0", "#ff6a1a"];
    for (let i = 0; i < 10; i++) {
      const h = 80 + rand() * 180;
      g.fillStyle = colors[i % 3]!;
      g.fillRect(30 + i * 40, 350 - h, 26, h);
    }
    g.lineWidth = 18;
    g.strokeStyle = "#3a404a";
    g.beginPath();
    g.arc(530, 170, 62, 0, 7);
    g.stroke();
    g.strokeStyle = "#ffc20e";
    g.beginPath();
    g.arc(530, 170, 62, -1.57, 3.4);
    g.stroke();
    g.fillStyle = "#f1ede3";
    for (let i = 0; i < 3; i++) g.fillRect(460, 280 + i * 26, 140 - i * 35, 12);
  });
}

export function buildFactory(assets: AssemblyAssets, seed: number): Factory {
  const rand = seeded(seed);
  const root = new THREE.Group();
  const solids: THREE.Box3[] = [];
  const M = assets.models;
  const body = (n: ModelName) => M[n].body!;
  const batch = new PropBatch();
  const glowMap = glowTexture();
  const ticks: ((t: number) => void)[] = [];
  const eye = v(0, 0, 30);
  let view: THREE.Frustum | null = null;
  const ball = new THREE.Sphere(v(0, 0, 0), 1.2);
  const inView = (x: number, y: number, z: number) => !view || view.intersectsSphere((ball.center.set(x, y, z), ball));

  const bounds = new Map<Part, THREE.Box3>();
  const boxOf = (p: Part) => {
    let b = bounds.get(p);
    if (!b) {
      b = new THREE.Box3();
      for (const { geometry } of p.pieces) b.union(geometry.boundingBox!);
      bounds.set(p, b);
    }
    return b;
  };
  const put = (n: ModelName, x: number, y: number, z: number, turn = 0, scale: number | THREE.Vector3 = 1, solid = true) => {
    const m = place(x, y, z, turn, scale);
    batch.add(body(n), m);
    if (solid) solids.push(boxOf(body(n)).clone().applyMatrix4(m));
  };

  // ---- hall
  const lit = (color: number) => new THREE.MeshBasicMaterial({ color, toneMapped: false, side: THREE.DoubleSide });
  const skyGlass = new THREE.MeshBasicMaterial({ map: assets.sky, color: 0xffffff, toneMapped: false, side: THREE.DoubleSide });
  const hall: Part = {
    at: v(0, 0, 0),
    pieces: body("hall").pieces.map((p) => {
      const m = p.material as THREE.MeshLambertMaterial;
      switch (m.name) {
        case "window_glass":
          return { geometry: p.geometry, material: lit(0xf4f6fa) };
        case "rooflight":
          return { geometry: p.geometry, material: lit(0xfdfbf5) };
        case "highbay_lamp":
          return { geometry: p.geometry, material: lit(0xffffff) };
        case "exit_light":
          return { geometry: p.geometry, material: lit(0xffb020) };
        default:
          if (m instanceof THREE.MeshLambertMaterial) {
            m.emissive.set(0x6a665e);
            m.emissiveMap = m.map;
            if (!m.map) m.emissive.multiply(m.color);
          }
          return p;
      }
    }),
  };
  for (const p of body("lamp").pieces) if (p.material.name === "highbay_lamp") p.material = lit(0xffffff);
  const shell = new PropBatch();
  shell.add(hall, place(0, 0, -20));
  shell.add(hall, place(0, 0, 20, Math.PI));
  root.add(shell.build(false));

  // Clerestory glazing high on both walls and the end walls.
  const panes: THREE.BufferGeometry[] = [];
  const frames: THREE.BufferGeometry[] = [];
  const shafts: { from: THREE.Vector3; width: number; height: number }[] = [];
  const pane = (cx: number, cy: number, cz: number, wdt: number, hgt: number, turn: number) => {
    const g = new THREE.PlaneGeometry(wdt, hgt);
    const uv = g.getAttribute("uv");
    const o = rand();
    for (let i = 0; i < uv.count; i++) uv.setXY(i, o + uv.getX(i) * 0.35, 0.25 + uv.getY(i) * 0.6);
    panes.push(g.rotateY(turn).translate(cx, cy, cz));
    const bar = (x: number, y: number, bw: number, bh: number) => frames.push(new THREE.BoxGeometry(bw, bh, 0.12).translate(x, y, 0).rotateY(turn).translate(cx, cy, cz));
    bar(0, hgt / 2, wdt + 0.1, 0.1);
    bar(0, -hgt / 2, wdt + 0.1, 0.1);
    bar(0, 0, wdt, 0.05);
    const n = Math.round(wdt / 1.25);
    for (let i = 0; i <= n; i++) bar(-wdt / 2 + (wdt * i) / n, 0, i % n ? 0.05 : 0.1, hgt);
  };
  for (const half of [-20, 20]) {
    for (const b of BAYS) {
      for (const side of [-1, 1]) {
        pane(side * 11.78, 9.1, half + b, 5.2, 2.4, side < 0 ? HALF : -HALF);
        if (side < 0) shafts.push({ from: v(-11.6, 7.9, half + b), width: 5, height: 2.4 });
      }
    }
  }
  for (const end of [-1, 1]) for (const x of [-7.5, -2.5, 2.5, 7.5]) pane(x, 8.6, end * (HALL_END - 0.3), 4.4, 2.6, end < 0 ? 0 : Math.PI);
  root.add(new THREE.Mesh(mergeGeometries(panes), skyGlass), new THREE.Mesh(mergeGeometries(frames), std(0x4a4f57, 0.5, 0.4)));
  root.add(lightShafts(shafts, SUN));

  // Sun patches on the floor.
  const patchTex = canvasTexture(128, 128, (g) => {
    g.filter = "blur(5px)";
    g.fillStyle = "#fff";
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) g.fillRect(14 + i * 26, 16 + j * 50, 21, 45);
  });
  const patches = shafts.map(({ from, width, height }) => {
    const c = v(from.x, from.y + height / 2, from.z);
    c.addScaledVector(SUN, c.y / -SUN.y);
    return new THREE.PlaneGeometry((height * SUN.x) / -SUN.y * 1.25, width * 1.25).rotateX(-Math.PI / 2).rotateY(0).translate(c.x, 0.012, c.z);
  });
  const patchMesh = new THREE.Mesh(mergeGeometries(patches), new THREE.MeshBasicMaterial({ map: patchTex, color: 0xffe2b0, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }));
  patchMesh.renderOrder = 2;
  root.add(patchMesh);

  // ---- floor
  for (const t of [assets.floor, assets.floorNormal, assets.floorRough]) t.repeat.set(5, 16);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(25, 81).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: assets.floor, normalMap: assets.floorNormal, normalScale: new THREE.Vector2(0.35, 0.35), roughnessMap: assets.floorRough, roughness: 0.55, metalness: 0.05, envMapIntensity: 1.3 }),
  );
  floor.receiveShadow = true;
  root.add(floor, floorPaint());

  // ---- light
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
  sun.target.position.set(0, 0, 0);
  sun.position.copy(SUN).multiplyScalar(-60);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 10, far: 130 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 3;
  const fill = new THREE.DirectionalLight(0xe6ecff, 0.7);
  fill.position.set(20, 30, 25);
  root.add(sun, sun.target, fill, new THREE.HemisphereLight(0xffffff, 0xb8b0a4, 0.6));

  // High-bay lamps over the line.
  for (let z = -32; z <= 32; z += 6.4) {
    for (const x of [-3, 3]) {
      shellLamp(x, z);
    }
  }
  function shellLamp(x: number, z: number) {
    batch.add(body("lamp"), place(x, 9.6, z, 0, 1.5));
    const g = glow(glowMap, 0xfff6e8, 2.6, 0.55);
    g.position.set(x, 9.5, z);
    root.add(g);
  }

  // ---- conveyor
  const segs = Math.round((LINE_START - LINE_END) / 4);
  for (let i = 0; i < segs; i++) put("conveyor", LINE_X, 0, LINE_START - 2 - i * 4, 0, 1, false);
  put("conveyorEnd", LINE_X, 0, LINE_START + 0.5, 0, 1, false);
  put("conveyorEnd", LINE_X, 0, LINE_START - segs * 4 - 0.5, Math.PI, 1, false);
  const lineEnd = LINE_START - segs * 4 - 1;
  solids.push(new THREE.Box3(v(LINE_X - 0.4, 0, lineEnd), v(LINE_X + 0.4, BELT_Y + 0.85, LINE_START + 1)));

  // Packaging tunnel: engines go in, cartons come out.
  const tunnel = new THREE.Group();
  tunnel.position.set(LINE_X, 0, PACK_Z);
  const white = std(0xe9e7e2, 0.4, 0.1);
  const dark = std(0x30343b, 0.5, 0.4);
  const amber = std(0xf2b705, 0.4, 0.1);
  const block = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, parent: THREE.Object3D = tunnel) => {
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(0.05, w / 4, h / 4, d / 4)), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  block(0.18, 2.3, 2.6, -0.72, 1.15, 0, white);
  block(0.18, 2.3, 2.6, 0.72, 1.15, 0, white);
  block(1.7, 0.4, 2.8, 0, 2.4, 0, white);
  block(1.74, 0.1, 2.84, 0, 2.22, 0, amber);
  block(0.04, 0.7, 1.6, 0.82, 1.5, 0, std(0x2a3140, 0.15, 0.5));
  for (const s of [-1, 1]) block(1.26, 1.3, 0.04, 0, 1.55, s * 1.2, dark);
  block(0.5, 0.3, 0.5, 0, 2.75, 0.4, dark);
  root.add(tunnel);
  solids.push(new THREE.Box3(v(LINE_X - 0.9, 0, PACK_Z - 1.4), v(LINE_X + 0.9, 2.9, PACK_Z + 1.4)));

  // ---- products
  const PITCH = 3;
  const COUNT = Math.floor((LINE_START - lineEnd) / PITCH);
  const RUN = COUNT * PITCH;
  const CYCLE = 4;
  const engines = new Fleet(body("engine"), COUNT, root);
  const farEngines = new Fleet(body("engineFar"), COUNT, root);
  const cartons = new Fleet(body("carton"), COUNT, root);
  const skidGeo = new RoundedBoxGeometry(0.62, 0.08, 0.8, 2, 0.02).translate(0, 0.04, 0);
  const skids = new Fleet({ at: v(0, 0, 0), pieces: [{ geometry: skidGeo, material: std(0x3f5f94, 0.45, 0.3) }] }, COUNT, root);
  const travel = (t: number) => {
    const c = t / CYCLE;
    return (Math.floor(c) + ease((c % 1) / 0.45)) * PITCH;
  };
  const fleets = [engines, farEngines, cartons, skids];
  ticks.push((t) => {
    const d = travel(t);
    for (const f of fleets) f.begin();
    for (let i = 0; i < COUNT; i++) {
      const s = (i * PITCH + d) % RUN;
      const z = LINE_START - s;
      if (!inView(LINE_X, 1.2, z)) continue;
      const grow = Math.max(Math.min(1, (s + 0.3) / 1.2, (RUN - s) / 1.0), 0.001);
      if (z > PACK_Z) {
        skids.add(place(LINE_X, BELT_Y, z, 0, grow));
        (Math.abs(z - eye.z) < 12 ? engines : farEngines).add(place(LINE_X, BELT_Y + 0.08 * grow, z, HALF, 0.78 * grow));
      } else cartons.add(place(LINE_X, BELT_Y, z, HALF, 1.05 * grow));
    }
    for (const f of fleets) f.end();
  });

  // ---- robots
  const tmp = v(0, 0, 0);
  const addRobot = (x: number, z: number, turn: number, paint: number, scale = 1.15) => {
    const r = new Robot(M.robot, paint, scale);
    r.group.position.set(x, 0, z);
    r.group.rotation.y = turn;
    root.add(r.group);
    solids.push(new THREE.Box3(v(x - 0.6, 0, z - 0.6), v(x + 0.6, 2.5 * scale, z + 0.6)));
    return r;
  };
  const ORANGE = 0xf26a1b;
  const YELLOW = 0xf5b800;
  const WHITE = 0xe8e6e0;
  const worker = (z: number, paint: number, phase: number, side = -1) => {
    const scale = 1.15;
    const r = addRobot(LINE_X + side * 1.55, z, side < 0 ? HALF : -HALF, paint, scale);
    const reach = 1.55 / scale;
    const top = (BELT_Y + 0.8) / scale;
    const path = [v(0.5, top + 0.35, reach - 0.3), v(0.15, top, reach), v(-0.15, top + 0.05, reach), v(-0.1, top + 0.3, reach - 0.2), v(1.1, 1.0, 0.7), v(1.15, 0.85, 0.75)];
    ticks.push((t) => r.reach(along(path, t / 8 + phase, tmp), Math.sin(t + phase * 6) * 1.2));
    return r;
  };
  worker(26, ORANGE, 0);
  worker(21, YELLOW, 0.4);
  worker(WELD_Z - 6, ORANGE, 0.7);
  worker(WELD_Z - 12, ORANGE, 0.2);
  worker(PACK_Z + 4, WHITE, 0.55);
  worker(PACK_Z - 4.5, WHITE, 0.1);

  // Welding cell.
  const welder = new Welder(glowMap, rand);
  root.add(welder.group);
  const wr = addRobot(LINE_X - 1.5, WELD_Z, HALF, ORANGE, 1.15);
  const torch = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.015, 0.25, 10), dark);
  torch.position.y = -0.3;
  wr.tip.parent!.add(torch);
  const arc = v(0, 0, 0);
  ticks.push((t) => {
    const c = (t / CYCLE) % 1;
    const on = ease((c - 0.08) / 0.1) * (1 - ease((c - 0.96) / 0.04));
    const sweep = Math.sin(t * 2.2) * 0.18;
    tmp.set(sweep, THREE.MathUtils.lerp(1.85, 1.62, on), THREE.MathUtils.lerp(1.0, 1.42, on));
    wr.reach(tmp);
    wr.group.updateMatrixWorld(true);
    wr.tip.getWorldPosition(arc);
    arc.x += 0.1;
    arc.y -= 0.16;
    welder.update(arc, t, on);
  });
  // Amber welding screens behind the cell.
  const screenMat = new THREE.MeshStandardMaterial({ color: 0xd9661a, emissive: 0x7a2c00, roughness: 0.3, transparent: true, opacity: 0.8, side: THREE.DoubleSide });
  for (const dz of [-1.1, 1.1]) {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(2, 1.5), screenMat);
    s.rotation.y = HALF;
    s.position.set(LINE_X - 3, 1.15, WELD_Z + dz);
    root.add(s);
    block(0.05, 0.05, 2.05, LINE_X - 3, 1.92, WELD_Z + dz, dark, root);
    for (const e of [-1, 1]) block(0.05, 1.95, 0.05, LINE_X - 3, 0.975, WELD_Z + dz + e, dark, root);
  }

  // ---- palletizing
  const pal = v(LINE_X - 2.6, 0, lineEnd + 0.2);
  put("pallet", pal.x, 0, pal.z, HALF, 1.3, false);
  const pr = addRobot(LINE_X - 1.35, lineEnd + 1.5, 0, YELLOW, 1.25);
  const carried = partGroup(body("carton"), false);
  carried.scale.setScalar(1 / 1.25);
  carried.position.y = -0.42;
  pr.tip.add(carried);
  const stack: THREE.Matrix4[] = [];
  for (let layer = 0; layer < 3; layer++)
    for (let i = 0; i < 4; i++) stack.push(place(pal.x + (i % 2 ? 0.23 : -0.23), 0.2 + layer * 0.41, pal.z + (i < 2 ? 0.33 : -0.33), HALF, 1));
  const stacked = new Fleet(body("carton"), stack.length, root);
  solids.push(new THREE.Box3(v(pal.x - 0.6, 0, pal.z - 0.8), v(pal.x + 0.6, 1.5, pal.z + 0.8)));
  const local = (p: THREE.Vector3) => p.clone().sub(pr.group.position).divideScalar(1.25);
  const pick = local(v(LINE_X, BELT_Y + 0.5, lineEnd + 1.3));
  ticks.push((t) => {
    const c = t / CYCLE;
    const n = Math.floor(c) % stack.length;
    const f = c % 1;
    const drop = local(v(0, 0, 0).setFromMatrixPosition(stack[n]!).add(v(0, 0.52, 0)));
    const up = (p: THREE.Vector3) => p.clone().setY(1.75);
    const keys: [number, THREE.Vector3][] = [[0, up(pick)], [0.15, pick], [0.3, up(pick)], [0.55, up(drop)], [0.68, drop], [0.8, up(drop)], [1, up(pick)]];
    let k = 0;
    while (k < keys.length - 2 && f > keys[k + 1]![0]) k++;
    const [t0, a] = keys[k]!;
    const [t1, b] = keys[k + 1]!;
    pr.reach(tmp.lerpVectors(a, b, ease((f - t0) / (t1 - t0))));
    carried.visible = f > 0.15 && f < 0.68;
    const done = n + (f >= 0.68 ? 1 : 0);
    stacked.begin();
    for (let i = 0; i < done; i++) stacked.add(stack[i]!);
    stacked.end();
  });

  // Finished pallets and dispatch.
  for (let i = 0; i < 6; i++) {
    const x = -7.8 + (i % 3) * 1.8;
    const z = -32.1 + Math.floor(i / 3) * 2;
    if (i === 4) put("pallet", x, 0, z, HALF);
    else if (i % 2) {
      put("pallet", x, 0, z, HALF, 1.2);
      for (let l = 0; l < 2 + (i % 3 === 0 ? 0 : 1); l++) for (let j = 0; j < 4; j++) put("carton", x + (j % 2 ? 0.22 : -0.22), 0.18 + l * 0.4, z + (j < 2 ? 0.32 : -0.32), HALF);
    } else put("load", x, 0, z, 0, 1.15);
  }
  put("boxes", LINE_X - 2.8, 0, PACK_Z + 0.5, 0.4);
  put("boxes", LINE_X - 3.0, 0, PACK_Z - 1.2, 1.9);
  put("crate", LINE_X - 2.6, 0, PACK_Z - 6.5, 0.2);
  put("crate", LINE_X - 2.7, 0, PACK_Z - 7.3, -0.1);

  // ---- along the walls
  for (const z of [6, 33]) put("racking", -10.6, 0, z, HALF);
  put("machines", -9.2, 0, 22, HALF);
  put("machines", -9.2, 0, -4, HALF);
  put("controlRoom", -9.2, 0, -24, HALF, 0.8);
  put("bench", -10.2, 0, -13, HALF);
  put("hood", -10.3, 0, 15.5, HALF);
  put("hoist", LINE_X - 2.4, 0, 30.5, 0.6);
  for (const [x, z] of [[-8, 27.5], [-8.6, 28.1], [-9.8, -16]] as const) put("drum", x, 0, z, rand() * 6);
  put("crate", -7.6, 0, 25.5, 0.3);
  put("crate", -7.6, 0.6, 25.5, 0.1, 0.9);

  for (const z of [-22, 22]) put("racking", 10.3, 0, z, -HALF);
  put("machines", 9.6, 0, 4, -HALF);
  put("bench", 10.4, 0, -8, -HALF);
  put("cabinet", 10.7, 0, -12, -HALF);
  put("load", 9.8, 0, 12.5);
  put("load", 9.8, 0, 14, 0.1);

  for (const z of [LINE_START + 1.6, lineEnd - 1.2]) {
    put("cone", LINE_X + 0.9, 0, z, 0, 1, false);
    put("cone", LINE_X - 0.9, 0, z, 0, 1, false);
  }

  // Station gantries with signs.
  const names: [number, string][] = [[27.5, "KITTING"], [WELD_Z + 2.6, "WELDING"], [PACK_Z + 2.4, "PACKING"], [lineEnd + 3.6, "DISPATCH"]];
  names.forEach(([z, name], i) => {
    const gx = LINE_X - 3.4;
    put("gantry", gx, 0, z, HALF, 0.8, false);
    solids.push(new THREE.Box3(v(gx - 0.3, 0, z - 0.3), v(gx + 0.3, 4.5, z + 0.3)));
    solids.push(new THREE.Box3(v(gx, 2.6, z - 0.3), v(gx + 4.8, 3.7, z + 0.3)));
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.45, 0.05), [dark, dark, dark, dark, new THREE.MeshBasicMaterial({ map: signTexture(i + 1, name), toneMapped: false }), dark]);
    (sign.material as THREE.Material[])[5] = (sign.material as THREE.Material[])[4]!;
    sign.position.set(gx + 2.6, 3.78, z + 0.22);
    root.add(sign);
  });

  // Production board on the far wall.
  const board = new THREE.Group();
  const k = 0.5;
  board.add(partGroup(M.screen.head!, false), partGroup(M.screen.stand!, false));
  const dash = new THREE.Mesh(new THREE.PlaneGeometry(10, 6), new THREE.MeshBasicMaterial({ map: dashTexture(rand), toneMapped: false }));
  dash.position.copy(M.screen.head!.at).add(v(0, 0, 0.05));
  board.add(dash);
  board.scale.setScalar(k);
  board.position.set(4.5, 0, -HALL_END + 2.6);
  root.add(board);
  solids.push(new THREE.Box3(v(1.9, 0, -HALL_END), v(7.1, 5, -HALL_END + 2.8)));

  // ---- forklift shuttling in the dispatch area
  const fork = partGroup(body("forklift"));
  const cargo = partGroup(body("load"), false);
  cargo.position.set(0, 0.25, 1.85);
  fork.add(cargo);
  root.add(fork);
  ticks.push((t) => {
    const a = t * 0.12;
    fork.position.set(-1.2, 0, -31 + Math.sin(a) * 3);
    fork.rotation.y = Math.PI;
  });
  solids.push(new THREE.Box3(v(-2, 0, -36.5), v(-0.4, 2.4, -26)));
  put("forklift", 8.8, 0, 31, -2.6);

  // ---- cranes
  const crane = (z0: number, z1: number, phase: number) => {
    const bridge = partGroup(M.crane.bridge!, false);
    const trolley = partGroup(M.crane.trolley!, false);
    const rope = partGroup(M.crane.rope!, false);
    const hook = partGroup(M.crane.hook!, false);
    bridge.add(trolley);
    trolley.add(rope, hook);
    root.add(bridge);
    const len = M.crane.rope!.at.y - M.crane.hook!.at.y;
    ticks.push((t) => {
      bridge.position.set(0, 7.6, THREE.MathUtils.lerp(z0, z1, 0.5 + 0.5 * Math.sin(t * 0.08 + phase)));
      trolley.position.x = -6 + Math.sin(t * 0.13 + phase) * 1.5;
      const k = 0.45 + 0.1 * Math.sin(t * 0.3 + phase);
      rope.scale.y = k;
      hook.position.y = rope.position.y - len * k;
    });
  };
  crane(-14, -8, 0);
  crane(0, 6, 2);

  const dust = motes(500, new THREE.Box3(v(-10, 1, -36), v(6, 8, 36)), glowMap, rand);
  root.add(dust.points);
  ticks.push((t) => (dust.time.value = t));

  root.add(batch.build(true));
  const update = (t: number, camera?: THREE.Vector3) => {
    if (camera) eye.copy(camera);
    ticks.forEach((f) => f(t));
  };
  const cull = (next: THREE.Frustum | null) => {
    view = next;
    batch.cull(next);
    shell.cull(next);
  };
  update(2.6);
  return { root, solids, update, cull };
}
