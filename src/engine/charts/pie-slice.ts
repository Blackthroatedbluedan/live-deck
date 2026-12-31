import * as THREE from "three";
import { emissiveMat } from "./theme.js";

export function annulusWedgeShape(
  outerR: number,
  innerR: number,
  startAng: number,
  sweepAng: number,
): THREE.Shape {
  const endAng = startAng + sweepAng;
  const shape = new THREE.Shape();
  shape.moveTo(Math.cos(startAng) * outerR, Math.sin(startAng) * outerR);
  shape.absarc(0, 0, outerR, startAng, endAng, false);
  shape.lineTo(Math.cos(endAng) * innerR, Math.sin(endAng) * innerR);
  if (innerR > 0.001) {
    shape.absarc(0, 0, innerR, endAng, startAng, true);
  } else {
    shape.lineTo(0, 0);
  }
  shape.lineTo(Math.cos(startAng) * outerR, Math.sin(startAng) * outerR);
  return shape;
}

/** Solid extruded annulus sector in the XY plane (+Z thickness). */
export function createPieSliceMesh(
  outerR: number,
  innerR: number,
  startAng: number,
  sweepAng: number,
  depth: number,
  color: number,
): THREE.Mesh {
  const segs = Math.max(24, Math.ceil((sweepAng / (Math.PI * 2)) * 72));
  const geo = new THREE.ExtrudeGeometry(annulusWedgeShape(outerR, innerR, startAng, sweepAng), {
    depth,
    bevelEnabled: false,
    curveSegments: segs,
  });
  geo.computeVertexNormals();
  const mat = emissiveMat(color, 1.22);
  mat.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.chartBar = true;
  return mesh;
}