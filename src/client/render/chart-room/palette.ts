import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type TeamId = 0 | 1 | -1;

/** Vivid enamel faction accents. */
export const TEAMS: Record<TeamId, { readonly primary: string }> = {
  0: { primary: "#1e78f0" },
  1: { primary: "#e64733" },
  [-1]: { primary: "#d6a44b" },
};

export const WORLD_COLORS = {
  skyZenith: "#5aa2de",
  seaBounce: "#143d59",
};

const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();

/**
 * Low-poly procedural mesh builder with subtle baked vertical AO
 * and clean flat/faceted diorama normals.
 */
export class SculptKit {
  parts: THREE.BufferGeometry[] = [];

  add(
    geom: THREE.BufferGeometry,
    hexColor: string,
    x = 0,
    y = 0,
    z = 0,
    sx = 1,
    sy = 1,
    sz = 1,
    ry = 0,
    rx = 0,
    rz = 0,
    aoStrength = 0.16,
  ) {
    this.parts.push(
      paintPart(geom, hexColor, x, y, z, sx, sy, sz, ry, rx, rz, aoStrength),
    );
    return this;
  }

  buildGeometry(): THREE.BufferGeometry {
    const merged = mergeSculptParts(this.parts);
    this.parts = [];
    return merged;
  }
}

/** Bake a transformed, flat-shaded copy of `geom` with vertical AO vertex colors. */
export function paintPart(
  geom: THREE.BufferGeometry,
  hexColor: string,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  ry: number,
  rx: number,
  rz: number,
  aoStrength: number,
): THREE.BufferGeometry {
  const g = geom.index ? geom.toNonIndexed() : geom.clone();
  // Strip uv if inconsistent across primitives so mergeGeometries never fails
  if (g.hasAttribute("uv")) g.deleteAttribute("uv");

  _pos.set(x, y, z);
  _euler.set(rx, ry, rz, "YXZ");
  _quat.setFromEuler(_euler);
  _scale.set(sx, sy, sz);
  _mat4.compose(_pos, _quat, _scale);
  g.applyMatrix4(_mat4);
  g.computeVertexNormals();

  const posAttr = g.getAttribute("position");
  const normAttr = g.getAttribute("normal");
  const count = posAttr.count;

  // Compute local Y bounds for subtle vertical ambient occlusion gradient
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < count; i++) {
    const vy = posAttr.getY(i);
    if (vy < minY) minY = vy;
    if (vy > maxY) maxY = vy;
  }
  const spanY = Math.max(0.001, maxY - minY);

  _color.set(hexColor);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const t = (posAttr.getY(i) - minY) / spanY;
    const ny = normAttr.getY(i);
    // Slight darkening at base, gentle warmth/lift on upward-facing tops
    const shade = 1 - aoStrength * (1 - t) + Math.max(0, ny) * 0.05;
    colors[i * 3] = Math.min(1, _color.r * shade);
    colors[i * 3 + 1] = Math.min(1, _color.g * shade);
    colors[i * 3 + 2] = Math.min(1, _color.b * shade);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

export function mergeSculptParts(
  parts: readonly THREE.BufferGeometry[],
): THREE.BufferGeometry {
  if (parts.length === 0) {
    throw new Error("SculptKit: no parts added");
  }
  const merged = mergeGeometries([...parts], false);
  if (!merged) {
    throw new Error("SculptKit: mergeGeometries failed");
  }
  for (const p of parts) p.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/** Shared stylized diorama materials */
export function createDioramaMaterials() {
  const hull = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.44,
    metalness: 0.24,
  });

  const architecture = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.78,
    metalness: 0.04,
  });

  const terrain = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.88,
    metalness: 0.02,
  });

  const emissive = new THREE.MeshBasicMaterial({
    vertexColors: true,
  });

  return { hull, architecture, terrain, emissive };
}
