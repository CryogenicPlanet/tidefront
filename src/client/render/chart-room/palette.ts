import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type TeamId = 0 | 1 | -1;

export interface TeamPalette {
  name: string;
  primary: string; // Vivid enamel faction accent
  secondary: string; // High-contrast value partner (Ivory for Azure, Charcoal for Crimson)
  hull: string; // Main hull steel
  hullDark: string; // Waterline boot-top / shadow hull
  trim: string; // Brass / gold / signal accent
  emissive: string; // Beacons, launch rails, keel brackets
  pipHex: string; // Minimal HUD pip color
}

/**
 * Colorblind-aware, luminance-separated maritime enamel palettes.
 * Azure  = Cobalt + High-Luminance Ivory + Warm Brass (bright deck reads cleanly over deep sapphire sea)
 * Crimson = Vermilion-Coral + Dark Gunmetal Charcoal + Amber Gold (hot accent + dark hull contrast)
 * Neutral = Warm Limestone + Slate + Amber Beacon
 */
export const TEAMS: Record<TeamId, TeamPalette> = {
  0: {
    name: "Azure Commonwealth",
    primary: "#1e78f0",
    secondary: "#f6f0e2",
    hull: "#5c758c",
    hullDark: "#1d3145",
    trim: "#f0c558",
    emissive: "#69d2ff",
    pipHex: "#3192ff",
  },
  1: {
    name: "Crimson Directorate",
    primary: "#e64733",
    secondary: "#262d38",
    hull: "#474f5c",
    hullDark: "#1a1f29",
    trim: "#ffae42",
    emissive: "#ff6b4a",
    pipHex: "#f0543e",
  },
  [-1]: {
    name: "Free Harbor",
    primary: "#d6a44b",
    secondary: "#ede5d2",
    hull: "#6b737b",
    hullDark: "#2b3640",
    trim: "#f5d487",
    emissive: "#ffd573",
    pipHex: "#e6c473",
  },
};

export const WORLD_COLORS = {
  sun: "#ffe0a6",
  skyZenith: "#5aa2de",
  skyHorizon: "#cce4f0",
  seaBounce: "#143d59",
  fogHaze: "#a7cfe0",
  cliffDark: "#3e4954",
  cliffMid: "#5b656e",
  sandLight: "#e7d2a4",
  sandWet: "#c7af80",
  meadowA: "#6b9358",
  meadowB: "#5a854e",
  meadowC: "#7ea160",
  pineDark: "#244d3e",
  pineMid: "#32664d",
  pineSun: "#4a8258",
  limestone: "#eee5d3",
  limestoneWarm: "#e3d6be",
  stoneQuay: "#b9ae98",
  stoneDark: "#7e7a72",
  slateRoofA: "#45596a",
  slateRoofB: "#546b7d",
  slateRoofC: "#384857",
  timber: "#7a5b3e",
  glassDark: "#163247",
  glassGlow: "#ffd98c",
  tarmac: "#37424d",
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
    this.parts.push(g);
    return this;
  }

  buildGeometry(): THREE.BufferGeometry {
    const merged = mergeSculptParts(this.parts);
    this.parts = [];
    return merged;
  }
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

/**
 * Create a flared / tapered naval hull by lofting two 2D cross-section rings
 * (keel/waterline ring and upper deck ring) in XZ with height along Y.
 * Points are ordered counter-clockwise in XZ (looking down +Y) or automatically wound.
 */
export function makeLoftedPoly(
  bottomRing: [number, number][],
  topRing: [number, number][],
  yBottom: number,
  yTop: number,
  capBottom = false,
): THREE.BufferGeometry {
  const n = bottomRing.length;
  const positions: number[] = [];

  const pushTri = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
  ) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  };

  // Compute signed area in XZ: area < 0 means CCW when viewed from +Y.
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = topRing[i];
    const [x1, z1] = topRing[(i + 1) % n];
    area += x0 * z1 - x1 * z0;
  }
  const ccw = area < 0;

  // Side walls (outward normal = T x U for CCW ring)
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [bx0, bz0] = bottomRing[i];
    const [bx1, bz1] = bottomRing[j];
    const [tx0, tz0] = topRing[i];
    const [tx1, tz1] = topRing[j];
    if (ccw) {
      pushTri(bx0, yBottom, bz0, bx1, yBottom, bz1, tx1, yTop, tz1);
      pushTri(bx0, yBottom, bz0, tx1, yTop, tz1, tx0, yTop, tz0);
    } else {
      pushTri(bx0, yBottom, bz0, tx1, yTop, tz1, bx1, yBottom, bz1);
      pushTri(bx0, yBottom, bz0, tx0, yTop, tz0, tx1, yTop, tz1);
    }
  }

  // Top cap (+Y normal)
  let cxTop = 0,
    czTop = 0;
  for (const [x, z] of topRing) {
    cxTop += x / n;
    czTop += z / n;
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [x0, z0] = topRing[i];
    const [x1, z1] = topRing[j];
    if (ccw) {
      pushTri(cxTop, yTop, czTop, x0, yTop, z0, x1, yTop, z1);
    } else {
      pushTri(cxTop, yTop, czTop, x1, yTop, z1, x0, yTop, z0);
    }
  }

  if (capBottom) {
    let cxBot = 0,
      czBot = 0;
    for (const [x, z] of bottomRing) {
      cxBot += x / n;
      czBot += z / n;
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [x0, z0] = bottomRing[i];
      const [x1, z1] = bottomRing[j];
      if (ccw) {
        pushTri(cxBot, yBottom, czBot, x1, yBottom, z1, x0, yBottom, z0);
      } else {
        pushTri(cxBot, yBottom, czBot, x0, yBottom, z0, x1, yBottom, z1);
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.computeVertexNormals();
  return geom;
}

export function scaleRing(
  ring: [number, number][],
  sx: number,
  sz: number,
  dz = 0,
): [number, number][] {
  return ring.map(([x, z]) => [x * sx, z * sz + dz]);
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
