import { basePosition, cityBase } from "../game/air";
import { crownContested } from "../game/capture";
import type { Participant } from "../game/damage-log";
import type { City, JobKind, State, Unit } from "../game/isles";
import { supplied } from "../game/supply";

export type RecapPick =
  | { readonly tag: "none" }
  | { readonly tag: "unit"; readonly id: number }
  | { readonly tag: "city"; readonly id: number };

export type TurnSnapshot = {
  readonly launches: { tile: number; message: string }[];
  readonly ports: ReadonlyArray<{
    readonly owned: boolean;
    readonly supplied: boolean;
    readonly level: number;
    readonly buildings: number;
  }>;
  readonly fleet: ReadonlyMap<
    number,
    { readonly u: Unit; readonly hp: number }
  >;
  readonly planes: ReadonlyArray<{
    readonly id: number;
    readonly model: State["air"]["fighters"][number]["model"];
    readonly destination: number | undefined;
    readonly home: { readonly x: number; readonly z: number } | undefined;
  }>;
};

export type RecapEntry = {
  readonly label: string;
  readonly point: { readonly x: number; readonly z: number };
  readonly pick: RecapPick;
  readonly notification?: string;
};

export function captureTurnSnapshot(g: State): TurnSnapshot {
  return {
    launches: [],
    ports: g.cities.map((c) => ({
      owned: c.team === 0,
      supplied: supplied(g, c),
      level: c.level,
      buildings: c.buildings.length,
    })),
    fleet: new Map(
      g.units.filter((u) => !u.team).map((u) => [u.id, { u, hp: u.hp }]),
    ),
    planes: g.air.fighters
      .filter((f) => !f.team)
      .map((f) => ({
        id: f.id,
        model: f.model,
        destination: f.transit?.to,
        home: basePosition(g, f.home),
      })),
  };
}

export function formatParticipantName(
  p: Participant | null,
  names: Readonly<Record<JobKind, string>>,
): string {
  if (!p) return "Unknown attacker";
  const side = p.own ? "Your " : "Enemy ";
  if (p.kind === "defense") return side + "fleet defense";
  if (p.kind === "port") return p.name;
  const model: JobKind = p.model === "multirole" ? "fighter" : p.model;
  return side + names[model] + (p.id === undefined ? "" : " #" + p.id);
}

export function buildTurnRecapEntries(params: {
  readonly g: State;
  readonly before: TurnSnapshot;
  readonly crown: City | undefined;
  readonly crownLabel: (c: City) => string;
  readonly names: Readonly<Record<JobKind, string>>;
  readonly pendingAlerts: ReadonlyMap<number, string>;
}): RecapEntry[] {
  const { g, before, crown, crownLabel, names, pendingAlerts } = params;
  const { tiles } = g.grid;
  const entries: RecapEntry[] = [];
  const push = (
    label: string,
    point: { readonly x: number; readonly z: number },
    pick: RecapPick = { tag: "none" },
    notification?: string,
  ) => {
    entries.push({
      label,
      point,
      pick,
      ...(notification !== undefined ? { notification } : {}),
    });
  };

  g.cities.forEach((c, i) => {
    const old = before.ports[i];
    const point = tiles[c.tile];
    if (c.team !== 0) {
      if (old.owned) push("Lost " + c.name, point);
      return;
    }
    const pick: RecapPick = { tag: "city", id: c.tile };
    for (const report of before.launches) {
      if (report.tile === c.tile) push(report.message, point, pick);
    }
    if (!old.owned) {
      push(
        "Captured " + c.name,
        point,
        pick,
        c.name + " is now yours · Select its blue banner to manage the city.",
      );
    } else if (c === crown && (c.progress || crownContested(g, c))) {
      push(c.name + " · " + crownLabel(c), point, pick);
    } else if (c.progress) {
      push(c.name + " under attack", point, pick);
    } else if (old.supplied !== supplied(g, c)) {
      push(c.name + (supplied(g, c) ? " resupplied" : " cut off"), point, pick);
    } else if (c.level !== old.level || old.buildings !== c.buildings.length) {
      push(c.name + " upgraded", point, pick);
    }
  });

  const hits = g.damageLog?.[0] ?? [];
  const taken = new Map<number, number>();
  for (const { target, amount } of hits) {
    if (target.own && target.kind === "unit") {
      taken.set(target.id, (taken.get(target.id) ?? 0) + amount);
    }
  }
  for (const { u, hp } of before.fleet.values()) {
    const damage = taken.get(u.id) ?? 0;
    if (!g.units.includes(u)) {
      if (!damage) push(names[u.kind] + " lost", u);
      continue;
    }
    const repaired = u.hp + damage - hp;
    if (repaired > 0) {
      push(names[u.kind] + " repaired +" + Math.round(repaired) + " HP", u, {
        tag: "unit",
        id: u.id,
      });
    }
    if ((!damage && u.hp < hp) || u.blocked) {
      push(
        names[u.kind] +
          (u.blocked ? " blocked" : " −" + Math.ceil(hp - u.hp) + " HP"),
        u,
        { tag: "unit", id: u.id },
      );
    }
  }
  for (const f of before.planes) {
    const plane = g.air.fighters.find((v) => v.id === f.id);
    if (plane?.transit && plane.transit.to !== f.destination) {
      const to = plane.transit.to;
      const point = basePosition(g, to);
      const label =
        to < 0
          ? g.cities.find((c) => cityBase(c.tile) === to)?.name
          : "Carrier #" + to;
      if (point) {
        push(
          (plane.model === "awacs" ? "AWACS " : "Fighter ") +
            f.id +
            " diverted to " +
            label,
          point,
        );
      }
    }
    if (
      f.home &&
      !g.air.fighters.some((v) => v.id === f.id) &&
      !hits.some(
        (h) =>
          h.destroyed &&
          h.target.own &&
          h.target.kind === "plane" &&
          h.target.id === f.id,
      )
    ) {
      push(
        (f.model === "awacs" ? "AWACS " : "Fighter ") + f.id + " lost · Base",
        f.home,
      );
    }
  }
  for (const u of g.units) {
    if (!u.team && !before.fleet.has(u.id)) {
      push(names[u.kind] + " ready", u, { tag: "unit", id: u.id });
    }
  }
  for (const u of g.units) {
    const reason = pendingAlerts.get(u.id);
    if (reason) {
      push(names[u.kind] + " · " + reason, u, { tag: "unit", id: u.id });
    }
  }
  return entries;
}
