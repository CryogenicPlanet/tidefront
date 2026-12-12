import * as THREE from "three";
import {
  SculptKit,
  TEAMS,
  WORLD_COLORS,
  makeLoftedPoly,
  type TeamId,
} from "./palette";

export interface IslandFootprint {
  x: number;
  z: number;
  rx: number;
  rz: number;
  rot: number;
  /** Optional lobes for organic coves & harbors */
  lobes?: { dx: number; dz: number; rx: number; rz: number }[];
  /** Harbor basin cut-out where water stays deep enough for piers */
  basin?: { dx: number; dz: number; r: number };
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL6 = new THREE.CylinderGeometry(1, 1, 1, 6);
const CYL8 = new THREE.CylinderGeometry(1, 1, 1, 8);
const CONE6 = new THREE.ConeGeometry(1, 1, 6);
const ROOF4 = new THREE.ConeGeometry(1, 1, 4);
const ICO = new THREE.IcosahedronGeometry(1, 0);

function mulberry32(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates an organic multi-lobe coastal ring in XZ around (0,0),
 * with optional harbor cove indent so ports sit in realistic sheltered bays.
 */
function organicRing(
  rx: number,
  rz: number,
  segments: number,
  seed: number,
  coveAngle?: number,
  coveDepth = 0.28,
): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const wobble =
      1 +
      0.09 * Math.sin(a * 3 + seed * 1.3) +
      0.06 * Math.cos(a * 5 - seed * 2.1) +
      0.03 * Math.sin(a * 7 + seed * 0.7);
    let r = wobble;
    if (coveAngle !== undefined) {
      let da = Math.atan2(Math.sin(a - coveAngle), Math.cos(a - coveAngle));
      const indent = Math.exp(-Math.pow(da / 0.58, 2));
      r *= 1 - coveDepth * indent;
    }
    pts.push([Math.cos(a) * rx * r, Math.sin(a) * rz * r]);
  }
  return pts;
}

function addTerraceLayer(
  kit: SculptKit,
  ring: [number, number][],
  yBot: number,
  yTop: number,
  topScale: number,
  color: string,
  ox = 0,
  oz = 0,
  ao = 0.18,
) {
  const top: [number, number][] = ring.map(([x, z]) => [x * topScale, z * topScale]);
  const g = makeLoftedPoly(ring, top, yBot, yTop);
  kit.add(g, color, ox, 0, oz, 1, 1, 1, 0, 0, 0, ao);
  g.dispose();
}

function addStylizedPine(
  kit: SculptKit,
  x: number,
  y: number,
  z: number,
  scale: number,
  rng: () => number,
) {
  kit.add(CYL6, WORLD_COLORS.timber, x, y + 0.10 * scale, z, 0.055 * scale, 0.22 * scale, 0.055 * scale);
  const c1 = rng() > 0.5 ? WORLD_COLORS.pineDark : WORLD_COLORS.pineMid;
  const c2 = rng() > 0.4 ? WORLD_COLORS.pineMid : WORLD_COLORS.pineSun;
  kit.add(CONE6, c1, x, y + 0.30 * scale, z, 0.24 * scale, 0.42 * scale, 0.24 * scale, rng() * 2);
  kit.add(CONE6, c2, x, y + 0.49 * scale, z, 0.17 * scale, 0.34 * scale, 0.17 * scale, rng() * 2);
}

function addCypress(
  kit: SculptKit,
  x: number,
  y: number,
  z: number,
  scale: number,
) {
  kit.add(CYL6, WORLD_COLORS.timber, x, y + 0.08 * scale, z, 0.04 * scale, 0.16 * scale, 0.04 * scale);
  kit.add(ICO, WORLD_COLORS.pineDark, x, y + 0.32 * scale, z, 0.12 * scale, 0.34 * scale, 0.12 * scale);
}

/**
 * Neutral limestone & weathered-slate coastal townhouse.
 * Deliberately avoids terracotta red so Crimson faction liveries never clash!
 */
