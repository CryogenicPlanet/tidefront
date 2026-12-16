import { cityBase, commission } from "../../src/game/air";
import { defaults } from "../../src/game/archipelago-map";
import {
  create,
  order,
  spawn,
  specialties,
  type Kind,
  type Specialty,
  type State,
  type Team,
} from "../../src/game/isles";
import { intel, scout } from "../../src/game/missions";
import {
  commissionDrone,
  droneHost,
  orderDrone,
} from "../../src/game/ornithopter";
import { queueRail } from "../../src/game/rail";
import {
  airKinds,
  playableKinds,
  surfaceKinds,
  type AirKind,
  type PlayableKind,
} from "../../src/game/unit-spec";

export type StudioOptions = {
  readonly seed?: number;
  readonly team?: Team;
};

export type StudioWorld = {
  readonly id: string;
  readonly label: string;
  readonly state: State;
  readonly focus: { readonly x: number; readonly z: number };
  readonly zoom: number;
};

export type StudioEntry = {
  readonly id: string;
  readonly label: string;
  readonly group: "showcase" | "unit" | "port";
};

function waterRing(g: State, x: number, z: number, min: number, max: number) {
  const open = (id: number) =>
    g.grid.neighbors[id].every((n) => !g.grid.tiles[n].land);
  return g.grid.tiles
    .filter(
      (t) =>
        !t.land &&
        Math.hypot(t.x - x, t.z - z) >= min &&
        Math.hypot(t.x - x, t.z - z) <= max,
    )
    .sort(
      (a, b) =>
        Number(open(b.id)) - Number(open(a.id)) ||
        Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z) ||
        a.id - b.id,
    );
}

function landNear(g: State, x: number, z: number, min = 0.5, max = 5) {
  return g.grid.tiles.find(
    (t) =>
      t.land &&
      !t.mountain &&
      Math.hypot(t.x - x, t.z - z) >= min &&
      Math.hypot(t.x - x, t.z - z) <= max,
  );
}

function revealAll(g: State) {
  const op = g.op;
  if (!op) return;
  for (const tile of g.grid.tiles) op.seats[0].intel.chart.add(tile.id);
  for (const city of g.cities)
    op.seats[0].intel.ports.set(city.tile, {
      team: city.team,
      level: city.level,
    });
  intel(g);
}

function placeUnit(g: State, kind: Kind, team: Team, tileId: number) {
  spawn(g, team, kind, tileId);
  return g.units[g.units.length - 1];
}

function baseWorld(seed: number, team: Team) {
  const g = create("domination", undefined, {
    ...defaults,
    seed,
    trials: true,
  });
  g.units = [];
  g.air.fighters = [];
  const home = g.cities.find((c) => c.team === 0)!;
  home.team = team;
  home.level = 4;
  home.buildings = ["aviation", "shipyard", "walls"];
  return { g, home, origin: g.grid.tiles[home.tile] };
}

export const studioCatalog: readonly StudioEntry[] = Object.freeze([
  { id: "fleet", label: "All playable units", group: "showcase" },
  { id: "combat", label: "Live combat showcase", group: "showcase" },
  ...playableKinds.map((kind): StudioEntry => ({
    id: `unit:${kind}`,
    label: `Unit · ${kind}`,
    group: "unit",
  })),
  ...([1, 2, 3, 4] as const).map((level): StudioEntry => ({
    id: `port:${level}`,
    label: `Port · Lv ${level}`,
    group: "port",
  })),
  { id: "port:damaged", label: "Port · Damaged harbor", group: "port" },
  ...specialties.map((spec): StudioEntry => ({
    id: `port:${spec}`,
    label: `Port · ${spec}`,
    group: "port",
  })),
]);

