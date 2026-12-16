import { logHit, seatDamage } from "../../src/game/damage-log";
import { spawn, tick } from "../../src/game/isles";
import { cityBase } from "../../src/game/air";
import { commissionDrone, updateDrones } from "../../src/game/ornithopter";
import { defaults } from "../../src/game/archipelago-map";
import { describe, expect, test } from "bun:test";
import { parseOnOff, parseSkyMode } from "../../src/client/preferences";
import {
  buildTurnRecapEntries,
  captureTurnSnapshot,
  formatParticipantName,
} from "../../src/client/turn-recap";
import type { JobKind } from "../../src/game/isles";
import { world } from "../../src/multiplayer/duel";

const unitNames: Record<JobKind, string> = {
  tower: "Observation tower",
  walls: "Walls + coastal guns",
  repairWalls: "Repair walls",
  battery: "Missile battery",
  depot: "Supply depot",
  market: "Trade port",
  shipyard: "Shipyard",
  aviation: "Airfield works",
  factory: "Factory",
  submarine: "Submarine",
  supply: "Supply ship",
  landing: "Landing ship",
  frigate: "Frigate",
  battleship: "Battleship",
  cruiser: "Cruiser",
  armor: "Tank",
  carrier: "Carrier",
  destroyer: "Destroyer",
  upgrade: "Upgrade",
  awacs: "AWACS",
  interceptor: "Interceptor",
  bomber: "Stealth bomber",
  fighter: "Multirole fighter",
};

describe("preferences decoding", () => {
  test("parseSkyMode accepts known sky modes and falls back to day", () => {
    expect(parseSkyMode("day")).toBe("day");
    expect(parseSkyMode("sunset")).toBe("sunset");
    expect(parseSkyMode("moon")).toBe("moon");
    expect(parseSkyMode("cycle")).toBe("cycle");
    expect(parseSkyMode("invalid")).toBe("day");
  });

  test("parseOnOff decodes explicit on/off literals only", () => {
    expect(parseOnOff("on")).toBe(true);
    expect(parseOnOff("off")).toBe(false);
    expect(parseOnOff("true")).toBeUndefined();
  });
});

describe("turn recap", () => {
  test("formatParticipantName renders side, model, port, and unknown participants", () => {
    expect(formatParticipantName(null, unitNames)).toBe("Unknown attacker");
    expect(
      formatParticipantName({ own: true, kind: "defense" }, unitNames),
    ).toBe("Your fleet defense");
    expect(
      formatParticipantName(
        { own: false, kind: "port", name: "Meridian" },
        unitNames,
      ),
    ).toBe("Meridian");
    expect(
      formatParticipantName(
        { own: true, kind: "plane", model: "multirole", id: 7 },
        unitNames,
      ),
    ).toBe("Your Multirole fighter #7");
  });

  test("buildTurnRecapEntries detects captures, repairs, and pending alerts", () => {
    const g = world(178, 4);
    const before = captureTurnSnapshot(g);
    const neutral = g.cities.find((c) => c.team === -1);
    const destroyer = g.units.find(
      (u) => u.team === 0 && u.kind === "destroyer",
    );
    expect(neutral).toBeDefined();
    expect(destroyer).toBeDefined();
    if (!neutral || !destroyer) return;

    neutral.team = 0;
    destroyer.hp = Math.min(destroyer.max, destroyer.hp + 10);
    // Start below max in snapshot to verify repair detection
    const beforeWithHurt = {
      ...before,
      fleet: new Map([
        ...before.fleet,
        [destroyer.id, { u: destroyer, hp: destroyer.hp - 15 }],
      ]),
    };

    const entries = buildTurnRecapEntries({
      g,
      before: beforeWithHurt,
      crown: undefined,
      crownLabel: () => "",
      names: unitNames,
      pendingAlerts: new Map([[destroyer.id, "Blocked"]]),
    });

    expect(entries.some((e) => e.label === `Captured ${neutral.name}`)).toBe(
      true,
    );
    expect(entries.some((e) => e.label === "Destroyer repaired +15 HP")).toBe(
      true,
    );
    expect(entries.some((e) => e.label === "Destroyer · Blocked")).toBe(true);
  });
});

