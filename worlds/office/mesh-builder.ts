import * as THREE from "three";

export type Vec3 = readonly [number, number, number];

/** Collects coloured, textured quads into one geometry. */
export class MeshBuilder {
  private position: number[] = [];
  private normal: number[] = [];
  private uv: number[] = [];
  private color: number[] = [];
  private index: number[] = [];

  get empty() {
    return this.index.length === 0;
  }

  /** Corners run counter-clockwise; `shade` multiplies the colour per corner. */
  quad(corners: readonly [Vec3, Vec3, Vec3, Vec3], uv: readonly [number, number][], color: THREE.Color, shade: readonly number[] = [1, 1, 1, 1]) {
    const [a, b, , d] = corners;
    const u = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const v = new THREE.Vector3(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const n = u.cross(v).normalize();
    const base = this.position.length / 3;
    corners.forEach((corner, i) => {
      this.position.push(...corner);
      this.normal.push(n.x, n.y, n.z);
      this.uv.push(...uv[i]!);
      const k = shade[i]!;
      this.color.push(color.r * k, color.g * k, color.b * k);
    });
    this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Flat rectangle facing up. */
  floor(x0: number, z0: number, x1: number, z1: number, y: number, tile: number, color: THREE.Color) {
    this.quad(
      [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]],
      [[x0 / tile, -z1 / tile], [x1 / tile, -z1 / tile], [x1 / tile, -z0 / tile], [x0 / tile, -z0 / tile]],
      color,
    );
  }

  /** The four sides of a box, with UVs in units of `tileW` x `tileH` metres. */
  sides(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, tileW: number, tileH: number, color: THREE.Color, offset: readonly [number, number] = [0, 0], shadeLow = 1, shadeHigh = 1) {
    const ring: [number, number][] = [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];
    let run = offset[0];
    for (let i = 0; i < 4; i++) {
      const [ax, az] = ring[i]!;
      const [bx, bz] = ring[(i + 1) % 4]!;
      const width = Math.hypot(bx - ax, bz - az) / tileW;
      const v0 = y0 / tileH + offset[1];
      const v1 = y1 / tileH + offset[1];
      this.quad(
        [[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]],
        [[run, v0], [run + width, v0], [run + width, v1], [run, v1]],
        color,
        [shadeLow, shadeLow, shadeHigh, shadeHigh],
      );
      run += width;
    }
  }

  box(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, tile: number, color: THREE.Color) {
    this.sides(x0, z0, x1, z1, y0, y1, tile, tile, color);
    this.floor(x0, z0, x1, z1, y1, tile, color);
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.color, 3));
    geometry.setIndex(this.index);
    return geometry;
  }
}
