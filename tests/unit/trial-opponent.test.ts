import { linked } from "../../src/game/fleet";
import { test, expect } from "bun:test";
import {
  create,
  tick,
  unitRepair,
  type Unit,
  type JobKind,
} from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import { expand } from "../../src/game/domination";

function setup() {
  const g = create("domination", 13, {
    ...defaults,
    trials: true,
    markers: false,
  });
  const fleet = g.units.filter((u) => u.team === 1);
  const find = (kind: Unit["kind"]) => fleet.find((u) => u.kind === kind)!;
  // The second escort makes the opening fleet large enough to consider logistics.
  find("frigate").kind = "destroyer";
  const home = g.cities.at(-1)!;
  const count = (kind: JobKind) =>
    g.cities.flatMap((c) => c.jobs.filter((j) => j.kind === kind)).length;
  const tile = (x: number) => g.grid.tiles[g.grid.id(x, 10)];
  function place(u: Unit, x: number) {
    u.x = tile(x).x;
    u.z = tile(x).z;
  }
  const memory = g.op!.computerIntel!;
  memory.contacts.clear();
  memory.ports.clear();
  return { g, home, memory, find, count, tile, place };
}
test("only a deployed tank causes a landing purchase and a busy yard cannot duplicate it", () => {
  const { g, find, count, place } = setup();
  g.cash[1] = 100;
  place(find("armor"), 30);
  tick(g, 0.05, "turn");
  expect(count("landing")).toBe(1);
  const extra = g.cities[1];
  extra.team = 1;
  extra.level = 2;
  g.time = 10;
  tick(g, 0.05, "turn");
  expect(count("landing")).toBe(1);
});
test("damaged fleet prioritizes a supply ship while scarce funds still buy an escort", () => {
  for (const credits of [24, 30]) {
    const { g, find, count } = setup();
    g.cash[1] = credits;
    find("carrier").hp = 50;
    tick(g, 0.05, "turn");
    expect(count(credits === 30 ? "supply" : "destroyer")).toBe(1);
    expect(g.cash[1]).toBe(0);
  }
});
test("a full airfield level is insufficient without a known objective or contact", () => {
  for (const spotted of [false, true]) {
    const { g, home, memory, count } = setup();
    g.cash[1] = 100;
    home.level = 4;
    home.buildings.push("aviation");
    if (spotted) {
      const { x, z } = g.grid.tiles[home.tile];
      memory.contacts.set(2, { kind: "carrier", x, z, seen: g.time });
    }
    tick(g, 0.05, "turn");
    expect(count("bomber")).toBe(Number(spotted));
  }
});
test("a near-affordable bomber can defer purchases for only one consecutive turn", () => {
  const { g, home, memory, count } = setup();
  home.level = 4;
  home.buildings.push("aviation");
  const report = () =>
    memory.contacts.set(2, {
      kind: "carrier",
      ...g.grid.tiles[home.tile],
      seen: g.time,
    });
  g.cash[1] = 44;
  report();
  tick(g, 0.05, "turn");
  expect(g.cash[1]).toBe(44);
  g.time = 10;
  g.op!.contest!.round = 1;
  report();
  tick(g, 0.05, "turn");
  expect(count("destroyer") + count("landing")).toBe(1);
});
test("support ships choose a charted station near their client and stop when in range", () => {
  for (const kind of ["landing", "supply"] as const) {
    const { g, find, tile, place, memory } = setup();
    const escort = find("submarine");
    escort.kind = kind;
    const client = find(kind === "landing" ? "armor" : "carrier");
    client.hp = 50;
    place(escort, 30);
    place(client, 38);
    client.path = [tile(39).id];
    const nearby = new Set([tile(37).id]);
    memory.chart = nearby;
    const destinations: number[] = [];
    const step = () =>
      expand(g, g.op!.contest!, [escort, client], (u, i) => {
        if (u === escort) destinations.push(i);
        return true;
      });
    step();
    expect(destinations).toEqual([tile(37).id]);
    place(escort, 37);
    escort.path = [tile(32).id];
    step();
    expect(escort.path).toEqual([]);
    expect(destinations).toHaveLength(1);
  }
});
test("a safe supply rendezvous pauses movement for actual repairs without trapping far clients", () => {
  const { g, find, place, tile, memory } = setup();
  const supply = find("submarine");
  supply.kind = "supply";
  const client = find("carrier");
  client.hp = 55;
  place(client, 33);
  place(supply, 31);
  memory.chart.add(tile(36).id);
  const step = () => expand(g, g.op!.contest!, [client, supply], () => true);
  client.path = [36, 37, 38].map((x) => tile(x).id);
  step();
  expect(client.path).toEqual([]);
  expect(unitRepair(g, client)).toBe(20);
  place(supply, 28);
  client.path = [36, 37, 38].map((x) => tile(x).id);
  step();
  expect(client.path.length).toBe(3);
});

