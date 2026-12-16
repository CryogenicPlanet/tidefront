import * as T from "three";
import type { District } from "./districts";
import { isSpecialty, type Specialty, type State } from "../../../game/isles";
import { smooth } from "../../../game/motion";
import { SculptKit } from "./palette";
import { inkArchitecture } from "./port-finish";
import { officeHeight, portScale } from "./settlement";

const steel = "#273f4e",
  orange = "#e77830",
  yellow = "#ffb63b",
  ivory = "#ffe5ac";
const cube = new T.BoxGeometry();
const sides = [-1, 1];
const mast = -0.46,
  rail = 1.76,
  dock = -0.746;

const drum = new T.CylinderGeometry(1, 1, 1, 12);
function builder(material: T.Material) {
  const kit = new SculptKit();
  const plank = (
    c: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    angle = 0,
  ) => kit.add(cube, c, x, y, z, w, h, d, angle);
  const beam = (
    c: string,
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    w: number,
  ) =>
    kit.add(
      cube,
      c,
      x + dx / 2,
      y + dy / 2,
      z + dz / 2,
      w,
      Math.hypot(dx, dy, dz),
      w,
      Math.atan2(dx, dz),
      Math.atan2(Math.hypot(dx, dz), dy),
    );

  function mesh() {
    const part = new T.Mesh(inkArchitecture(kit.buildGeometry()), material);
    part.castShadow = part.receiveShadow = true;
    return part;
  }
  return { kit, plank, beam, mesh };
}
function buildSite(level: number, material: T.Material) {
  const { plank, beam, mesh } = builder(material);
  // Wrap all four sides of the harbor office. The staggered plank decks
  // and open bracing leave the windows and the flag above them readable.
  const floors = level === 1 ? 2 : 3;
  const step = (officeDeck(level) - 0.35) / floors;
  for (let wall = 0; wall < 4; wall++) {
    const angle = (wall * Math.PI) / 2,
      u = Math.cos(angle),
      v = Math.sin(angle);
    // Keep the walkways inside the narrow alleys between office and lots.
    const span = wall % 2 ? 0.217 : 0.181;
    const x = 0.181 * v,
      z = -0.14 + 0.217 * u;
    for (const j of [-1, 0]) {
      plank(
        orange,
        x + j * span * u,
        0.35 + (step * floors) / 2 + 0.045,
        z - j * span * v,
        0.015,
        step * floors + 0.09,
        0.015,
      );
    }
    for (let i = 1; i <= floors; i++) {
      const y = 0.35 + step * i;
      plank(steel, x, y - 0.018, z, span * 2 + 0.005, 0.028, 0.033, angle);
      plank(
        i === floors ? yellow : "#d69351",
        x,
        y,
        z,
        span * 2 + 0.01,
        0.016,
        0.038,
        angle,
      );
      for (const side of sides) {
        const sign = side * (i % 2 ? 1 : -1);
        const offset = (span * (side - sign)) / 2;
        beam(
          ivory,
          x + offset * u,
          y - step,
          z - offset * v,
          span * sign * u,
          step,
          -span * sign * v,
          0.012,
        );
      }
      if (i === floors)
        plank(yellow, x, y + 0.075, z, span * 2 + 0.003, 0.012, 0.012, angle);
    }
  }
  // The mast and pallet occupy the two cleared rear courts.
  for (const side of sides) {
    plank("#63777b", side * 0.49, 0.12, dock, 0.251, 0.45, 0.229);
    plank("#d4bc8c", side * 0.49, 0.34, dock, 0.26, 0.02, 0.237);
  }
  // Lattice tower, ballasted short arm, glazed cab and raised stays.
  const height = rail - 0.35;
  for (const s of sides) {
    for (const r of sides)
      plank(
        yellow,
        mast + 0.057 * s,
        0.35 + height / 2,
        dock + 0.057 * r,
        0.022,
        height,
        0.022,
      );
    for (let i = 0; i < 7; i++) {
      const sign = i % 2 ? 1 : -1;
      const y = 0.35 + (i * height) / 7;
      beam(
        orange,
        mast - 0.057 * sign,
        y,
        dock + 0.057 * s,
        0.114 * sign,
        height / 7,
        0,
        0.016,
      );
      beam(
        orange,
        mast + 0.057 * s,
        y,
        dock - 0.057 * sign,
        0,
        height / 7,
        0.114 * sign,
        0.016,
      );
    }
  }
  const frame = mesh();
  for (const s of sides) {
    plank(yellow, -0.135, rail, dock + s * 0.047, 1.31, 0.027, 0.025);
    plank(yellow, -0.135, rail + 0.088, dock + s * 0.047, 1.31, 0.018, 0.018);
    for (let i = 0; i < 16; i++) {
      beam(
        i < 4 ? ivory : orange,
        -0.79 + i * 0.082,
        rail + (i % 2) * 0.088,
        dock + s * 0.047,
        0.082,
        i % 2 ? -0.088 : 0.088,
        0,
        0.014,
      );
    }
    beam(
      steel,
      mast,
      rail + 0.32,
      dock,
      0.79 * s * (s < 0 ? 0.36 : 1),
      -0.23,
      0,
      0.01,
    );
    beam(
      yellow,
      mast + 0.067 * s,
      rail + 0.09,
      dock,
      -0.067 * s,
      0.23,
      0,
      0.022,
    );
  }
  plank(orange, mast, rail + 0.32, dock, 0.05, 0.044, 0.05);
  plank(steel, mast, rail - 0.043, dock, 0.21, 0.064, 0.194);
  plank(orange, mast + 0.112, rail - 0.105, dock, 0.116, 0.12, 0.14);
  plank("#164659", mast + 0.116, rail - 0.08, dock, 0.117, 0.058, 0.147);
  plank(ivory, mast + 0.112, rail - 0.042, dock, 0.14, 0.018, 0.16);
  for (let i = 0; i < 3; i++)
    plank(
      i === 2 ? orange : "#7b8989",
      -0.75 + i * 0.056,
      rail - 0.055,
      dock,
      0.052,
      0.125,
      0.158,
    );
  plank(ivory, 0.499, rail + 0.044, dock, 0.04, 0.11, 0.116);

  const arm = mesh();
  arm.geometry.translate(-mast, 0, -dock);
  arm.position.set(mast, 0, dock);
  plank(steel, 0, -0.5, 0, 0.009, 1, 0.009);
  const cable = mesh();
  plank(orange, 0, 0, 0, 0.042, 0.045, 0.036);
  for (const s of sides) {
    beam(steel, 0, 0, 0, s * 0.079, -0.081, 0, 0.009);
    plank(steel, s * 0.058, -0.123, 0, 0.011, 0.085, 0.094);
  }
  plank(ivory, 0, -0.105, 0, 0.18, 0.033, 0.083);
  plank("#c57036", 0, -0.142, 0, 0.185, 0.035, 0.083);
  const load = mesh();
  frame.add(cable, load, arm);
  return frame;
}

