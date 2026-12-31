import * as THREE from "three";

function orientZExtrude(geo: THREE.BufferGeometry, depth: number): THREE.BufferGeometry {
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, depth / 2);
  return geo;
}

function radialEndCap(innerR: number, outerR: number, angle: number, depth: number): THREE.BufferGeometry {
  const ci = Math.cos(angle) * innerR;
  const si = Math.sin(angle) * innerR;
  const co = Math.cos(angle) * outerR;
  const so = Math.sin(angle) * outerR;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([ci, si, 0, co, so, 0, co, so, depth, ci, si, depth], 3),
  );
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.computeVertexNormals();
  return geo;
}

/** Disjoint mesh parts for one solid donut wedge (same material on each). */
export function createAnnularSectorParts(
  outerR: number,
  innerR: number,
  startAng: number,
  sweepAng: number,
  depth: number,
): THREE.BufferGeometry[] {
  const segs = Math.max(16, Math.ceil((sweepAng / (Math.PI * 2)) * 48));
  const outerWall = orientZExtrude(
    new THREE.CylinderGeometry(outerR, outerR, depth, segs, 1, true, startAng, sweepAng),
    depth,
  );
  const innerWall = orientZExtrude(
    new THREE.CylinderGeometry(innerR, innerR, depth, segs, 1, true, startAng, sweepAng),
    depth,
  );
  innerWall.scale(-1, 1, 1);

  const capBot = new THREE.RingGeometry(innerR, outerR, segs, 1, startAng, sweepAng);
  const capTop = capBot.clone();
  capTop.translate(0, 0, depth);

  const endAng = startAng + sweepAng;
  return [
    outerWall,
    innerWall,
    capBot,
    capTop,
    radialEndCap(innerR, outerR, startAng, depth),
    radialEndCap(innerR, outerR, endAng, depth),
  ];
}