test("solo carriers wait for their cruiser, then sail with cover while capture ships expand", () => {
  for (const trials of [true, false]) {
    const g = create("domination", 13, { ...defaults, trials, seed: 1 });
    const red = g.units.filter((u) => u.team === 1);
    const carrier = red.find((u) => u.kind === "carrier")!;
    const cruiser = red.find((u) => u.kind === "cruiser")!;
    const start = { x: carrier.x, z: carrier.z };
    tick(g, 0.05, "turn");
    expect(cruiser.leader).toBe(carrier.id);
    expect(
      red
        .filter((u) => u.kind === "frigate" || u.kind === "destroyer")
        .every((u) => u.leader === null),
    ).toBeTrue();
    for (let n = 1; n < 200; n++) tick(g, 0.05, "turn");
    expect(linked(g, carrier)).toBeTrue();
    for (let n = 0; n < 200; n++) tick(g, 0.05, "turn");
    expect(
      Math.hypot(carrier.x - start.x, carrier.z - start.z),
    ).toBeGreaterThan(1);
    expect(cruiser.leader).toBe(carrier.id);
  }
});
test("the computer shares a visible target without breaking formation", () => {
  const { g, find, place } = setup();
  const carrier = find("carrier"),
    cruiser = find("cruiser");
  const target = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  place(carrier, 30);
  place(cruiser, 32);
  place(target, 34);
  tick(g, 0.05, "turn");
  expect(cruiser.leader).toBe(carrier.id);
  for (const ship of [carrier, cruiser]) {
    expect(ship.target).toBe(target.id);
    expect(ship.targetMode).toBe("salvo");
  }
});
test("a second human never has ships assigned to a fleet automatically", () => {
  const g = create("domination", 13, { ...defaults }, "human");
  tick(g, 0.05, "turn");
  expect(g.units.every((u) => u.leader === null)).toBeTrue();
});

test("a passing carrier leaves the Crown defender on station", () => {
  const g = create("domination", 13, { ...defaults, format: "crown" });
  const crown = g.op!.contest!.objectives[0];
  crown.team = 1;
  const ships = g.units.filter((u) => u.team === 1);
  const defender = ships.find((u) => u.kind === "destroyer")!;
  const carrier = ships.find((u) => u.kind === "carrier")!;
  const water = g.grid.neighbors[crown.tile]
    .map((i) => g.grid.tiles[i])
    .filter((t) => !t.land);
  defender.x = water[0].x;
  defender.z = water[0].z;
  const nearby =
    g.grid.tiles[
      g.grid.neighbors[water[0].id].find((i) => !g.grid.tiles[i].land)!
    ];
  carrier.x = nearby.x;
  carrier.z = nearby.z;
  // Leave two independent capturers elsewhere, so recruitment is possible.
  ships.find((u) => u.kind === "cruiser")!.kind = "destroyer";
  tick(g, 0.05, "turn");
  expect(defender.leader).toBeNull();
  expect(defender.path).toHaveLength(0);
});