function addTownhouse(
  kit: SculptKit,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  yaw: number,
  roofColor: string,
  flat = false,
  accentTrim?: string,
) {
  // Limestone body
  const wallCol = h > 0.42 ? WORLD_COLORS.limestone : WORLD_COLORS.limestoneWarm;
  kit.add(BOX, wallCol, x, y + h * 0.5, z, w, h, d, yaw, 0, 0, 0.20);
  // Subtle stone plinth base
  kit.add(BOX, WORLD_COLORS.stoneQuay, x, y + 0.04, z, w * 1.04, 0.08, d * 1.04, yaw);

  if (flat) {
    // Parapet coastal terrace roof
    kit.add(BOX, roofColor, x, y + h + 0.03, z, w * 1.06, 0.06, d * 1.06, yaw);
    if (accentTrim) {
      kit.add(BOX, accentTrim, x, y + h + 0.065, z, w * 0.72, 0.035, d * 0.72, yaw);
    }
  } else {
    // Crisp pitched slate roof with subtle overhang
    kit.add(
      ROOF4,
      roofColor,
      x,
      y + h + Math.min(w, d) * 0.28,
      z,
      w * 0.80,
      Math.min(w, d) * 0.56,
      d * 0.80,
      yaw + Math.PI / 4,
    );
  }

  // Dark recessed window bands on front & side
  const floors = Math.max(1, Math.floor(h / 0.22));
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  for (let f = 0; f < floors; f++) {
    const wy = y + 0.14 + f * 0.20;
    if (wy > y + h - 0.07) break;
    const fx = x + sin * (d * 0.505);
    const fz = z + cos * (d * 0.505);
    kit.add(BOX, WORLD_COLORS.glassDark, fx, wy, fz, w * 0.62, 0.065, 0.02, yaw, 0, 0, 0.04);
  }
}

/**
 * Iconic Harbor Lighthouse with spiral faction bands and warm glowing lantern dome.
 */
function addLighthouse(
  archKit: SculptKit,
  emissiveKit: SculptKit,
  x: number,
  y: number,
  z: number,
  team: TeamId,
  scale = 1,
) {
  const p = TEAMS[team];
  // Octagonal stone base
  archKit.add(CYL8, WORLD_COLORS.stoneQuay, x, y + 0.12 * scale, z, 0.24 * scale, 0.24 * scale, 0.24 * scale);
  // Alternating ivory & faction enamel bands
  const bands = [
    { h: 0.26, r: 0.18, col: WORLD_COLORS.limestone },
    { h: 0.22, r: 0.16, col: p.primary },
    { h: 0.22, r: 0.145, col: WORLD_COLORS.limestone },
    { h: 0.18, r: 0.13, col: p.primary },
  ];
  let cy = y + 0.24 * scale;
  for (const b of bands) {
    const bh = b.h * scale;
    archKit.add(CYL8, b.col, x, cy + bh * 0.5, z, b.r * scale, bh, b.r * scale);
    cy += bh;
  }
  // Gallery walkway
  archKit.add(CYL8, WORLD_COLORS.slateRoofC, x, cy + 0.04 * scale, z, 0.19 * scale, 0.07 * scale, 0.19 * scale);
  // Glowing golden lantern glass
  emissiveKit.add(CYL8, WORLD_COLORS.glassGlow, x, cy + 0.15 * scale, z, 0.115 * scale, 0.16 * scale, 0.115 * scale, 0, 0, 0, 0);
  // Brass cupola roof + finial
  archKit.add(CONE6, p.trim, x, cy + 0.30 * scale, z, 0.15 * scale, 0.18 * scale, 0.15 * scale);
}

/**
 * Shipyard Gantry Crane painted in bold faction enamel — instantly signals
 * both Port Level >= 2 AND Team Ownership at gameplay zoom without giant labels!
 */
