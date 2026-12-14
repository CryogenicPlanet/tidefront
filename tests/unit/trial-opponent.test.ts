import { patrol, visible } from "../../src/game/missions";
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

test("an established fleet invests out of normal cash while a lone escort gets reinforcements", () => {
  for (const lone of [false, true]) {
    const { g, count, find } = setup();
    if (lone) find("destroyer").kind = "cruiser";
    g.op!.contest!.round = 3;
    g.time = 30;
    g.cash[1] = 24;
    tick(g, 0.05, "turn");
    expect(count(lone ? "destroyer" : "factory")).toBe(1);
    expect(g.cash[1]).toBe(lone ? 0 : 8);
  }
});

test("an interrupted route sends one destroyer to charted water without leaking the blocker", () => {
  const { g, memory, home, tile, place } = setup();
  const d = g.op!.contest!;
  const ships = g.units.filter((u) => u.team === 1 && u.kind === "destroyer");
  const path = [15, 16, 17, 18, 19].map((x) => tile(x).id);
  memory.chart = new Set(path);
  d.network.connected.add(home.tile);
  for (const blockedAt of [path[0], path[4]]) {
    d.network.routes = [
      { team: 1, source: home.tile, port: g.cities[1].tile, path, blockedAt },
    ];
    ships.forEach((u, i) => place(u, 28 + i));
    const orders: number[] = [];
    expand(g, d, ships, (_, t) => {
      orders.push(t);
    });
    expect(orders.filter((i) => path.includes(i))).toEqual([path[2]]);
  }
});

test("a raider needs charted shipping and releases its hold when the route disappears", () => {
  const { g, memory, find, tile, place } = setup();
  const d = g.op!.contest!;
  const sub = find("submarine");
  place(sub, 24);
  const source = g.cities[0].tile,
    port = g.cities[1].tile;
  const path = [tile(24).id];
  const plan = () => expand(g, d, [sub], () => false);
  d.network.routes = [{ team: 0, source, port, path, blockedAt: null }];
  memory.chart.clear();
  memory.ports.set(source, { team: 0, level: 2 });
  memory.ports.set(port, { team: 0, level: 1 });
  plan();
  expect(sub.blockading).toBeFalse();
  memory.chart.add(path[0]);
  plan();
  expect(sub.blockading).toBe("covert");
  expect(sub.stance).toBe("hold");
  d.network.routes = [];
  plan();
  expect(sub.blockading).toBeFalse();
  expect(sub.stance).toBe("auto");
});

test("a threatened capital keeps its nearby defender instead of sending it exploring", () => {
  const { g, home, find } = setup();
  const u = find("destroyer");
  const t =
    g.grid.tiles[
      g.grid.neighbors[home.tile].find((i) => !g.grid.tiles[i].land)!
    ];
  u.x = t.x;
  u.z = t.z;
  u.path = [0];
  home.progress = 0.4;
  expand(g, g.op!.contest!, [u], () => {
    throw Error("abandoned capital");
  });
  expect(u.path).toEqual([]);
});

test("distant sightings allow scouting but the carrier keeps its defensive wing on station", () => {
  for (const phase of [0, 1]) {
    const { g, find, place } = setup();
    const carrier = find("carrier");
    const contact = g.units.find((u) => !u.team && u.kind === "destroyer")!;
    place(carrier, 32);
    place(contact, 8);
    place(find("destroyer"), 9);
    g.units = [carrier, contact, find("destroyer")];
    g.time = phase * 10;
    expect(visible(g, contact, 1)).toBeTrue();
    patrol(g, () => false);
    expect(g.air.defense.has(carrier.id)).toBe(phase === 1);
    expect(g.air.fighters.some((f) => f.home === carrier.id && !!f.scout)).toBe(
      phase === 0,
    );
  }
});
