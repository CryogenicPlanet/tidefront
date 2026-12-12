import * as THREE from "three";
import {
  SculptKit,
  TEAMS,
  WORLD_COLORS,
  makeLoftedPoly,
  scaleRing,
  type TeamId,
} from "./fleet-palette";

export type UnitKind =
  "carrier" | "cruiser" | "destroyer" | "submarine" | "armor" | "fighter";

export type LodTier = 0 | 2;

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL6 = new THREE.CylinderGeometry(1, 1, 1, 6);
const CYL8 = new THREE.CylinderGeometry(1, 1, 1, 8);

/**
 * Modern sleek stealth tumblehome hull planform (bow points +Z, stern -Z).
 * Narrow raked clipper bow, faceted side chine, clean transom stern.
 */
const CRUISER_WATERLINE: [number, number][] = [
  [0, 0.56],
  [0.1, 0.34],
  [0.165, 0.08],
  [0.165, -0.34],
  [0.125, -0.52],
  [-0.125, -0.52],
  [-0.165, -0.34],
  [-0.165, 0.08],
  [-0.1, 0.34],
];

const CRUISER_DECK: [number, number][] = [
  [0, 0.6], // Raked clipper bow projects forward
  [0.085, 0.34],
  [0.145, 0.08], // Tumblehome inward slope for stealth radar cross-section
  [0.145, -0.34],
  [0.115, -0.5],
  [-0.115, -0.5],
  [-0.145, -0.34],
  [-0.145, 0.08],
  [-0.085, 0.34],
];

const DESTROYER_WATERLINE: [number, number][] = [
  [0, 0.45],
  [0.085, 0.24],
  [0.132, 0.02],
  [0.126, -0.32],
  [0.095, -0.44],
  [-0.095, -0.44],
  [-0.126, -0.32],
  [-0.132, 0.02],
  [-0.085, 0.24],
];

const DESTROYER_DECK: [number, number][] = [
  [0, 0.48],
  [0.072, 0.24],
  [0.115, 0.02],
  [0.11, -0.32],
  [0.086, -0.42],
  [-0.086, -0.42],
  [-0.11, -0.32],
  [-0.115, 0.02],
  [-0.072, 0.24],
];

const CARRIER_HULL_BOT: [number, number][] = [
  [0, 0.6],
  [0.17, 0.38],
  [0.21, 0.05],
  [0.21, -0.44],
  [0.16, -0.6],
  [-0.16, -0.6],
  [-0.21, -0.44],
  [-0.21, 0.05],
  [-0.17, 0.38],
];

/** Modern angled flat-top carrier flight deck (asymmetric port-angled landing sponson!) */
const CARRIER_DECK_RING: [number, number][] = [
  [-0.14, 0.65],
  [0.14, 0.65],
  [0.19, 0.34],
  [0.26, 0.14],
  [0.26, -0.48],
  [0.19, -0.63],
  [-0.17, -0.63],
  [-0.29, -0.22], // Angled landing deck overhang on port side
  [-0.29, 0.16],
  [-0.19, 0.38],
];

const SUB_HULL_BOT: [number, number][] = [
  [0, 0.44],
  [0.078, 0.32],
  [0.098, 0.08],
  [0.088, -0.22],
  [0.032, -0.44],
  [-0.032, -0.44],
  [-0.088, -0.22],
  [-0.098, 0.08],
  [-0.078, 0.32],
];

const SUB_HULL_TOP: [number, number][] = [
  [0, 0.42],
  [0.062, 0.3],
  [0.078, 0.08],
  [0.068, -0.2],
  [0.02, -0.42],
  [-0.02, -0.42],
  [-0.068, -0.2],
  [-0.078, 0.08],
  [-0.062, 0.3],
];

/** Swept stealth diamond-delta fighter wing planform */
const FIGHTER_WING: [number, number][] = [
  [0, 0.35],
  [0.06, 0.12],
  [0.37, -0.08],
  [0.34, -0.19],
  [0.1, -0.16],
  [0.17, -0.32],
  [0.09, -0.35],
  [0, -0.24],
  [-0.09, -0.35],
  [-0.17, -0.32],
  [-0.1, -0.16],
  [-0.34, -0.19],
  [-0.37, -0.08],
  [-0.06, 0.12],
];

