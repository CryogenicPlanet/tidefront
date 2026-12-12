import * as THREE from "three";
import {
  SculptKit,
  TEAMS,
  WORLD_COLORS,
  makeLoftedPoly,
  scaleRing,
  type TeamId,
} from "./palette";

export type VesselKind =
  | "carrier"
  | "cruiser"
  | "destroyer"
  | "submarine"
  | "transport"
  | "fighter";

export type LodLevel = 0 | 1 | 2;

// Shared primitives (disposed never; reused during generation)
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL6 = new THREE.CylinderGeometry(1, 1, 1, 6);
const CYL8 = new THREE.CylinderGeometry(1, 1, 1, 8);
const CYL10 = new THREE.CylinderGeometry(1, 1, 1, 10);
const OCT = new THREE.OctahedronGeometry(1, 0);
const TORUS_HALO = new THREE.TorusGeometry(1, 0.14, 5, 12);

// Base naval hull rings (bow points +Z, stern -Z)
const SLEEK_HULL: [number, number][] = [
  [0, 0.54],
  [0.26, 0.34],
  [0.44, 0.08],
  [0.45, -0.32],
  [0.32, -0.5],
  [-0.32, -0.5],
  [-0.45, -0.32],
  [-0.44, 0.08],
  [-0.26, 0.34],
];

const SHARP_DART: [number, number][] = [
  [0, 0.58],
  [0.18, 0.28],
  [0.30, -0.10],
  [0.24, -0.50],
  [-0.24, -0.50],
  [-0.30, -0.10],
  [-0.18, 0.28],
];

const CARRIER_DECK: [number, number][] = [
  [-0.28, 0.52],
  [0.26, 0.52],
  [0.34, 0.24],
  [0.52, 0.04],
  [0.52, -0.34],
  [0.36, -0.52],
  [-0.30, -0.52],
  [-0.50, -0.22],
  [-0.50, 0.14],
];

const SUB_TEARDROP: [number, number][] = [
  [0, 0.54],
  [0.26, 0.36],
  [0.36, 0.06],
  [0.30, -0.26],
  [0.12, -0.52],
  [-0.12, -0.52],
  [-0.30, -0.26],
  [-0.36, 0.06],
  [-0.26, 0.36],
];

const FIGHTER_WING: [number, number][] = [
  [0, 0.55],
  [0.10, 0.18],
  [0.54, 0.05], // forward-swept futuristic canard/wing!
  [0.48, -0.12],
  [0.12, -0.10],
  [0.26, -0.44],
  [0.16, -0.50],
  [0, -0.36],
  [-0.16, -0.50],
  [-0.26, -0.44],
  [-0.12, -0.10],
  [-0.48, -0.12],
  [-0.54, 0.05],
  [-0.10, 0.18],
];

function addFlaredHull(
  kit: SculptKit,
  ring: [number, number][],
  w: number,
  l: number,
  yBot: number,
  yTop: number,
  flare: number,
  color: string,
  x = 0,
  z = 0,
  ao = 0.18,
) {
  const bot = scaleRing(ring, w, l);
  const top = scaleRing(ring, w * flare, l * (1 + (flare - 1) * 0.45));
  const geom = makeLoftedPoly(bot, top, yBot, yTop);
  kit.add(geom, color, x, 0, z, 1, 1, 1, 0, 0, 0, ao);
  geom.dispose();
}

/**
 * Builds distinct fictional naval silhouettes, scaled to fit cleanly inside a hex
 * (world hex diameter ~1.732) and stay unmistakably smaller than ports (~4-5 hexes).
 *
 * Lengths (world units):
 * - Carrier:   1.58 (wide angled catamaran sky-deck)
 * - Cruiser:   1.34 (long twin-turret citadel rail-cruiser)
 * - Destroyer: 1.08 (sharp trimaran outrigger dart)
 * - Submarine: 0.96 (half-submerged manta diving-boat)
 * - Transport: 1.04 (blunt catamaran hover-barge carrying tank)
 * - Fighter:   0.62 (forward-swept wing interceptor)
 */