export function buildStudioWorld(
  scenarioId: string,
  opts: StudioOptions = {},
): StudioWorld {
  const seed = opts.seed ?? 13;
  const team: Team = opts.team ?? 0;
  const { g, home, origin } = baseWorld(seed, team);
  const water = waterRing(g, origin.x, origin.z, 2, 12);

  if (scenarioId === "fleet") {
    let cursor = 0;
    const placed: { x: number; z: number }[] = [];
    for (const kind of surfaceKinds) {
      if (kind === "armor") {
        const land = landNear(g, origin.x, origin.z, 1, 5) ?? origin;
        placeUnit(g, "armor", team, land.id);
        continue;
      }
      const tile =
        water.find(
          (t) =>
            placed.every((p) => Math.hypot(t.x - p.x, t.z - p.z) >= 2.2) &&
            cursor++ >= 0,
        ) ?? water[0];
      const u = placeUnit(g, kind, team, tile.id);
      placed.push(tile);
      if (kind === "carrier") {
        commission(g, team, u.id, "multirole");
        commission(g, team, u.id, "interceptor");
        commission(g, team, u.id, "awacs");
      }
    }
    const base = cityBase(home.tile);
    for (const model of airKinds) commission(g, team, base, model);
    const host = droneHost(g, base);
    if (host && water[0]) {
      commissionDrone(g, team, base, {
        state: { mode: "patrol", tile: water[0].id, start: 0 },
      });
    }
    revealAll(g);
    return {
      id: scenarioId,
      label: "All playable units",
      state: g,
      focus: { x: origin.x, z: origin.z },
      zoom: 12,
    };
  }

  if (scenarioId === "combat") {
    const carrierTile = water[0]!;
    const bbTile = water.find(
      (t) => Math.hypot(t.x - carrierTile.x, t.z - carrierTile.z) >= 2.5,
    )!;
    const cruiserTile = water.find(
      (t) =>
        Math.hypot(t.x - carrierTile.x, t.z - carrierTile.z) >= 2.5 &&
        Math.hypot(t.x - bbTile.x, t.z - bbTile.z) >= 2.5,
    )!;
    const enemyWater = waterRing(g, origin.x, origin.z, 7, 13);
    const enemyTile = enemyWater[0]!;
    const enemyTile2 =
      enemyWater.find(
        (t) => Math.hypot(t.x - enemyTile.x, t.z - enemyTile.z) >= 2.2,
      ) ?? enemyWater[1]!;

    const enemy: Team = team === 0 ? 1 : 0;
    const carrier = placeUnit(g, "carrier", team, carrierTile.id);
    const bb = placeUnit(g, "battleship", team, bbTile.id);
    const cruiser = placeUnit(g, "cruiser", team, cruiserTile.id);
    const armorTile = landNear(g, origin.x, origin.z, 1, 4) ?? origin;
    placeUnit(g, "armor", team, armorTile.id);
    const enemyDd = placeUnit(g, "destroyer", enemy, enemyTile.id);
    placeUnit(g, "cruiser", enemy, enemyTile2.id);

    commission(g, team, carrier.id, "multirole");
    commission(g, team, carrier.id, "interceptor");
    commission(g, team, cityBase(home.tile), "bomber");
    revealAll(g);

    queueRail(g, bb, enemyTile);
    cruiser.target = enemyDd.id;
    carrier.target = enemyDd.id;
    const host = droneHost(g, cruiser.id);
    if (host)
      orderDrone(g, host, { kind: "patrol", tile: enemyTile.id }, team, 0);

    return {
      id: scenarioId,
      label: "Live combat showcase",
      state: g,
      focus: {
        x: (origin.x + enemyTile.x) / 2,
        z: (origin.z + enemyTile.z) / 2,
      },
      zoom: 10,
    };
  }

  if (scenarioId.startsWith("unit:")) {
    const kind = scenarioId.slice(5) as PlayableKind;
    if (!playableKinds.includes(kind)) {
      throw new Error(`Unknown studio unit scenario: ${scenarioId}`);
    }
    if (kind === "drone") {
      const ddTile = water[0]!;
      const dd = placeUnit(g, "destroyer", team, ddTile.id);
      const patrolTile = water[2] ?? ddTile;
      const existing = g.air.drones.find((d) => d.home === dd.id);
      if (existing) {
        existing.state = { mode: "patrol", tile: patrolTile.id, start: 0 };
      } else {
        commissionDrone(g, team, dd.id, {
          state: { mode: "patrol", tile: patrolTile.id, start: 0 },
        });
      }
      revealAll(g);
      return {
        id: scenarioId,
        label: `Unit · ${kind}`,
        state: g,
        focus: { x: patrolTile.x, z: patrolTile.z },
        zoom: 26,
      };
    }
    if (airKinds.includes(kind as AirKind)) {
      const model = kind as AirKind;
      const base = cityBase(home.tile);
      commission(g, team, base, model);
      const plane = g.air.fighters[0];
      const goal = water[3] ?? origin;
      revealAll(g);
      if (plane && (model === "multirole" || model === "interceptor")) {
        scout(g, plane.id, goal.id, team);
      }
      return {
        id: scenarioId,
        label: `Unit · ${kind}`,
        state: g,
        focus: { x: origin.x, z: origin.z },
        zoom: 22,
      };
    }
    const surfaceKind = kind as Kind;
    const spot =
      surfaceKind === "armor"
        ? (landNear(g, origin.x, origin.z, 1, 5) ?? origin)
        : water[0]!;
    const u = placeUnit(g, surfaceKind, team, spot.id);
    if (surfaceKind === "carrier") {
      commission(g, team, u.id, "multirole");
      commission(g, team, u.id, "interceptor");
    }
    const nextSpot =
      surfaceKind === "armor" ? landNear(g, spot.x, spot.z, 1.5, 4) : water[4];
    if (nextSpot) order(g, u.id, nextSpot.id, team);
    revealAll(g);
    return {
      id: scenarioId,
      label: `Unit · ${kind}`,
      state: g,
      focus: { x: spot.x, z: spot.z },
      zoom: 26,
    };
  }

  if (scenarioId.startsWith("port:")) {
    const token = scenarioId.slice(5);
    const level = token === "damaged" ? 4 : Number(token);
    if (level >= 1 && level <= 4) {
      home.level = level;
      home.buildings =
        level >= 4
          ? [...specialties]
          : level === 3
            ? ["market", "shipyard", "depot"]
            : level === 2
              ? ["market"]
              : [];
    } else if (specialties.includes(token as Specialty)) {
      home.level = 4;
      home.buildings = [token as Specialty];
    } else {
      throw new Error(`Unknown studio port scenario: ${scenarioId}`);
    }
    if (token === "damaged") {
      home.wallHP = 25;
      home.runwayHP = 0;
    }
    if (home.level >= 2) {
      commission(g, team, cityBase(home.tile), "multirole");
    }
    revealAll(g);
    return {
      id: scenarioId,
      label: `Port · ${token}`,
      state: g,
      focus: { x: origin.x, z: origin.z },
      zoom: 22,
    };
  }

  throw new Error(`Unknown studio scenario: ${scenarioId}`);
}
