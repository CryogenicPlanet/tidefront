import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type TeamId = 0 | 1 | -1;

export interface TeamPalette {
  name: string;
  /** Neutral team-tinted hull upper steel (carries value separation: light cool grey vs dark charcoal) */
  hullTop: string;
  /** Deck plate steel */
  deck: string;
  /** Dark waterline boot-top & underside */
  hullBoot: string;
  /** Faceted stealth superstructure main walls */
  superstructure: string;
  /** Restrained team accent (<22% top area): bow chevron, mast band, deck stripe */
  accent: string;
  /** High-visibility tactical mark hue (brightened cerulean vs crisp vermilion) */
  mark: string;
  /** Subtle sensor / bridge trim */
  trim: string;
  /** Darkened flight deck non-skid / tarmac */
  flightDeck: string;
}

/**
 * Disciplined modern maritime palette:
 * - Value separates teams cleanly even in monochrome/colorblind vision:
 *   Azure = light cool naval grey (#aab9c7) + brightened Cerulean accent (#38a3ff)
 *   Crimson = dark matte gunmetal charcoal (#363f4b) + crisp Vermilion accent (#f04f3a)
 *   Neutral = warm limestone-grey (#9ea4a8) + warm amber brass (#d9a94e)
 */
export const TEAMS: Record<TeamId, TeamPalette> = {
  0: {
    name: "Azure Commonwealth",
    hullTop: "#c2d1de",
    deck: "#9eb2c4",
    hullBoot: "#2b3e52",
    superstructure: "#dce5ed",
    accent: "#2fa0ff",
    mark: "#4cb5ff",
    trim: "#f0cc6e",
    flightDeck: "#485866",
  },
  1: {
    name: "Crimson Directorate",
    hullTop: "#5a6471",
    deck: "#414a57",
    hullBoot: "#1a2029",
    superstructure: "#5d6878",
    accent: "#f24c36",
    mark: "#ff5f47",
    trim: "#f5b052",
    flightDeck: "#28303a",
  },
  [-1]: {
    name: "Free Harbor",
    hullTop: "#949da6",
    deck: "#7f8992",
    hullBoot: "#343d45",
    superstructure: "#cfc8ba",
    accent: "#dfa94a",
    mark: "#edc46b",
    trim: "#f5da8e",
    flightDeck: "#4a525a",
  },
};

export const WORLD_COLORS = {
  sun: "#ffe4b5",
  skyZenith: "#4c95d6",
  skyHorizon: "#c4dfed",
  seaBounce: "#123854",

  // Unified island coastal & meadow palette
  cliffDark: "#3a454f",
  cliffMid: "#535f69",
  sandWet: "#c7b186",
  sandDry: "#e5d1a6",
  meadowBase: "#5c844c",
  meadowPads: ["#6f9758", "#6a9255", "#73995b", "#678f53"] as readonly string[],
  meadowBevel: "#49693d",
  mountainDark: "#4a5560",
  mountainMid: "#626e78",
  mountainPeak: "#87929b",
  pineDark: "#244c3b",
  pineMid: "#31644b",
  pineSun: "#477e56",

  // Slate & limestone settlements (zero terracotta, zero team-colored roofs!)
  limestone: "#ece3d0",
  limestoneWarm: "#dfd2b9",
  stoneQuay: "#c3b8a2",
  stonePier: "#8e887d",
  timber: "#74593e",
  slateRoofA: "#425464",
  slateRoofB: "#516576",
  slateRoofC: "#364654",
  glassDark: "#193347",
  tarmac: "#37424d",
  readyGold: "#f7cf54",
};

const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();

