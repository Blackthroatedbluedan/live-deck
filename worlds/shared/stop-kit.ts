import * as THREE from "three";

/** Panel + chart mounts used by every world (matches dark-space conventions). */
export function attachStopMounts(
  group: THREE.Group,
  orientation: THREE.Quaternion,
  chartScale = 0.48,
  opts?: { panelBackdropOpacity?: number; skipPanelBackdrop?: boolean },
): { panelMount: THREE.Group; chartMount: THREE.Group } {
  const panelMount = new THREE.Group();
  group.add(panelMount);

  const chartMount = new THREE.Group();
  chartMount.name = "chart-mount";
  chartMount.position.set(0, -0.12, 0.48);
  chartMount.scale.setScalar(chartScale);
  chartMount.quaternion.copy(orientation).invert();
  group.add(chartMount);

  if (!opts?.skipPanelBackdrop) {
    const backdrop = new THREE.Mesh(
      new THREE.CircleGeometry(1.32, 40),
      new THREE.MeshBasicMaterial({
        color: 0x050508,
        transparent: true,
        opacity: opts?.panelBackdropOpacity ?? 0.58,
        depthWrite: false,
      }),
    );
    backdrop.position.set(0, 0, -0.42);
    panelMount.add(backdrop);
  }

  return { panelMount, chartMount };
}

export function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}