export function buildVesselGeometry(
  kind: UnitKind,
  teamId: TeamId,
  lod: LodTier = 0,
): THREE.BufferGeometry {
  const t = TEAMS[teamId];
  const kit = new SculptKit();
  const isStrat = lod === 2;
  const beamBoost = isStrat ? 1.2 : 1.08;

  if (kind === "carrier") {
    const bot = scaleRing(CARRIER_HULL_BOT, beamBoost, 1.04);
    const mid = scaleRing(CARRIER_HULL_BOT, 1.06 * beamBoost, 1.07);
    const deck = scaleRing(CARRIER_DECK_RING, beamBoost, 1.04);

    // Boot-top + flared stealth hull
    kit.addLoft(bot, mid, -0.04, 0.07, t.hullBoot, 0.18);
    kit.addLoft(mid, deck, 0.07, 0.165, t.hullTop, 0.14);
    // Dark non-skid flight deck surface
    kit.addLoft(
      scaleRing(deck, 0.96, 0.97),
      scaleRing(deck, 0.95, 0.96),
      0.165,
      0.182,
      t.flightDeck,
      0.08,
    );

    // Crisp painted angled runway centerline & catapult tracks (high contrast without enamel flooding!)
    const lineCol = teamId === 0 ? "#dde7ef" : "#cfd6de";
    for (let i = 0; i < 4; i++) {
      kit.add(
        BOX,
        lineCol,
        -0.055 - i * 0.018,
        0.186,
        -0.34 + i * 0.23,
        0.018,
        0.006,
        0.11,
        -0.11,
        0,
        0,
        0.02,
      );
    }
    // Restrained team deck accent: narrow bow flight-line chevron + stern transom stripe (<14% top area)
    kit.add(
      BOX,
      t.accent,
      0.0,
      0.187,
      0.56,
      0.22 * beamBoost,
      0.008,
      0.07,
      0,
      0,
      0,
      0.03,
    );
    kit.add(
      BOX,
      t.accent,
      0.01,
      0.187,
      -0.57,
      0.28 * beamBoost,
      0.008,
      0.055,
      0,
      0,
      0,
      0.03,
    );

    // Offset starboard faceted stealth island (signature carrier profile!)
    const ix = 0.175 * beamBoost;
    const iz = -0.1;
    kit.addChamferFrustum(
      t.superstructure,
      ix,
      0.18,
      iz,
      0.11,
      0.3,
      0.082,
      0.22,
      0.14,
      0.22,
      -0.01,
    );
    // Dark angled bridge windows
    kit.add(
      BOX,
      WORLD_COLORS.glassDark,
      ix,
      0.285,
      iz + 0.095,
      0.072,
      0.032,
      0.03,
      0,
      0,
      0,
      0.05,
    );
    // Integrated stealth pyramidal mast + restrained team collar
    kit.addFrustum(
      t.hullTop,
      ix,
      0.32,
      iz - 0.02,
      0.064,
      0.11,
      0.03,
      0.055,
      0.12,
      -0.01,
    );
    kit.add(
      BOX,
      t.accent,
      ix,
      0.4,
      iz - 0.025,
      0.044,
      0.035,
      0.068,
      0,
      0,
      0,
      0.04,
    );
    if (!isStrat) {
      kit.add(BOX, t.trim, ix, 0.48, iz - 0.03, 0.012, 0.09, 0.012);
    }
  } else if (kind === "cruiser") {
    const bot = scaleRing(CRUISER_WATERLINE, beamBoost, 1.07);
    const deck = scaleRing(CRUISER_DECK, beamBoost, 1.07);
    const innerDeck = scaleRing(deck, 0.84, 0.9);

    // Sleek low-freeboard tumblehome stealth hull
    kit.addLoft(scaleRing(bot, 0.92, 0.98), bot, -0.04, 0.04, t.hullBoot, 0.18);
    kit.addLoft(bot, deck, 0.04, 0.125, t.hullTop, 0.14);
    kit.addLoft(innerDeck, innerDeck, 0.125, 0.138, t.deck, 0.08);

    // Foredeck VLS cell grid (distinct modern naval cruiser cue!)
    kit.add(
      BOX,
      t.hullBoot,
      0,
      0.144,
      0.29,
      0.115 * beamBoost,
      0.016,
      0.15,
      0,
      0,
      0,
      0.1,
    );
    if (!isStrat) {
      for (let r = 0; r < 3; r++) {
        kit.add(
          BOX,
          t.superstructure,
          -0.026,
          0.154,
          0.24 + r * 0.048,
          0.036,
          0.008,
          0.032,
          0,
          0,
          0,
          0.04,
        );
        kit.add(
          BOX,
          t.superstructure,
          0.026,
          0.154,
          0.24 + r * 0.048,
          0.036,
          0.008,
          0.032,
          0,
          0,
          0,
          0.04,
        );
      }
    }

    // Single faceted forward stealth railgun turret
    kit.addFrustum(
      t.superstructure,
      0,
      0.136,
      0.43,
      0.075,
      0.085,
      0.045,
      0.055,
      0.046,
      -0.008,
    );
    kit.add(
      BOX,
      t.hullBoot,
      0,
      0.165,
      0.5,
      0.015,
      0.014,
      0.1,
      0,
      -0.06,
      0,
      0.08,
    );

    // Prominent CENTRAL TWIN-TIER pyramidal stealth citadel (distinguishes Cruiser from Destroyer!)
    kit.addChamferFrustum(
      t.superstructure,
      0,
      0.134,
      0.02,
      0.21 * beamBoost,
      0.36,
      0.16 * beamBoost,
      0.27,
      0.11,
      0.24,
      -0.01,
    );
    kit.add(
      BOX,
      WORLD_COLORS.glassDark,
      0,
      0.218,
      0.145,
      0.115 * beamBoost,
      0.024,
      0.03,
      0,
      0,
      0,
      0.05,
    );

    // Tall integrated forward sensor mast + secondary aft exhaust stealth block
    kit.addFrustum(
      t.superstructure,
      0,
      0.244,
      0.04,
      0.105 * beamBoost,
      0.13,
      0.042 * beamBoost,
      0.055,
      0.16,
      -0.015,
    );
    kit.addFrustum(
      t.hullTop,
      0,
      0.244,
      -0.1,
      0.11 * beamBoost,
      0.12,
      0.068 * beamBoost,
      0.08,
      0.085,
      -0.01,
    );

    // Restrained team accents: mast sensor collar + narrow bow stripe + aft helipad trim (<18% top area)
    kit.add(
      BOX,
      t.accent,
      0,
      0.345,
      0.03,
      0.072 * beamBoost,
      0.038,
      0.088,
      0,
      0,
      0,
      0.03,
    );
    kit.add(
      BOX,
      t.accent,
      0,
      0.14,
      0.525,
      0.065 * beamBoost,
      0.01,
      0.055,
      0,
      0,
      0,
      0.03,
    );
    kit.add(
      BOX,
      t.accent,
      0,
      0.14,
      -0.455,
      0.18 * beamBoost,
      0.01,
      0.052,
      0,
      0,
      0,
      0.03,
    );

    // Aft helipad deck plate + subtle landing circle
    kit.add(
      BOX,
      t.flightDeck,
      0,
      0.14,
      -0.32,
      0.185 * beamBoost,
      0.008,
      0.2,
      0,
      0,
      0,
      0.05,
    );
    if (!isStrat) {
      kit.add(
        CYL8,
        "#cfd8e0",
        0,
        0.146,
        -0.32,
        0.062,
        0.005,
        0.062,
        0,
        0,
        0,
        0.02,
      );
      kit.add(
        CYL8,
        t.flightDeck,
        0,
        0.148,
        -0.32,
        0.046,
        0.006,
        0.046,
        0,
        0,
        0,
        0.02,
      );
      kit.add(BOX, t.trim, 0, 0.435, 0.025, 0.012, 0.075, 0.012);
    }
  } else if (kind === "destroyer") {
    // Lean, compact agile monohull (dropped trimaran outriggers!)
    const bot = scaleRing(DESTROYER_WATERLINE, beamBoost, 1.0);
    const deck = scaleRing(DESTROYER_DECK, beamBoost, 1.0);
    const innerDeck = scaleRing(deck, 0.84, 0.9);

    kit.addLoft(
      scaleRing(bot, 0.92, 0.98),
      bot,
      -0.035,
      0.035,
      t.hullBoot,
      0.18,
    );
    kit.addLoft(bot, deck, 0.035, 0.105, t.hullTop, 0.14);
    kit.addLoft(innerDeck, innerDeck, 0.105, 0.116, t.deck, 0.08);

    // Compact forward gun mount
    kit.addFrustum(
      t.superstructure,
      0,
      0.114,
      0.3,
      0.058,
      0.066,
      0.036,
      0.042,
      0.036,
    );
    kit.add(BOX, t.hullBoot, 0, 0.136, 0.355, 0.012, 0.011, 0.08, 0, -0.05, 0);

    // Single FORWARD-SHIFTED compact sloped stealth pyramid bridge (clean contrast to Cruiser's heavy twin citadel!)
    kit.addChamferFrustum(
      t.superstructure,
      0,
      0.112,
      0.06,
      0.165 * beamBoost,
      0.24,
      0.115 * beamBoost,
      0.16,
      0.095,
      0.24,
      -0.02,
    );
    kit.add(
      BOX,
      WORLD_COLORS.glassDark,
      0,
      0.182,
      0.145,
      0.088 * beamBoost,
      0.02,
      0.024,
    );

    // Sleek raked single stealth mast
    kit.addFrustum(
      t.hullTop,
      0,
      0.207,
      0.04,
      0.072 * beamBoost,
      0.095,
      0.028 * beamBoost,
      0.042,
      0.125,
      -0.025,
    );
    // Restrained team accents: mast cap + narrow mid-aft collar band (<18% top area)
    kit.add(
      BOX,
      t.accent,
      0,
      0.285,
      0.025,
      0.056 * beamBoost,
      0.032,
      0.066,
      0,
      0,
      0,
      0.03,
    );
    kit.add(
      BOX,
      t.accent,
      0,
      0.12,
      -0.22,
      0.165 * beamBoost,
      0.012,
      0.075,
      0,
      0,
      0,
      0.03,
    );

    // Low stern sonar/torpedo deck bay
    kit.addFrustum(
      t.hullTop,
      0,
      0.112,
      -0.32,
      0.13 * beamBoost,
      0.12,
      0.1 * beamBoost,
      0.09,
      0.032,
    );
  } else if (kind === "submarine") {
    // Low dark semi-submerged stealth hydro-sliver (dropped brass halo ring!)
    const subHullDark = teamId === 0 ? "#3f5366" : "#222933";
    const subDeck = teamId === 0 ? "#5a7185" : "#2e3642";
    const bot = scaleRing(SUB_HULL_BOT, beamBoost, 1.0);
    const top = scaleRing(SUB_HULL_TOP, beamBoost, 1.0);

    kit.addLoft(bot, top, -0.03, 0.062, subHullDark, 0.18);
    kit.addLoft(
      scaleRing(top, 0.72, 0.82),
      scaleRing(top, 0.62, 0.78),
      0.062,
      0.08,
      subDeck,
      0.1,
    );

    // Single raked stealth sail (conning tower) set slightly forward of midships
    kit.addFrustum(
      subHullDark,
      0,
      0.075,
      0.07,
      0.074 * beamBoost,
      0.2,
      0.054 * beamBoost,
      0.145,
      0.115,
      -0.02,
    );
    // Crisp restrained team identification band on sail top + tiny bow sonar chevron
    kit.add(
      BOX,
      t.accent,
      0,
      0.186,
      0.055,
      0.064 * beamBoost,
      0.032,
      0.115,
      0,
      0,
      0,
      0.02,
    );
    kit.add(
      BOX,
      t.accent,
      0,
      0.084,
      0.3,
      0.052 * beamBoost,
      0.012,
      0.07,
      0,
      0,
      0,
      0.02,
    );

    // Subtle hydroplane diving fins on sail + X-tail rudder
    if (!isStrat) {
      kit.add(BOX, subDeck, 0, 0.125, 0.09, 0.15 * beamBoost, 0.012, 0.036);
      kit.add(BOX, t.trim, 0, 0.215, 0.04, 0.01, 0.055, 0.01);
    }
    kit.add(BOX, subHullDark, 0, 0.065, -0.39, 0.018, 0.078, 0.062);
    kit.add(BOX, subHullDark, 0, 0.045, -0.39, 0.13 * beamBoost, 0.015, 0.048);
  } else if (kind === "armor") {
    // Sleek modern low-profile stealth MBT (land hex unit!)
    const s = isStrat ? 1.28 : 1.16;
    // Armored side track sponsons
    kit.add(
      BOX,
      t.hullBoot,
      -0.17 * s,
      0.055,
      0,
      0.095 * s,
      0.11,
      0.56 * s,
      0,
      0,
      0,
      0.18,
    );
    kit.add(
      BOX,
      t.hullBoot,
      0.17 * s,
      0.055,
      0,
      0.095 * s,
      0.11,
      0.56 * s,
      0,
      0,
      0,
      0.18,
    );
    // Sloped polygonal stealth chassis
    kit.addChamferFrustum(
      t.hullTop,
      0,
      0.04,
      0,
      0.36 * s,
      0.56 * s,
      0.3 * s,
      0.44 * s,
      0.095,
      0.2,
      -0.02,
    );
    // Faceted low-profile turret
    kit.addChamferFrustum(
      t.superstructure,
      0,
      0.132,
      -0.02,
      0.26 * s,
      0.3 * s,
      0.2 * s,
      0.22 * s,
      0.088,
      0.26,
      -0.02,
    );
    // Long forward railgun / main cannon barrel
    kit.add(
      BOX,
      t.hullBoot,
      0,
      0.176,
      0.24 * s,
      0.034 * s,
      0.03,
      0.34 * s,
      0,
      0,
      0,
      0.08,
    );
    // Restrained team accent on turret bustle + forward glacis chevron
    kit.add(
      BOX,
      t.accent,
      0,
      0.222,
      -0.09 * s,
      0.18 * s,
      0.016,
      0.075 * s,
      0,
      0,
      0,
      0.03,
    );
    kit.add(
      BOX,
      t.accent,
      0,
      0.138,
      0.2 * s,
      0.16 * s,
      0.012,
      0.045 * s,
      0,
      0,
      0,
      0.03,
    );
  } else {
    // Fighter: modern swept diamond-delta stealth jet (scaled generously for 30px clarity!)
    const s = isStrat ? 1.38 : 1.24;
    const wing = scaleRing(FIGHTER_WING, s, s);
    kit.addLoft(
      scaleRing(wing, 0.96, 0.96),
      scaleRing(wing, 0.9, 0.92),
      0.0,
      0.032,
      t.hullTop,
      0.08,
    );
    // Center fuselage chine spine
    kit.addFrustum(
      t.superstructure,
      0,
      0.026,
      0.02,
      0.11 * s,
      0.5 * s,
      0.06 * s,
      0.34 * s,
      0.052,
      0.02,
    );
    // Dark tinted canopy
    kit.addFrustum(
      WORLD_COLORS.glassDark,
      0,
      0.068,
      0.12 * s,
      0.055 * s,
      0.14 * s,
      0.028 * s,
      0.08 * s,
      0.036,
    );
    // Canted twin stealth V-tails
    kit.add(
      BOX,
      t.hullTop,
      -0.075 * s,
      0.072,
      -0.22 * s,
      0.018,
      0.085,
      0.12 * s,
      0,
      0,
      0.34,
    );
    kit.add(
      BOX,
      t.hullTop,
      0.075 * s,
      0.072,
      -0.22 * s,
      0.018,
      0.085,
      0.12 * s,
      0,
      0,
      -0.34,
    );
    // Crisp high-visibility team wingtip + fuselage dorsal stripes (so Azure fighters pop over sapphire!)
    kit.add(
      BOX,
      t.accent,
      -0.27 * s,
      0.035,
      -0.11 * s,
      0.11 * s,
      0.014,
      0.085 * s,
      0.35,
      0,
      0,
      0.03,
    );
    kit.add(
      BOX,
      t.accent,
      0.27 * s,
      0.035,
      -0.11 * s,
      0.11 * s,
      0.014,
      0.085 * s,
      -0.35,
      0,
      0,
      0.03,
    );
    kit.add(
      BOX,
      t.accent,
      0,
      0.08,
      -0.1 * s,
      0.055 * s,
      0.014,
      0.14 * s,
      0,
      0,
      0,
      0.03,
    );
  }

  return kit.buildGeometry();
}