/**
 * Low-poly procedural mesh builder with crisp per-face flat normals
 * and subtle baked vertical ambient occlusion.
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
    aoStrength = 0.14,
  ) {
    const g = geom.index ? geom.toNonIndexed() : geom.clone();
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
      const shade = 1 - aoStrength * (1 - t) + Math.max(0, ny) * 0.05;
      colors[i * 3] = Math.min(1, _color.r * shade);
      colors[i * 3 + 1] = Math.min(1, _color.g * shade);
      colors[i * 3 + 2] = Math.min(1, _color.b * shade);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.parts.push(g);
    return this;
  }

  /** Add a pre-positioned lofted poly directly and dispose temp geometry */
  addLoft(
    bottomRing: [number, number][],
    topRing: [number, number][],
    yBottom: number,
    yTop: number,
    hexColor: string,
    aoStrength = 0.14,
    ox = 0,
    oz = 0,
    capBottom = false,
  ) {
    const g = makeLoftedPoly(bottomRing, topRing, yBottom, yTop, capBottom);
    this.add(g, hexColor, ox, 0, oz, 1, 1, 1, 0, 0, 0, aoStrength);
    g.dispose();
    return this;
  }

  /** Add a sloped trapezoidal/stealth frustum centered at (x, yBottom..yTop, z) */
  addFrustum(
    hexColor: string,
    x: number,
    yBottom: number,
    z: number,
    botW: number,
    botL: number,
    topW: number,
    topL: number,
    height: number,
    topOffsetZ = 0,
    aoStrength = 0.14,
  ) {
    const bw = botW * 0.5;
    const bl = botL * 0.5;
    const tw = topW * 0.5;
    const tl = topL * 0.5;
    const bot: [number, number][] = [
      [-bw, bl],
      [bw, bl],
      [bw, -bl],
      [-bw, -bl],
    ];
    const top: [number, number][] = [
      [-tw, tl + topOffsetZ],
      [tw, tl + topOffsetZ],
      [tw, -tl + topOffsetZ],
      [-tw, -tl + topOffsetZ],
    ];
    return this.addLoft(
      bot,
      top,
      yBottom,
      yBottom + height,
      hexColor,
      aoStrength,
      x,
      z,
      false,
    );
  }

  /** Add a chamfered 8-sided stealth deckhouse / citadel prism */
  addChamferFrustum(
    hexColor: string,
    x: number,
    yBottom: number,
    z: number,
    botW: number,
    botL: number,
    topW: number,
    topL: number,
    height: number,
    chamfer = 0.22,
    topOffsetZ = 0,
    aoStrength = 0.14,
  ) {
    const mk = (w: number, l: number, dz: number): [number, number][] => {
      const hw = w * 0.5;
      const hl = l * 0.5;
      const cw = hw * chamfer;
      const cl = hl * chamfer;
      return [
        [-(hw - cw), hl + dz],
        [hw - cw, hl + dz],
        [hw, hl - cl + dz],
        [hw, -(hl - cl) + dz],
        [hw - cw, -hl + dz],
        [-(hw - cw), -hl + dz],
        [-hw, -(hl - cl) + dz],
        [-hw, hl - cl + dz],
      ];
    };
    return this.addLoft(
      mk(botW, botL, 0),
      mk(topW, topL, topOffsetZ),
      yBottom,
      yBottom + height,
      hexColor,
      aoStrength,
      x,
      z,
      false,
    );
  }

  buildGeometry(): THREE.BufferGeometry {
    if (this.parts.length === 0) {
      throw new Error("SculptKit: no parts added");
    }
    const merged = mergeGeometries(this.parts, false);
    if (!merged) {
      throw new Error("SculptKit: mergeGeometries failed");
    }
    for (const p of this.parts) p.dispose();
    this.parts = [];
    merged.computeBoundingSphere();
    return merged;
  }
}

/**
 * Create a lofted polyhedron between two 2D rings in XZ (yBottom -> yTop).
 * Auto-orients winding for outward normals; supports concave polygons via earcut-free fan
 * for star-shaped rings, or strip walls + top triangulation.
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

  let area = 0;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = topRing[i];
    const [x1, z1] = topRing[(i + 1) % n];
    area += x0 * z1 - x1 * z0;
  }
  const ccw = area < 0;

  // Side walls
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

  // Top cap via THREE.ShapeUtils.triangulateShape (handles concave organic coastlines too!)
  const contour2D = topRing.map(([x, z]) => new THREE.Vector2(x, z));
  const tris = THREE.ShapeUtils.triangulateShape(contour2D, []);
  for (const [a, b, c] of tris) {
    const [ax, az] = topRing[a];
    const [bx, bz] = topRing[b];
    const [cx, cz] = topRing[c];
    // Ensure +Y normal: cross(B-A, C-A).y > 0 => (bz-az)*(cx-ax) - (bx-ax)*(cz-az) > 0
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    if (ny >= 0) {
      pushTri(ax, yTop, az, bx, yTop, bz, cx, yTop, cz);
    } else {
      pushTri(ax, yTop, az, cx, yTop, cz, bx, yTop, bz);
    }
  }

  if (capBottom) {
    const bot2D = bottomRing.map(([x, z]) => new THREE.Vector2(x, z));
    const btris = THREE.ShapeUtils.triangulateShape(bot2D, []);
    for (const [a, b, c] of btris) {
      const [ax, az] = bottomRing[a];
      const [bx, bz] = bottomRing[b];
      const [cx, cz] = bottomRing[c];
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      if (ny <= 0) {
        pushTri(ax, yBottom, az, bx, yBottom, bz, cx, yBottom, cz);
      } else {
        pushTri(ax, yBottom, az, cx, yBottom, cz, bx, yBottom, bz);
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