test("a sinking and a runway delivery produce one entry each, with the right cause", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const ship = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const port = g.cities.find((c) => c.team === 0)!;
  const attacker = g.units.find((u) => u.team === 1 && u.kind === "frigate")!;
  attacker.x = ship.x;
  attacker.z = ship.z;
  g.damageLog = [[], []];
  const before = captureTurnSnapshot(g);
  const hostedDroneId = g.air.drones.find((d) => d.home === ship.id)!.id;
  logHit(g, attacker, ship, ship, ship.hp, ship.hp, "Guns");
  ship.hp = 0;
  tick(g, 0.05, "turn");
  commissionDrone(g, 0, cityBase(port.tile));
  const fatal = g.damageLog[0].find(
    (h) => h.destroyed && h.target.kind === "unit" && h.target.id === ship.id,
  )!;
  expect(fatal.lostDrones).toEqual([hostedDroneId]);
  expect(formatParticipantName(fatal.source, unitNames)).toBe(
    "Enemy Frigate #" + attacker.id,
  );
  expect(g.damageLog[1].some((h) => h.lostDrones)).toBeFalse();
  const entries = buildTurnRecapEntries({
    g,
    before,
    crown: undefined,
    crownLabel: () => "",
    names: unitNames,
    pendingAlerts: new Map(),
  });
  expect(
    entries.filter((e) => e.label.startsWith("ASW drone")).map((e) => e.label),
  ).toEqual(["ASW drone 1 ready · " + port.name]);
});

test("swapping two drones between hosts never reports a fake repair or loss", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const port = g.cities.find((c) => c.team === 0)!;
  const cruiser = g.units.find((u) => !u.team && u.kind === "cruiser")!;
  const portBase = cityBase(port.tile);
  const a = g.air.drones.find((d) => d.home === cruiser.id)!;
  const b = commissionDrone(g, 0, portBase, { hp: 30 });
  a.hp = 100;
  const before = captureTurnSnapshot(g);
  // Swap homes between cruiser and port without healing either drone.
  a.home = portBase;
  b.home = cruiser.id;
  const entries = buildTurnRecapEntries({
    g,
    before,
    crown: undefined,
    crownLabel: () => "",
    names: unitNames,
    pendingAlerts: new Map(),
  });
  expect(entries.filter((e) => e.label.includes("ASW drone"))).toEqual([]);
});

test("a drone shootdown names its berth only to its owner and remaps private ship IDs", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const ship = g.units.find((u) => !u.team && u.kind === "cruiser")!;
  const attacker = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  attacker.x = ship.x;
  attacker.z = ship.z;
  g.damageLog = [[], []];
  logHit(
    g,
    attacker,
    { drone: ship, id: 7, host: ship.id, team: 0, slot: 1 },
    ship,
    35,
    30,
    "Deck guns",
  );
  const [hit] = seatDamage(
    g.damageLog[0],
    (id) => id + 100,
    (id) => id + 50,
  );
  expect(formatParticipantName(hit.target, unitNames)).toBe(
    "Your ASW drone 2 · Cruiser #" + (ship.id + 100),
  );
  expect(hit.target).toEqual({
    kind: "drone",
    own: true,
    ref: { id: 57, host: ship.id + 100, slot: 1, base: "Cruiser" },
  });
  expect(g.damageLog[1][0].target).toEqual({ kind: "drone", own: false });
});

test("M2: two port drones shot down in the same turn record distinct drone IDs with no false cause-unknown recap", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const port = g.cities.find((c) => c.team === 0)!;
  const base = cityBase(port.tile);
  const water = g.grid.neighbors[port.tile]
    .map((id) => g.grid.tiles[id])
    .find((t) => !t.land)!;
  const d1 = commissionDrone(g, 0, base, { hp: 30 });
  const d2 = commissionDrone(g, 0, base, { hp: 30 });
  d1.state = { mode: "patrol", tile: water.id, start: 0 };
  d2.state = { mode: "patrol", tile: water.id, start: 0 };
  spawn(g, 1, "frigate", water.id);
  g.damageLog = [[], []];
  const before = captureTurnSnapshot(g);
  g.time = 10.5;
  updateDrones(g, 10.45);
  const destroyedIds = g.damageLog[0]
    .filter((h) => h.destroyed && h.target.kind === "drone" && h.target.own)
    .map((h) => (h.target.kind === "drone" ? h.target.ref?.id : undefined));
  expect(destroyedIds).toEqual([d1.id, d2.id]);
  const entries = buildTurnRecapEntries({
    g,
    before,
    crown: undefined,
    crownLabel: () => "",
    names: unitNames,
    pendingAlerts: new Map(),
  });
  expect(entries.filter((e) => e.label.includes("cause unknown"))).toEqual([]);
  expect(entries.filter((e) => e.label.startsWith("ASW drone"))).toEqual([]);
});