function addShipyardCrane(
  kit: SculptKit,
  x: number,
  y: number,
  z: number,
  yaw: number,
  team: TeamId,
  scale = 1,
) {
  const p = TEAMS[team];
  const local = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, col: string, rx = 0, rz = 0) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const wx = x + lx * c + lz * s;
    const wz = z - lx * s + lz * c;
    kit.add(BOX, col, wx, y + ly * scale, wz, sx * scale, sy * scale, sz * scale, yaw, rx, rz);
  };
  // Four straddling gantry legs
  for (const sx of [-0.18, 0.18]) {
    for (const sz of [-0.16, 0.16]) {
      local(sx * scale, 0.36, sz * scale, 0.05, 0.72, 0.05, p.primary);
    }
  }
  // Cross portal beam & cab
  local(0, 0.70, 0, 0.44, 0.09, 0.40, p.primary);
  local(0, 0.84, -0.04, 0.24, 0.20, 0.28, p.secondary);
  local(0, 0.85, 0.10, 0.20, 0.09, 0.06, WORLD_COLORS.glassDark);
  // Angled lattice jib boom reaching over the harbor quay
  local(0, 1.06, 0.38, 0.10, 0.09, 1.08, p.primary, -0.34);
  // Counterweight & brass pulley hook
  local(0, 0.88, -0.30, 0.18, 0.14, 0.16, p.trim);
  local(0, 0.88, 0.78, 0.025, 0.52, 0.025, WORLD_COLORS.stoneDark);
  local(0, 0.62, 0.78, 0.10, 0.08, 0.10, p.trim);
}

/**
 * Builds a complete Fortified Harbor Island (Terrain + Architecture + Emissives)
 * plus returns its Footprint for the water bathymetry SDF.
 *
 * Level silhouettes:
 * - Lv 3 (Home Port): 3-tier island (~7.4x5.6), grand citadel clocktower, twin piers,
 *   curved stone breakwater with beacon, shipyard gantry crane, coastal airfield strip
 *   with arched hangar, lighthouse, clustered limestone/slate town & pine ridge.
 * - Lv 2 (Outpost): Medium island (~4.8x3.8), quay + pier, shipyard crane, lighthouse,
 *   harbor warehouse + compact limestone cluster.
 */
