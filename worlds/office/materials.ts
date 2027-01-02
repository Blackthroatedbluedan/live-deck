import * as THREE from "three";
import type { OfficeAssets, TileName } from "./asset-store.js";

/** Keep in step with LIGHT_RANGE in scripts/office/quantise.py. */
const LIGHT_RANGE = 4;

/** The cut faces stand in full sun, so they keep the exposure of the street. */
const cutFaceGain = { value: 0.95 };
const interiorUniforms = {
  uBakedGain: { value: 1 },
};
const GAIN_INSIDE = 1.9;
const GAIN_OUTSIDE = 2.9;

/** Like an eye, the picture is exposed for the room when inside and keeps rooms glowing when seen from the street. */
export function exposeInterior(distance: number) {
  interiorUniforms.uBakedGain.value = THREE.MathUtils.lerp(GAIN_INSIDE, GAIN_OUTSIDE, THREE.MathUtils.smoothstep(distance, 16, 60));
}

/**
 * Replaces three's lights with light baked in Blender, either from a lightmap or from a vertex
 * attribute, and keeps reflections from the environment map dimmed by how lit the spot is.
 */
function useBakedLight(material: THREE.MeshStandardMaterial, source: "lightmap" | "vertex", lightmap?: THREE.Texture, gain: { value: number } = interiorUniforms.uBakedGain) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBakedGain = gain;
    if (lightmap) shader.uniforms.uBaked = { value: lightmap };
    const attribute = source === "vertex" ? "attribute vec4 light;" : "attribute vec2 light;";
    const varying = source === "vertex" ? "varying vec3 vBaked;" : "varying vec2 vBaked;";
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${attribute}\n${varying}`)
      .replace("#include <uv_vertex>", `#include <uv_vertex>\nvBaked = light.${source === "vertex" ? "rgb" : "xy"};`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\n${varying}\nuniform float uBakedGain;\n${source === "lightmap" ? "uniform sampler2D uBaked;" : ""}`,
      )
      .replace(
        "#include <lights_fragment_begin>",
        /* glsl */ `
        vec3 geometryPosition = -vViewPosition;
        vec3 geometryNormal = normal;
        vec3 geometryViewDir = (isOrthographic) ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
        vec3 geometryClearcoatNormal = vec3(0.0);
        vec3 irradiance = vec3(0.0);
        vec3 iblIrradiance = vec3(0.0);
        vec3 radiance = vec3(0.0);
        vec3 clearcoatRadiance = vec3(0.0);
        vec3 baked = ${source === "vertex" ? "vBaked" : "texture2D(uBaked, vBaked).rgb"};
        baked *= baked * ${LIGHT_RANGE.toFixed(1)} * uBakedGain;
        float bakedLevel = dot(baked, vec3(0.2126, 0.7152, 0.0722));`,
      )
      .replace(
        "#include <lights_fragment_maps>",
        /* glsl */ `
        #if defined(USE_ENVMAP) && defined(STANDARD)
          radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * clamp(bakedLevel * 1.15, 0.0, 1.0);
        #endif`,
      )
      .replace(
        "#include <lights_fragment_end>",
        /* glsl */ `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse += baked * mix(material.diffuseColor, diffuseColor.rgb * 0.45, metalnessFactor);`,
      );
  };
  material.customProgramCacheKey = () => `office-baked-${source}`;
}

interface SurfaceSpec {
  tile?: TileName;
  /** Metres covered by one repeat. */
  size: number;
  color: number;
  roughness: number;
  bump?: number;
}

const SURFACES: Record<string, SurfaceSpec> = {
  terrazzo: { tile: "terrazzo", size: 1.5, color: 0xffffff, roughness: 0.22 },
  stone: { tile: "travertine", size: 3.4, color: 0xffffff, roughness: 0.34 },
  carpet: { tile: "carpet", size: 1.3, color: 0xaab2ba, roughness: 0.96 },
  darkcarpet: { tile: "carpet", size: 1.3, color: 0x8399b5, roughness: 0.96 },
  walnutfloor: { tile: "walnut", size: 2.6, color: 0xffffff, roughness: 0.38 },
  oakfloor: { tile: "oak", size: 2.8, color: 0xffffff, roughness: 0.44 },
  parquet: { tile: "parquet", size: 1.9, color: 0xffffff, roughness: 0.4 },
  concretefloor: { tile: "concrete", size: 3.6, color: 0xb9b6b0, roughness: 0.34 },
  epoxy: { size: 1, color: 0xaaa7a0, roughness: 0.22 },
  plaster: { size: 1, color: 0xf0ebe2, roughness: 0.9 },
  soffit: { tile: "concrete", size: 4.2, color: 0xe9e5dc, roughness: 0.9 },
  darksoffit: { tile: "concrete", size: 4.2, color: 0x6a717c, roughness: 0.9 },
  darkpanel: { size: 1, color: 0x3a4250, roughness: 0.5 },
  clay: { size: 1, color: 0xa9674a, roughness: 0.85 },
  brickwarm: { tile: "brick", size: 2.2, color: 0xf3d9cc, roughness: 0.92 },
  section: { tile: "concrete", size: 2.4, color: 0xf2efe8, roughness: 0.85 },
  edge: { tile: "concrete", size: 3.2, color: 0xe2e1dc, roughness: 0.8 },
  pavers: { tile: "pavers", size: 2.4, color: 0xffffff, roughness: 0.82 },
  deck: { tile: "oak", size: 2.4, color: 0xb7a28c, roughness: 0.75 },
};

export function surfaceTileSize(name: string): number {
  return SURFACES[name]!.size;
}

export function createSurfaceMaterial(name: string, assets: OfficeAssets, lightmap: THREE.Texture): THREE.MeshStandardMaterial {
  const spec = SURFACES[name];
  if (!spec) throw new Error(`office: no surface material "${name}"`);
  const material = new THREE.MeshStandardMaterial({
    color: spec.color,
    roughness: spec.roughness,
    metalness: 0,
    map: spec.tile ? assets.tiles[spec.tile] : null,
  });
  useBakedLight(material, "lightmap", lightmap, name === "section" || name === "edge" ? cutFaceGain : undefined);
  return material;
}

export function createFurnitureMaterials(assets: OfficeAssets): { solid: THREE.MeshStandardMaterial; foliage: THREE.MeshStandardMaterial } {
  const shared = {
    map: assets.atlasColor,
    roughnessMap: assets.atlasArm,
    metalnessMap: assets.atlasArm,
    roughness: 1,
    metalness: 1,
  };
  const solid = new THREE.MeshStandardMaterial(shared);
  const foliage = new THREE.MeshStandardMaterial({ ...shared, metalness: 0, alphaTest: 0.4, side: THREE.DoubleSide, color: 0xd9efc4 });
  useBakedLight(solid, "vertex");
  useBakedLight(foliage, "vertex");
  return { solid, foliage };
}