function officeDeck(level: number) {
  return officeHeight(level) + (level === 1 ? 0.095 : 0.286);
}

function foundation(kind: Specialty, inland: boolean) {
  return inland
    ? 0.315
    : kind === "market" || kind === "aviation"
      ? 0.333
      : 0.345;
}

// The bracing stays fixed. The masonry and cladding inside rise from a
// common foundation so progress also reads when the turn is paused.
function specialtySite(kind: Specialty, inland: boolean, material: T.Material) {
  const { kit, plank, beam, mesh } = builder(material);
  const base = foundation(kind, inland);
  const round = (
    c: string,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
  ) => kit.add(drum, c, x, y, z, r, h, r);
  function cage(
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    tiers = 2,
    start = base,
  ) {
    const dy = h / tiers;
    for (const side of sides) {
      const wall = z + (side * d) / 2;
      for (const end of sides)
        plank(
          orange,
          x + (end * w) / 2,
          start + h / 2 + 0.025,
          wall,
          0.022,
          h + 0.05,
          0.022,
        );
      for (let i = 0; i < tiers; i++) {
        const y = start + i * dy;
        const sign = i % 2 ? -1 : 1;
        plank(steel, x, y + dy - 0.018, wall, w + 0.043, 0.028, 0.054);
        plank(yellow, x, y + dy, wall, w + 0.043, 0.015, 0.059);
        plank(yellow, x + (side * w) / 2, y + dy, z, 0.03, 0.018, d);
        beam(ivory, x - (sign * w) / 2, y, wall, sign * w, dy, 0, 0.014);
        beam(
          ivory,
          x + (side * w) / 2,
          y,
          z - (sign * d) / 2,
          0,
          dy,
          sign * d,
          0.014,
        );
      }
    }
  }
  // Leave the wings and taxi lanes of an operating strip clear.
  const hangarX = inland ? 0.433 : -0.287;
  const half = inland ? 0.106 : 0.155;
  const hangarZ = inland ? -0.05 : 0.293;
  const hangarD = inland ? 0.61 : 0.35;
  const worksX = inland ? 0 : 0.47;
  const worksZ = inland ? -0.03 : -0.237;
  const tankX = inland ? 0 : -0.474;
  const tankZ = inland ? 0 : -0.254;
  const spacing = inland ? 0.205 : 0.119;
  switch (kind) {
    case "aviation":
      cage(hangarX, hangarZ, 2 * half, hangarD, 0.31, 1);
      for (let i = 0; i <= 4; i++) {
        const z = hangarZ + hangarD * (i / 4 - 0.5);
        for (const s of sides) {
          beam(
            yellow,
            hangarX + s * half,
            base + 0.31,
            z,
            -s * half * 0.355,
            0.092,
            0,
            0.024,
          );
          beam(
            orange,
            hangarX + s * half * 0.645,
            base + 0.402,
            z,
            -s * half * 0.645,
            0.053,
            0,
            0.025,
          );
        }
      }
      plank(
        ivory,
        hangarX,
        base + 0.455,
        hangarZ,
        0.035,
        0.021,
        hangarD + 0.045,
      );
      break;
    case "factory":
      cage(worksX, worksZ, inland ? 0.82 : 0.49, 0.58, 0.47);
      for (const s of sides)
        cage(
          worksX + s * spacing,
          worksZ - 0.16,
          0.184,
          0.194,
          0.54,
          3,
          base + 0.39,
        );
      break;
    case "depot":
      for (const s of sides)
        cage(
          tankX + s * spacing,
          tankZ,
          spacing * 2 - 0.057,
          spacing * 4,
          0.48,
        );
      break;
    case "tower":
      plank("#657e85", -0.791, 0.123, -0.198, 0.154, 0.446, 0.33);
      cage(-0.791, -0.198, 0.128, 0.302, 1.17, 5);
      plank(steel, -0.791, 1.515, -0.198, 0.346, 0.023, 0.346);
      plank(yellow, -0.791, 1.532, -0.198, 0.352, 0.015, 0.352);
      for (const s of sides)
        beam(
          orange,
          -0.791 + s * 0.145,
          1.515,
          -0.198,
          -s * 0.145,
          0.19,
          0,
          0.02,
        );
      break;
    case "walls":
      for (const s of sides) {
        plank("#657e85", s * 0.966, 0.123, -0.303, 0.159, 0.446, 1.468);
        plank("#657e85", s * 0.552, 0.123, -1.014, 0.658, 0.446, 0.152);
        for (let i = 0; i < 4; i++)
          cage(s * 0.966, -0.85 + i * 0.365, 0.131, 0.324, 0.36, 1);
        cage(s * 0.552, -1.014, 0.606, 0.13, 0.36, 1);
      }
      break;
    case "shipyard":
      // A pair of portal legs with an open truss extending over the water.
      for (const z of [0.577, 0.784]) {
        plank(steel, -0.604, 0.267, z, 0.186, 0.167, 0.171);
        cage(-0.604, z, 0.158, 0.15, 0.58, 3);
      }
      for (const s of sides) {
        beam(orange, -0.604 + s * 0.074, 0.622, 0.784, 0, 0.303, 0.329, 0.028);
        const x = -0.604 + s * 0.074;
        plank(yellow, x, 1.066, 0.888, 0.029, 0.03, 0.98);
        plank(orange, x, 0.926, 0.888, 0.028, 0.028, 0.98);
        for (let j = 0; j < 8; j++)
          beam(
            ivory,
            x,
            0.926 + 0.14 * (j % 2),
            0.398 + j * 0.1225,
            0,
            j % 2 ? -0.14 : 0.14,
            0.1225,
            0.019,
          );
      }
      break;
    case "market":
      cage(0.404, 0.31, 0.51, 0.37, 0.364);
      for (let j = 0; j < 9; j++)
        kit.add(
          cube,
          j % 2 ? ivory : "#e75a39",
          0.393 + (j - 4) * 0.051,
          0.717,
          0.447,
          0.051,
          0.027,
          0.18,
          0,
          0.36,
        );
      break;
    case "battery":
      plank(steel, 0, 0.122, 0.844, 0.604, 0.45, 0.455);
      cage(0, 0.844, 0.58, 0.432, 0.31, 1);
      for (const s of sides) {
        beam(yellow, 0.294 * s, 0.65, 0.844, -s * 0.154, 0.139, 0, 0.023);
      }
      plank(orange, 0, 0.794, 0.844, 0.338, 0.034, 0.044);
      break;
  }
  const frame = mesh();
  switch (kind) {
    case "aviation":
      for (const s of sides)
        plank(
          "#839fa4",
          hangarX + s * (half - 0.021),
          base + 0.145,
          hangarZ,
          0.026,
          0.29,
          hangarD,
        );
      plank(
        steel,
        hangarX,
        base + 0.283,
        hangarZ,
        2 * half - 0.018,
        0.036,
        hangarD,
      );
      break;
    case "factory":
      plank(
        "#ac6d48",
        worksX,
        base + 0.195,
        worksZ,
        inland ? 0.728 : 0.445,
        0.39,
        0.52,
      );
      for (const s of sides) {
        const x = worksX + s * spacing;
        round("#b05534", x, base + 0.64, worksZ - 0.16, 0.069, 0.58);
        round(ivory, x, base + 0.81, worksZ - 0.16, 0.072, 0.082);
        round(steel, x, base + 0.936, worksZ - 0.16, 0.074, 0.026);
      }
      break;
    case "depot":
      for (const s of sides)
        for (const r of sides) {
          const x = tankX + s * spacing,
            z = tankZ + r * spacing;
          round("#a3bbb9", x, base + 0.212, z, spacing * 0.816, 0.424);
          round(orange, x, base + 0.307, z, spacing * 0.826, 0.05);
          round(steel, x, base + 0.419, z, spacing * 0.833, 0.022);
        }
      break;
    case "tower":
      plank("#779292", -0.791, base + 0.5, -0.198, 0.094, 1, 0.125);
      round(steel, -0.791, base + 1, -0.198, 0.122, 0.095);
      round(ivory, -0.791, base + 1.069, -0.198, 0.115, 0.04);
      break;
    case "walls":
      for (const s of sides) {
        plank("#91a3a3", s * 0.966, base + 0.161, -0.303, 0.112, 0.322, 1.468);
        plank("#91a3a3", s * 0.552, base + 0.161, -1.014, 0.625, 0.322, 0.113);
      }
      break;
    case "shipyard":
      for (const z of [0.577, 0.784])
        plank("#6b8989", -0.604, base + 0.26, z, 0.126, 0.52, 0.106);
      plank(yellow, -0.604, base + 0.51, 0.885, 0.143, 0.042, 0.82);
      break;
    case "market":
      plank("#d89554", 0.404, base + 0.157, 0.31, 0.46, 0.314, 0.316);
      plank("#883d35", 0.404, base + 0.318, 0.31, 0.467, 0.025, 0.329);
      break;
    case "battery":
      for (const s of sides) {
        round("#899599", 0.139 * s, base + 0.051, 0.844, 0.129, 0.1);
        plank("#172936", 0.139 * s, base + 0.158, 0.844, 0.208, 0.129, 0.214);
        plank("#495d68", 0.139 * s, base + 0.241, 0.844, 0.168, 0.042, 0.174);
        plank(orange, 0.139 * s, base + 0.201, 0.952, 0.13, 0.022, 0.014);
      }
      break;
  }
  frame.add(mesh());
  return frame;
}