export function buildVesselGeometry(
  kind: VesselKind,
  team: TeamId,
  lod: LodLevel = 0,
  parked = true,
): THREE.BufferGeometry {
  const kit = new SculptKit();
  const p = TEAMS[team];
  const deckGrey = team === 0 ? "#314457" : "#252c36";
  const deckLight = p.secondary;
  const steel = p.hull;
  const dark = p.hullDark;
  const enamel = p.primary;
  const brass = p.trim;
  const glass = WORLD_COLORS.glassDark;

  // LOD2: Strategic overview brass-and-enamel extruded naval tokens (~20-40 tris)
  if (lod === 2) {
    if (kind === "carrier") {
      addFlaredHull(kit, CARRIER_DECK, 0.98, 1.66, 0.0, 0.22, 1.04, enamel, 0, 0, 0.1);
      kit.add(BOX, deckLight, -0.08, 0.24, 0.0, 0.22, 0.04, 1.32, 0.12);
      kit.add(BOX, brass, 0.34, 0.34, -0.1, 0.2, 0.26, 0.56);
    } else if (kind === "cruiser") {
      addFlaredHull(kit, SLEEK_HULL, 0.56, 1.46, 0.0, 0.20, 1.08, enamel, 0, 0, 0.1);
      kit.add(BOX, deckLight, 0, 0.32, 0.04, 0.26, 0.24, 0.54);
      kit.add(BOX, brass, 0, 0.25, 0.42, 0.18, 0.12, 0.22);
    } else if (kind === "destroyer") {
      addFlaredHull(kit, SHARP_DART, 0.52, 1.24, 0.0, 0.18, 1.05, enamel, 0, 0, 0.1);
      for (const s of [-1, 1]) {
        kit.add(BOX, deckLight, s * 0.34, 0.12, -0.16, 0.12, 0.12, 0.58, s * 0.16);
      }
      kit.add(BOX, brass, 0, 0.28, 0.05, 0.18, 0.18, 0.28);
    } else if (kind === "submarine") {
      addFlaredHull(kit, SUB_TEARDROP, 0.50, 1.12, 0.0, 0.15, 0.95, dark, 0, 0, 0.1);
      kit.add(BOX, enamel, 0, 0.25, 0.06, 0.18, 0.22, 0.38);
      kit.add(BOX, enamel, 0, 0.12, 0.18, 0.62, 0.06, 0.18);
    } else if (kind === "transport") {
      kit.add(BOX, enamel, 0, 0.14, 0, 0.72, 0.22, 1.14);
      kit.add(BOX, deckLight, 0, 0.29, -0.1, 0.42, 0.16, 0.56);
    } else {
      const f = makeLoftedPoly(
        scaleRing(FIGHTER_WING, 0.72, 0.72),
        scaleRing(FIGHTER_WING, 0.68, 0.68),
        0,
        0.09,
        true,
      );
      kit.add(f, enamel, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0.05);
      f.dispose();
    }
    return kit.buildGeometry();
  }

  // -------------------------------------------------------------------------
  // CARRIER: "Aegis-Class" Catamaran Sky-Deck Carrier
  // Wide cantilevered angled flight deck, bold faction runway chevron,
  // prominent starboard twin-mast control island, brass radar & parked jets.
  // -------------------------------------------------------------------------
  if (kind === "carrier") {
    const l = 1.58;
    const w = 0.72;
    // Twin catamaran lower hulls for crisp side profile
    for (const s of [-1, 1]) {
      addFlaredHull(kit, SLEEK_HULL, 0.24, l * 0.96, -0.05, 0.13, 1.12, dark, s * 0.24, 0);
    }
    // Faction enamel mid-hull band
    addFlaredHull(kit, SLEEK_HULL, w * 0.94, l * 0.98, 0.11, 0.21, 1.08, enamel);
    // Cantilevered flared flight deck support
    addFlaredHull(kit, CARRIER_DECK, 0.88, l, 0.20, 0.28, 1.07, steel);
    // Dark asphalt flight deck surface
    addFlaredHull(kit, CARRIER_DECK, 0.91, l * 0.99, 0.28, 0.305, 1.0, deckGrey, 0, 0, 0.05);

    // High-contrast runway & team deck identity (reads clearly from gameplay zoom!)
    kit.add(BOX, enamel, -0.14, 0.312, 0.42, 0.36, 0.015, 0.44, 0, 0, 0, 0.04);
    kit.add(BOX, deckLight, -0.14, 0.318, 0.48, 0.20, 0.014, 0.32, 0, 0, 0, 0.04);
    // Angled landing runway edge stripes
    for (const side of [-1, 1]) {
      kit.add(BOX, deckLight, -0.13 + side * 0.16, 0.314, -0.18, 0.026, 0.012, 1.02, 0.13, 0, 0, 0.02);
    }
    // Centerline golden launch rail dashes
    const dashes = lod === 0 ? 6 : 3;
    for (let i = 0; i < dashes; i++) {
      const t = i / (dashes - 1);
      kit.add(
        BOX,
        brass,
        -0.21 + t * 0.11,
        0.316,
        -0.60 + t * 0.88,
        0.032,
        0.014,
        0.09,
        0.13,
        0,
        0,
        0.02,
      );
    }
    // Forward bow catapult stripe
    kit.add(BOX, brass, 0.09, 0.316, 0.45, 0.03, 0.014, 0.56, 0, 0, 0, 0.02);

    // Starboard Control Island (bold faction-colored base + ivory tower + dark bridge glass)
    const ix = 0.31, iz = -0.12;
    kit.add(BOX, enamel, ix, 0.36, iz, 0.19, 0.12, 0.54);
    kit.add(BOX, deckLight, ix, 0.48, iz + 0.02, 0.16, 0.14, 0.36);
    kit.add(BOX, glass, ix, 0.53, iz + 0.08, 0.175, 0.05, 0.22, 0, 0, 0, 0.05);
    kit.add(BOX, steel, ix, 0.57, iz + 0.02, 0.17, 0.035, 0.34);
    // Twin masts + brass radar array
    kit.add(BOX, dark, ix, 0.68, iz + 0.06, 0.03, 0.22, 0.03);
    kit.add(BOX, brass, ix, 0.77, iz + 0.06, 0.15, 0.045, 0.04);
    kit.add(BOX, dark, ix, 0.64, iz - 0.12, 0.035, 0.18, 0.05);
    if (lod === 0) {
      kit.add(OCT, deckLight, ix, 0.74, iz - 0.12, 0.065, 0.065, 0.065);
      if (!parked) return kit.buildGeometry();
      const jetGeom = makeLoftedPoly(
        scaleRing(FIGHTER_WING, 0.24, 0.26),
        scaleRing(FIGHTER_WING, 0.22, 0.24),
        0,
        0.032,
        true,
      );
      for (let i = 0; i < 3; i++) {
        kit.add(
          jetGeom,
          deckLight,
          0.11 - i * 0.05,
          0.315,
          -0.46 + i * 0.27,
          1,
          1,
          1,
          -0.38,
          0,
          0,
          0.05,
        );
        kit.add(BOX, enamel, 0.11 - i * 0.05, 0.35, -0.46 + i * 0.27, 0.04, 0.02, 0.09, -0.38);
      }
      jetGeom.dispose();
    }
    return kit.buildGeometry();
  }

  // -------------------------------------------------------------------------
  // CRUISER: "Sovereign-Class" Citadel Rail-Cruiser
  // Long flared bow, twin superfiring heavy rail-turrets, armored faction
  // broadside sponsons, stepped pagoda bridge, and ringed brass radar halo.
  // -------------------------------------------------------------------------
  if (kind === "cruiser") {
    const l = 1.34;
    const w = 0.46;
    addFlaredHull(kit, SLEEK_HULL, w * 0.88, l * 0.96, -0.05, 0.11, 1.12, dark);
    addFlaredHull(kit, SLEEK_HULL, w * 0.98, l, 0.10, 0.18, 1.10, enamel);
    addFlaredHull(kit, SLEEK_HULL, w * 1.06, l * 1.02, 0.18, 0.24, 1.05, steel);
    addFlaredHull(kit, SLEEK_HULL, w * 0.96, l * 0.96, 0.24, 0.255, 1.0, deckGrey, 0, 0, 0.06);

    // High-contrast forward & aft team deck plates
    kit.add(BOX, deckLight, 0, 0.262, 0.32, 0.24, 0.015, 0.26, 0, 0, 0, 0.04);
    kit.add(BOX, enamel, 0, 0.262, -0.44, 0.26, 0.015, 0.22, 0, 0, 0, 0.04);

    // Signature twin armored broadside rail-battery sponsons (reads cruiser!)
    for (const s of [-1, 1]) {
      kit.add(BOX, enamel, s * 0.25, 0.23, -0.04, 0.10, 0.13, 0.56);
      kit.add(BOX, brass, s * 0.29, 0.25, -0.04, 0.04, 0.05, 0.42);
    }

    // Stepped Pagoda Citadel Bridge
    kit.add(BOX, steel, 0, 0.32, 0.04, 0.30, 0.14, 0.44);
    kit.add(BOX, deckLight, 0, 0.43, 0.07, 0.24, 0.12, 0.30);
    kit.add(BOX, glass, 0, 0.46, 0.12, 0.255, 0.048, 0.18, 0, 0, 0, 0.05);
    kit.add(BOX, enamel, 0, 0.52, 0.06, 0.22, 0.05, 0.24);
    // Raked twin armored funnels
    for (const zf of [-0.14, -0.28]) {
      kit.add(BOX, steel, 0, 0.38, zf, 0.18, 0.20, 0.10, 0, -0.18);
      kit.add(BOX, enamel, 0, 0.44, zf - 0.01, 0.19, 0.055, 0.105, 0, -0.18);
      kit.add(BOX, dark, 0, 0.49, zf - 0.02, 0.14, 0.04, 0.08, 0, -0.18);
    }
    // Tall mast + signature Brass Radar Halo
    kit.add(BOX, dark, 0, 0.68, 0.04, 0.035, 0.28, 0.035);
    kit.add(TORUS_HALO, brass, 0, 0.77, 0.04, 0.11, 0.11, 0.11, 0, Math.PI / 2);

    // Fore and Aft Twin-Barrel Rail Turrets
    const addTurret = (y: number, z: number, yaw = 0) => {
      kit.add(CYL6, deckLight, 0, y, z, 0.11, 0.085, 0.13, yaw);
      kit.add(BOX, enamel, 0, y + 0.045, z - 0.01, 0.10, 0.02, 0.10, yaw);
      const dir = Math.cos(yaw);
      for (const s of [-0.035, 0.035]) {
        kit.add(BOX, dark, s, y + 0.015, z + dir * 0.13, 0.022, 0.024, 0.20, yaw);
      }
    };
    addTurret(0.30, 0.40, 0);
    if (lod === 0) {
      addTurret(0.36, 0.24, 0); // superfiring B-turret
    }
    addTurret(0.30, -0.45, Math.PI);

    return kit.buildGeometry();
  }

  // -------------------------------------------------------------------------
  // DESTROYER: "Viper-Class" Wave-Piercing Trimaran Interceptor
  // Razor-sharp central spear hull + swept twin outrigger pontoons!
  // Instant triangular arrow silhouette—impossible to confuse with a cruiser!
  // -------------------------------------------------------------------------
  if (kind === "destroyer") {
    const l = 1.08;
    const w = 0.36;
    // Central wave-piercing hull
    addFlaredHull(kit, SHARP_DART, w * 0.9, l * 0.98, -0.05, 0.12, 1.06, dark);
    addFlaredHull(kit, SHARP_DART, w, l, 0.10, 0.19, 1.04, steel);
    kit.add(BOX, deckLight, 0, 0.20, 0.14, 0.14, 0.02, 0.42, 0, 0, 0, 0.04);

    // Signature Trimaran Outrigger Pontoons + Connecting Cross-Wing!
    kit.add(BOX, enamel, 0, 0.17, -0.14, 0.68, 0.06, 0.22);
    for (const s of [-1, 1]) {
      const ox = s * 0.32;
      addFlaredHull(kit, SHARP_DART, 0.14, 0.56, -0.04, 0.13, 1.05, dark, ox, -0.18);
      addFlaredHull(kit, SHARP_DART, 0.15, 0.54, 0.12, 0.17, 1.0, enamel, ox, -0.18);
      kit.add(BOX, deckLight, ox, 0.18, -0.12, 0.055, 0.02, 0.26);
    }

    // Sleek angled stealth superstructure
    kit.add(BOX, deckLight, 0, 0.29, 0.02, 0.20, 0.16, 0.34);
    kit.add(BOX, glass, 0, 0.33, 0.10, 0.21, 0.045, 0.16, 0, 0, 0, 0.05);
    kit.add(BOX, enamel, 0, 0.38, -0.02, 0.17, 0.055, 0.22);
    // Raked mast & brass sensor tip
    kit.add(BOX, dark, 0, 0.50, -0.05, 0.03, 0.22, 0.04, 0, -0.25);
    kit.add(BOX, brass, 0, 0.58, -0.08, 0.12, 0.035, 0.035);

    // Forward rapid-fire deck turret
    kit.add(CYL6, enamel, 0, 0.24, 0.31, 0.08, 0.07, 0.09);
    kit.add(BOX, dark, 0, 0.25, 0.40, 0.024, 0.024, 0.16);

    return kit.buildGeometry();
  }

  // -------------------------------------------------------------------------
  // SUBMARINE: "Nautilus-Class" Manta Diving-Boat
  // Half-submerged dark hydro-hull, swept manta dive-planes, crisp faction sail.
  // -------------------------------------------------------------------------
  if (kind === "submarine") {
    const l = 1.18;
    const w = 0.38;
    // Low half-submerged dark teardrop pressure hull
    addFlaredHull(kit, SUB_TEARDROP, w, l, -0.06, 0.10, 0.92, steel);
    // High-contrast dorsal deck spine so sub reads cleanly against deep sea
    kit.add(BOX, deckLight, 0, 0.115, 0.02, 0.12, 0.035, 0.79);
    kit.add(BOX, brass, 0, 0.132, 0.22, 0.09, 0.02, 0.14);

    // Swept manta forward dive-planes (bold faction accents!)
    for (const s of [-1, 1]) {
      kit.add(BOX, enamel, s * 0.13, 0.075, 0.14, 0.10, 0.032, 0.08, -s * 0.32);
      kit.add(BOX, steel, s * 0.10, 0.06, -0.48, 0.10, 0.028, 0.07, s * 0.22);
    }

    // Hydrodynamic conning sail with unmistakable team band + brass periscope
    kit.add(BOX, dark, 0, 0.20, 0.04, 0.13, 0.16, 0.30);
    kit.add(BOX, enamel, 0, 0.26, 0.04, 0.14, 0.075, 0.28);
    kit.add(BOX, deckLight, 0, 0.31, 0.08, 0.11, 0.03, 0.12);
    if (lod === 0) {
      kit.add(CYL6, brass, 0, 0.39, 0.10, 0.018, 0.16, 0.018);
      kit.add(BOX, brass, 0, 0.46, 0.12, 0.025, 0.025, 0.055);
    }
    return kit.buildGeometry();
  }

  // -------------------------------------------------------------------------
  // TRANSPORT: "Pelican-Class" Amphibious Hover-Barge (with embarked Tank)
  // Wide twin-pontoon skirted hovercraft with armored bow ramp + cargo tank.
  // -------------------------------------------------------------------------
  if (kind === "transport") {
    const l = 1.04;
    const w = 0.68;
    // Hover rubber skirt + lower deck
    kit.add(BOX, dark, 0, 0.05, 0, w, 0.12, l);
    kit.add(BOX, steel, 0, 0.14, 0, w * 0.96, 0.07, l * 0.96);
    // Side sponsons painted in faction enamel + ivory bow markings
    for (const s of [-1, 1]) {
      kit.add(BOX, enamel, s * 0.28, 0.22, -0.02, 0.11, 0.13, l * 0.92);
      kit.add(BOX, deckLight, s * 0.28, 0.295, 0.26, 0.115, 0.025, 0.24);
      // Aft hover-fan duct rings
      kit.add(CYL8, brass, s * 0.19, 0.28, -0.44, 0.10, 0.10, 0.08, 0, Math.PI / 2);
    }
    // Lowered-look armored bow ramp
    kit.add(BOX, brass, 0, 0.18, 0.49, 0.42, 0.11, 0.07, 0, 0.25);

    // Embarked miniature hex-tread tank in the well deck
    kit.add(BOX, dark, -0.14, 0.21, 0.04, 0.08, 0.09, 0.42);
    kit.add(BOX, dark, 0.14, 0.21, 0.04, 0.08, 0.09, 0.42);
    kit.add(BOX, enamel, 0, 0.26, 0.04, 0.26, 0.10, 0.38);
    kit.add(BOX, deckLight, 0, 0.34, 0.01, 0.18, 0.09, 0.20);
    kit.add(BOX, dark, 0, 0.35, 0.22, 0.032, 0.032, 0.26);
    return kit.buildGeometry();
  }

  // -------------------------------------------------------------------------
  // FIGHTER: "Swift-Class" Forward-Swept Wing Maritime Interceptor
  // -------------------------------------------------------------------------
  const airBody = team === 1 ? enamel : deckLight;
  const airTip = team === 1 ? brass : enamel;
  const wing = makeLoftedPoly(
    scaleRing(FIGHTER_WING, 0.64, 0.66),
    scaleRing(FIGHTER_WING, 0.60, 0.62),
    -0.015,
    0.032,
    true,
  );
  kit.add(wing, airBody, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0.06);
  wing.dispose();
  // Fuselage spine + dark canopy
  kit.add(BOX, airBody, 0, 0.04, 0.02, 0.10, 0.06, 0.56);
  kit.add(BOX, glass, 0, 0.075, 0.14, 0.075, 0.045, 0.18);
  // Bold faction wingtip stripes & twin canted tailfins
  for (const s of [-1, 1]) {
    kit.add(BOX, airTip, s * 0.26, 0.035, 0.01, 0.13, 0.02, 0.12);
    kit.add(BOX, airTip, s * 0.08, 0.08, -0.22, 0.028, 0.10, 0.14, 0, 0, s * 0.25);
  }
  kit.add(CYL6, brass, 0, 0.035, -0.29, 0.038, 0.06, 0.038, 0, Math.PI / 2);
  return kit.buildGeometry();
}