export function buildPortIsland(opts: {
  x: number;
  z: number;
  team: TeamId;
  level: 2 | 3;
  coveAngle: number; // Direction the harbor opens toward the strait
  seed: number;
}): {
  terrainGeom: THREE.BufferGeometry;
  archGeom: THREE.BufferGeometry;
  emissiveGeom: THREE.BufferGeometry;
  footprint: IslandFootprint;
} {
  const { x: ox, z: oz, team, level, coveAngle, seed } = opts;
  const rng = mulberry32(seed);
  const p = TEAMS[team];
  const terrainKit = new SculptKit();
  const archKit = new SculptKit();
  const emissiveKit = new SculptKit();

  const rx = level === 3 ? 3.55 : 2.35;
  const rz = level === 3 ? 2.75 : 1.95;

  // 1. Organic Terraced Island Base (Submerged shoal -> Basalt Cliff -> Sand -> Upland Meadow)
  const baseRing = organicRing(rx, rz, 26, seed, coveAngle, 0.30);
  // Dark basalt sea-cliff rising cleanly out of the water
  addTerraceLayer(terrainKit, baseRing, -0.35, 0.24, 0.94, WORLD_COLORS.cliffDark, ox, oz, 0.22);
  // Warm shell-sand coastal shelf
  const sandRing = baseRing.map(([px, pz]): [number, number] => [px * 0.94, pz * 0.94]);
  addTerraceLayer(terrainKit, sandRing, 0.23, 0.36, 0.94, WORLD_COLORS.sandLight, ox, oz, 0.10);
  // Lush Mediterranean/Coastal Meadow Terrace
  const meadowRing = baseRing.map(([px, pz]): [number, number] => [px * 0.87, pz * 0.87]);
  addTerraceLayer(terrainKit, meadowRing, 0.35, 0.52, 0.94, WORLD_COLORS.meadowA, ox, oz, 0.12);

  // Upper acropolis plateau cleanly tucked behind the lower waterfront town
  const backX = -Math.cos(coveAngle) * rx * 0.30;
  const backZ = -Math.sin(coveAngle) * rz * 0.28;
  const ridgeRing = organicRing(rx * 0.44, rz * 0.42, 18, seed + 17);
  addTerraceLayer(
    terrainKit,
    ridgeRing,
    0.50,
    level === 3 ? 0.92 : 0.78,
    0.90,
    WORLD_COLORS.stoneQuay,
    ox + backX,
    oz + backZ,
    0.16,
  );
  const upperGrass = ridgeRing.map(([px, pz]): [number, number] => [px * 0.88, pz * 0.88]);
  addTerraceLayer(
    terrainKit,
    upperGrass,
    level === 3 ? 0.91 : 0.77,
    level === 3 ? 1.00 : 0.85,
    0.95,
    WORLD_COLORS.meadowC,
    ox + backX,
    oz + backZ,
    0.08,
  );

  // Helper to place objects in harbor-aligned coordinates (local +Z points OUT of harbor cove)
  const harborYaw = Math.atan2(Math.cos(coveAngle), Math.sin(coveAngle));
  const cosH = Math.cos(coveAngle);
  const sinH = Math.sin(coveAngle);
  // Basis: fwd = (cosH, sinH), right = (-sinH, cosH)
  const toWorld = (fwd: number, right: number) => ({
    wx: ox + fwd * cosH - right * sinH,
    wz: oz + fwd * sinH + right * cosH,
  });

  // 2. Cut-Stone Harbor Quay, Timber/Steel Piers & Protective Breakwater Mole
  const quayFwd = level === 3 ? rx * 0.56 : rx * 0.50;
  const quayW = level === 3 ? 2.85 : 1.85;
  const quayD = level === 3 ? 1.15 : 0.88;
  const quayPos = toWorld(quayFwd, 0);
  archKit.add(
    BOX,
    WORLD_COLORS.stoneQuay,
    quayPos.wx,
    0.26,
    quayPos.wz,
    quayW,
    0.56,
    quayD,
    harborYaw,
  );
  // Crisp quay coping rim
  archKit.add(
    BOX,
    WORLD_COLORS.limestone,
    quayPos.wx,
    0.555,
    quayPos.wz,
    quayW * 1.02,
    0.05,
    quayD * 1.02,
    harborYaw,
  );

  // Twin/Triple Harbor Piers jutting into the sheltered basin
  const pierOffsets = level === 3 ? [-0.95, -0.10, 0.78] : [-0.46, 0.46];
  for (const rOff of pierOffsets) {
    const pLen = level === 3 ? 1.05 : 0.85;
    const pPos = toWorld(quayFwd + quayD * 0.5 + pLen * 0.45, rOff);
    archKit.add(BOX, WORLD_COLORS.timber, pPos.wx, 0.24, pPos.wz, 0.26, 0.14, pLen, harborYaw);
    // Pier pilings & brass mooring bollards
    for (const dStep of [0.15, 0.55, 0.90]) {
      const bPos = toWorld(quayFwd + quayD * 0.5 + pLen * dStep, rOff);
      archKit.add(CYL6, WORLD_COLORS.stoneDark, bPos.wx, 0.12, bPos.wz, 0.05, 0.28, 0.05);
      archKit.add(CYL6, p.trim, bPos.wx, 0.34, bPos.wz, 0.032, 0.07, 0.032);
    }
  }

  // Curved Stone Breakwater Arm shielding the harbor entrance + glowing harbor beacon!
  const bwRoot = toWorld(quayFwd + 0.35, level === 3 ? 1.65 : 1.08);
  archKit.add(
    BOX,
    WORLD_COLORS.cliffMid,
    bwRoot.wx,
    0.18,
    bwRoot.wz,
    0.42,
    0.46,
    level === 3 ? 1.65 : 1.15,
    harborYaw - 0.35,
  );
  const bwTip = toWorld(quayFwd + (level === 3 ? 1.15 : 0.85), level === 3 ? 1.32 : 0.84);
  archKit.add(CYL8, WORLD_COLORS.stoneQuay, bwTip.wx, 0.22, bwTip.wz, 0.28, 0.48, 0.28);
  archKit.add(CYL8, p.primary, bwTip.wx, 0.52, bwTip.wz, 0.16, 0.18, 0.16);
  emissiveKit.add(CYL8, p.emissive, bwTip.wx, 0.68, bwTip.wz, 0.11, 0.14, 0.11, 0, 0, 0, 0);

  // 3. Landmark Lighthouse on the Opposite Headland
  const lhPos = toWorld(quayFwd + 0.15, level === 3 ? -1.55 : -1.05);
  addLighthouse(archKit, emissiveKit, lhPos.wx, 0.44, lhPos.wz, team, level === 3 ? 1.25 : 0.95);

  // 4. Shipyard Gantry Crane (Bold Faction Silhouette Anchor!)
  const cranePos = toWorld(quayFwd + 0.12, level === 3 ? 0.55 : 0.22);
  addShipyardCrane(archKit, cranePos.wx, 0.56, cranePos.wz, harborYaw, team, level === 3 ? 1.15 : 0.88);

  // Waterfront Warehouses with vaulted slate roofs
  const whCount = level === 3 ? 2 : 1;
  for (let i = 0; i < whCount; i++) {
    const whPos = toWorld(quayFwd - 0.12, -0.68 + i * 0.72);
    addTownhouse(
      archKit,
      whPos.wx,
      0.55,
      whPos.wz,
      0.56,
      0.34,
      0.42,
      harborYaw,
      WORLD_COLORS.slateRoofB,
      false,
    );
  }

  // 5. Stepped Civic Citadel & Coastal Town Cluster (Limestone + Weathered Slate!)
  const roofs = [WORLD_COLORS.slateRoofA, WORLD_COLORS.slateRoofB, WORLD_COLORS.slateRoofC];

  if (level === 3) {
    // Grand Civic Citadel + Harbor Clocktower on the upper plateau
    const citPos = toWorld(-0.55, -0.12);
    addTownhouse(archKit, citPos.wx, 1.00, citPos.wz, 0.92, 0.68, 0.72, harborYaw, WORLD_COLORS.slateRoofA, true, p.primary);
    // Clocktower spire + faction pennant banner
    const twPos = toWorld(-0.75, -0.12);
    archKit.add(BOX, WORLD_COLORS.limestone, twPos.wx, 1.88, twPos.wz, 0.34, 0.84, 0.34, harborYaw);
    archKit.add(BOX, p.primary, twPos.wx, 2.26, twPos.wz, 0.36, 0.14, 0.36, harborYaw);
    emissiveKit.add(BOX, WORLD_COLORS.glassGlow, twPos.wx, 2.04, twPos.wz, 0.36, 0.12, 0.18, harborYaw, 0, 0, 0);
    archKit.add(ROOF4, WORLD_COLORS.slateRoofC, twPos.wx, 2.52, twPos.wz, 0.30, 0.38, 0.30, harborYaw + Math.PI / 4);
    // Tall flagpole with bold faction banner
    archKit.add(CYL6, WORLD_COLORS.stoneDark, twPos.wx, 2.86, twPos.wz, 0.025, 0.56, 0.025);
    const flagPos = toWorld(-0.75, 0.06);
    archKit.add(BOX, p.primary, flagPos.wx, 3.00, flagPos.wz, 0.36, 0.20, 0.04, harborYaw);

    // Coastal Airfield Runway Strip + Arched Hangar on the West/Back Flank (Specialty visual!)
    const afPos = toWorld(-0.45, 1.48);
    archKit.add(BOX, WORLD_COLORS.tarmac, afPos.wx, 0.54, afPos.wz, 0.62, 0.06, 1.95, harborYaw + 0.18);
    for (let d = -2; d <= 2; d++) {
      const strip = toWorld(-0.45 + d * 0.34, 1.48 + d * 0.06);
      archKit.add(BOX, WORLD_COLORS.limestone, strip.wx, 0.58, strip.wz, 0.05, 0.015, 0.18, harborYaw + 0.18);
    }
    const hangPos = toWorld(-1.15, 1.02);
    archKit.add(CYL8, WORLD_COLORS.slateRoofB, hangPos.wx, 0.68, hangPos.wz, 0.32, 0.54, 0.32, harborYaw + 0.18, Math.PI / 2);
    archKit.add(BOX, p.primary, hangPos.wx, 0.85, hangPos.wz, 0.10, 0.10, 0.52, harborYaw + 0.18);

    // Clustered terraced limestone townhouses framing a central waterfront plaza
    // Carefully separated between lower waterfront terrace (y=0.51) and upper acropolis (y=0.99)
    const townLots: [number, number, number, number, number, boolean, boolean][] = [
      // [fwd, right, w, h, d, flat, onUpper]
      [0.72, -0.92, 0.44, 0.42, 0.38, false, false],
      [0.36, -1.32, 0.38, 0.34, 0.36, false, false],
      [0.42, -0.52, 0.46, 0.44, 0.40, true, false],
      [0.64, 0.14, 0.42, 0.38, 0.36, false, false],
      [0.34, 0.72, 0.46, 0.42, 0.38, true, false],
      [0.92, -0.22, 0.38, 0.30, 0.34, false, false],
      // Upper acropolis citadel flanking villas
      [-0.58, -0.78, 0.44, 0.44, 0.38, false, true],
      [-0.42, 0.46, 0.44, 0.40, 0.38, false, true],
      [-1.08, -0.62, 0.42, 0.36, 0.36, false, true],
      [-1.18, 0.18, 0.46, 0.42, 0.38, true, true],
      [-0.86, 0.56, 0.38, 0.34, 0.34, false, true],
    ];
    for (let i = 0; i < townLots.length; i++) {
      const [lf, lr, w, h, d, flat, onUpper] = townLots[i];
      const pos = toWorld(lf, lr);
      const baseY = onUpper ? 0.99 : 0.51;
      addTownhouse(
        archKit,
        pos.wx,
        baseY,
        pos.wz,
        w,
        h,
        d,
        harborYaw + (rng() - 0.5) * 0.22,
        roofs[i % roofs.length],
        flat,
        i % 4 === 0 ? p.primary : undefined,
      );
    }

    // Warm harbor quay lanterns & dockside cargo crates for close-up life!
    for (const rOff of [-1.22, -0.45, 0.35, 1.15]) {
      const lp = toWorld(quayFwd + quayD * 0.42, rOff);
      archKit.add(CYL6, WORLD_COLORS.stoneDark, lp.wx, 0.70, lp.wz, 0.022, 0.26, 0.022);
      emissiveKit.add(ICO, WORLD_COLORS.glassGlow, lp.wx, 0.85, lp.wz, 0.048, 0.048, 0.048, 0, 0, 0, 0);
    }
    const cratePos = toWorld(quayFwd + 0.16, -0.30);
    archKit.add(BOX, p.trim, cratePos.wx, 0.63, cratePos.wz, 0.18, 0.13, 0.14, harborYaw + 0.2);
    archKit.add(BOX, p.primary, cratePos.wx + 0.16, 0.62, cratePos.wz - 0.08, 0.15, 0.11, 0.15, harborYaw - 0.1);

    // Waterfront plaza paving & turquoise fountain
    const plzPos = toWorld(0.68, -0.42);
    archKit.add(CYL8, WORLD_COLORS.limestoneWarm, plzPos.wx, 0.525, plzPos.wz, 0.42, 0.04, 0.42);
    archKit.add(CYL8, "#4ec4cc", plzPos.wx, 0.56, plzPos.wz, 0.17, 0.05, 0.17);
  } else {
    // Level 2 Outpost: Compact harbor hall + 5 coastal houses
    const hallPos = toWorld(-0.28, -0.05);
    addTownhouse(archKit, hallPos.wx, 0.84, hallPos.wz, 0.68, 0.54, 0.54, harborYaw, WORLD_COLORS.slateRoofA, true, p.primary);
    archKit.add(CYL6, WORLD_COLORS.stoneDark, hallPos.wx, 1.64, hallPos.wz, 0.022, 0.52, 0.022);
    const fPos = toWorld(-0.28, 0.12);
    archKit.add(BOX, p.primary, fPos.wx, 1.78, fPos.wz, 0.30, 0.16, 0.035, harborYaw);

    const smallLots: [number, number, number, number, number, boolean][] = [
      [0.36, -0.58, 0.38, 0.34, 0.34, false],
      [0.24, 0.48, 0.36, 0.32, 0.34, false],
      [-0.18, -0.68, 0.36, 0.36, 0.32, true],
      [-0.62, 0.25, 0.40, 0.34, 0.34, false],
      [-0.55, -0.35, 0.36, 0.30, 0.32, false],
    ];
    for (let i = 0; i < smallLots.length; i++) {
      const [lf, lr, w, h, d, flat] = smallLots[i];
      const pos = toWorld(lf, lr);
      const baseY = lf < -0.1 ? 0.84 : 0.50;
      addTownhouse(archKit, pos.wx, baseY, pos.wz, w, h, d, harborYaw + (rng() - 0.5) * 0.2, roofs[i % roofs.length], flat);
    }
  }

  // 6. Clustered Coastal Pines & Cypresses along the windward ridge & coves
  const treeCount = level === 3 ? 28 : 16;
  for (let i = 0; i < treeCount; i++) {
    // Concentrate foliage on the leeward/back crescent away from the harbor
    const angle = coveAngle + Math.PI + (rng() - 0.5) * 2.5;
    const radial = 0.56 + rng() * 0.25;
    const tx = ox + Math.cos(angle) * rx * radial;
    const tz = oz + Math.sin(angle) * rz * radial;
    // Check if on upper ridge or lower meadow
    const dRidge = Math.hypot((tx - (ox + backX)) / (rx * 0.48), (tz - (oz + backZ)) / (rz * 0.46));
    const ty = dRidge < 0.92 ? (level === 3 ? 1.00 : 0.84) : 0.50;
    const sc = 0.80 + rng() * 0.55;
    if (rng() > 0.25) {
      addStylizedPine(terrainKit, tx, ty, tz, sc, rng);
    } else {
      addCypress(terrainKit, tx, ty, tz, sc);
    }
  }

  // Coastal basalt rock clusters around headlands
  for (let i = 0; i < 9; i++) {
    const a = coveAngle + Math.PI * 0.42 + rng() * Math.PI * 1.16;
    const dist = 0.92 + rng() * 0.14;
    const rxp = ox + Math.cos(a) * rx * dist;
    const rzp = oz + Math.sin(a) * rz * dist;
    const s = 0.20 + rng() * 0.24;
    terrainKit.add(ICO, WORLD_COLORS.cliffDark, rxp, 0.12, rzp, s * 1.3, s * 0.8, s, rng() * 3);
  }

  return {
    terrainGeom: terrainKit.buildGeometry(),
    archGeom: archKit.buildGeometry(),
    emissiveGeom: emissiveKit.buildGeometry(),
    footprint: {
      x: ox,
      z: oz,
      rx,
      rz,
      rot: 0,
      basin: {
        dx: cosH * rx * 0.72,
        dz: sinH * rz * 0.72,
        r: level === 3 ? 1.45 : 1.05,
      },
    },
  };
}

