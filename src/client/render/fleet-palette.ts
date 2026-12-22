import * as THREE from "three";
import { mergeSculptParts, paintPart } from "./chart-room/palette";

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
  glassDark: "#193347",
};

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
    this.parts.push(
      paintPart(geom, hexColor, x, y, z, sx, sy, sz, ry, rx, rz, aoStrength),
    );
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
    const merged = mergeSculptParts(this.parts);
    this.parts = [];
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