/**
 * Animated scrolling V-wake ribbon mesh placed behind moving ships at y = 0.025.
 */
export function createWakeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      void main() {
        // vUv.y = 1.0 at ship hull, 0.0 at trailing wake end
        float x = abs(vUv.x - 0.5) * 2.0;
        float along = vUv.y;
        // Crisp Kelvin V-wake arms expanding cleanly behind the hull
        float armPos = mix(0.86, 0.24, along);
        float arm = exp(-pow((x - armPos) * 11.0, 2.0));
        float innerFoam = exp(-pow(x * 5.2, 2.0)) * 0.42 * smoothstep(0.15, 0.85, along);
        // Subtle scrolling foam streaks
        float ripples = 0.72 + 0.28 * sin(along * 28.0 + uTime * 4.2 - x * 8.0);
        // Smooth radial falloff so the quad edges are 100% invisible
        float fadeTail = smoothstep(0.0, 0.55, along);
        float fadeSide = smoothstep(1.0, 0.80, x);
        float fadeFront = smoothstep(1.0, 0.84, along);
        float alpha = (arm * 0.90 + innerFoam) * ripples * fadeTail * fadeSide * fadeFront;
        vec3 col = mix(vec3(0.74, 0.94, 0.97), vec3(1.0, 0.99, 0.94), clamp(arm * 1.1, 0.0, 1.0));
        gl_FragColor = vec4(col, clamp(alpha * 0.78, 0.0, 0.88));
      }
    `,
  });
}

/** Create a tapered V-wake quad geometry trailing behind -Z */
export function createWakeGeometry(width = 1.2, length = 2.4): THREE.BufferGeometry {
  const geom = new THREE.PlaneGeometry(width, length, 4, 8);
  geom.rotateX(-Math.PI / 2);
  // Shift so front edge is at z = +0.25 and tail stretches to z = -length + 0.25
  const pos = geom.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i); // -length/2 .. +length/2
    const t = (z + length / 2) / length; // 0 at tail, 1 at front
    const x = pos.getX(i);
    // Narrow toward the ship bow, widen toward the wake tail
    pos.setX(i, x * (1.25 - 0.82 * t));
    pos.setZ(i, z - length * 0.42);
  }
  geom.computeVertexNormals();
  return geom;
}

/**
 * Diegetic waterline keel bracket / team indicator ring on the water surface.
 * Gives crisp team recognition & facing WITHOUT giant floating HTML text pills!
 */
export function createKeelMarkerGeometry(
  radiusX: number,
  radiusZ: number,
  selected = false,
): THREE.BufferGeometry {
  const pts: number[] = [];
  const pushQuad = (
    ax: number, az: number, bx: number, bz: number, thickness: number,
  ) => {
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * thickness * 0.5;
    const nz = (dx / len) * thickness * 0.5;
    const y = 0.032;
    pts.push(
      ax + nx, y, az + nz,
      bx + nx, y, bz + nz,
      bx - nx, y, bz - nz,
      ax + nx, y, az + nz,
      bx - nx, y, bz - nz,
      ax - nx, y, az - nz,
    );
  };

  if (selected) {
    // Crisp tactical hex ring around selected vessel
    const r = Math.max(radiusX, radiusZ) * 1.15;
    const hexPts: [number, number][] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + Math.PI / 6;
      hexPts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    for (let i = 0; i < 6; i++) {
      const [ax, az] = hexPts[i];
      const [bx, bz] = hexPts[(i + 1) % 6];
      pushQuad(ax, az, bx, bz, 0.055);
    }
  } else {
    // Subtle forward bow chevron + flank tick marks (diegetic heading + team cue)
    const w = radiusX * 1.05;
    const bow = radiusZ * 1.15;
    const thick = 0.038;
    // Bow chevron
    pushQuad(-w * 0.55, bow * 0.72, 0, bow, thick);
    pushQuad(0, bow, w * 0.55, bow * 0.72, thick);
    // Subtle aft arc ticks
    pushQuad(-w * 0.75, -bow * 0.45, -w * 0.52, -bow * 0.85, thick * 0.85);
    pushQuad(w * 0.75, -bow * 0.45, w * 0.52, -bow * 0.85, thick * 0.85);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  g.computeVertexNormals();
  return g;
}