/**
 * Builds smaller decorative basalt/pine sea-stacks and islets to frame straits
 * and create rich visual rhythm across the pelagic ocean.
 */
export function buildNaturalIslet(opts: {
  x: number;
  z: number;
  rx: number;
  rz: number;
  hasPeak?: boolean;
  seed: number;
}): {
  terrainGeom: THREE.BufferGeometry;
  footprint: IslandFootprint;
} {
  const { x: ox, z: oz, rx, rz, hasPeak = false, seed } = opts;
  const rng = mulberry32(seed);
  const kit = new SculptKit();

  const ring = organicRing(rx, rz, 16, seed);
  addTerraceLayer(kit, ring, -0.32, 0.20, 0.92, WORLD_COLORS.cliffDark, ox, oz, 0.22);
  addTerraceLayer(
    kit,
    ring.map(([px, pz]): [number, number] => [px * 0.91, pz * 0.91]),
    0.19,
    0.31,
    0.92,
    WORLD_COLORS.sandLight,
    ox,
    oz,
    0.10,
  );
  addTerraceLayer(
    kit,
    ring.map(([px, pz]): [number, number] => [px * 0.82, pz * 0.82]),
    0.30,
    0.44,
    0.92,
    WORLD_COLORS.meadowB,
    ox,
    oz,
    0.12,
  );

  if (hasPeak) {
    const ph = 1.15 + rng() * 0.75;
    kit.add(CONE6, WORLD_COLORS.cliffMid, ox, 0.42 + ph * 0.5, oz, rx * 0.52, ph, rz * 0.52, rng() * 3);
    kit.add(CONE6, WORLD_COLORS.cliffDark, ox + rx * 0.22, 0.42 + ph * 0.32, oz - rz * 0.14, rx * 0.34, ph * 0.65, rz * 0.34, rng() * 3);
  }

  const trees = Math.max(3, Math.floor(rx * rz * 3.5));
  for (let i = 0; i < trees; i++) {
    const a = rng() * Math.PI * 2;
    const d = (hasPeak ? 0.38 : 0.12) + rng() * 0.38;
    addStylizedPine(kit, ox + Math.cos(a) * rx * d, 0.43, oz + Math.sin(a) * rz * d, 0.72 + rng() * 0.55, rng);
  }

  return {
    terrainGeom: kit.buildGeometry(),
    footprint: { x: ox, z: oz, rx, rz, rot: 0 },
  };
}