export function construction(scene: T.Scene, material: T.Material) {
  const templates = new Map<string, T.Mesh>();
  const sites = new Map<string, T.Mesh>();
  return (
    g: State,
    angles: ReadonlyMap<number, number>,
    plans?: ReadonlyMap<number, District[]>,
  ) => {
    const ports = g.op.seats[0].intel.ports;
    for (const frame of sites.values()) frame.visible = false;
    for (const city of g.cities) {
      const known = ports.get(city.tile);
      if (city.team !== 0 || known?.team !== 0) continue;
      for (const job of city.jobs) {
        const { kind } = job;
        if (job.remaining <= 0 || (kind !== "upgrade" && !isSpecialty(kind)))
          continue;
        const lot = plans
          ?.get(city.tile)
          ?.find((d) =>
            kind === "aviation"
              ? d.use === "strip" || d.use === "airSite"
              : kind === "factory"
                ? d.use === "worksSite"
                : kind === "depot" && d.use === "storageSite",
          );
        const level = known.level;
        const key =
          kind === "upgrade"
            ? "upgrade" + level
            : kind + (lot ? "-inland" : "");
        let template = templates.get(key);
        if (!template) {
          template =
            kind === "upgrade"
              ? buildSite(level, material)
              : specialtySite(kind, !!lot, material);
          templates.set(key, template);
        }
        const id = city.tile + "-" + kind;
        let frame = sites.get(id);
        if (frame?.geometry !== template.geometry) {
          frame?.removeFromParent();
          frame = template.clone();
          sites.set(id, frame);
          scene.add(frame);
        }
        const tile = lot?.tile ?? g.grid.tiles[city.tile];
        const scale = lot ? 1 : portScale(level);
        frame.position.set(tile.x, 0, tile.z);
        frame.scale.set(scale, 1, scale);
        frame.visible = true;
        frame.rotation.y = lot?.angle ?? angles.get(city.tile) ?? 0;
        const t = job.duration > 0 ? 1 - job.remaining / job.duration : 0;
        if (kind !== "upgrade") {
          const body = frame.children[0];
          body.scale.y = 0.27 + 0.73 * smooth(t);
          body.position.y = foundation(kind, !!lot) * (1 - body.scale.y);
          continue;
        }
        // Hoist first, slew the jib with the pallet clear of the roofs,
        // then lower it onto the office, well behind the flagpole.
        const [cable, load, arm] = frame.children;
        const turn = smooth((t - 0.33) / 0.35);
        const x = 0.479 * (1 - turn),
          z = dock + (-0.184 - dock) * turn;
        const y =
          0.51 +
          1.115 * smooth(t / 0.33) -
          (1.625 - officeDeck(level) - 0.16) * smooth((t - 0.68) / 0.32);
        arm.rotation.y = -Math.atan2(z - dock, x - mast);
        load.position.set(x, y, z);
        cable.position.set(x, rail, z);
        cable.scale.y = rail - y;
      }
    }
    for (const [id, frame] of sites)
      if (!frame.visible) {
        frame.removeFromParent();
        sites.delete(id);
      }
  };
}
