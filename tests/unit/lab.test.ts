import { describe, expect, test } from "bun:test";
import { create, tick } from "../../src/game/isles";
import { defaults, generateMap } from "../../src/game/archipelago-map";
import {
  expand,
  turnIncome,
  resolveDomination,
} from "../../src/game/domination";
import { updateSupply } from "../../src/game/supply";
import { setSonar } from "../../src/game/missions";
import {
  applyCrownRules,
  experiment,
  victoryTarget,
} from "../../src/game/experiments";

test("regional shapes are reproducible, distinct and leave ports accessible", () => {
  const shapes = new Set<string>();
  for (const layout of ["atolls", "fjords", undefined] as const) {
    const options = { ...defaults, layout, seed: 2, size: "large" as const };
    const { map, cities } = generateMap(options);
    const signature = map.islands.map((t) => t.id).join();
    expect(
      generateMap(options)
        .map.islands.map((t) => t.id)
        .join(),
    ).toBe(signature);
    shapes.add(signature);
    expect(
      cities.every(
        (c) =>
          map.neighbors[c.tile].filter((i) => !map.tiles[i].land).length >= 2,
      ),
    ).toBe(true);
  }
  expect(shapes.size).toBe(3);
});
// Lock the fixture while the live playtest numbers change.
describe("Crown rules", () => {
  const fixture = {
    target: 150,
    base: 5,
    extraRoute: 1,
    cap: 10,
    cutOff: 1,
    neutralTurns: 2,
    captureTurns: 3,
  };
  function fjords(trials = true) {
    const g = create(
      "domination",
      13,
      { ...defaults, layout: "fjords", format: "crown", trials },
      "human",
    );
    const d = g.op!.contest!;
    applyCrownRules(d, fixture);
    const port = d.objectives[0];
    port.team = 0;
    const supply = () => updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
    supply();
    return { g, d, port, supply };
  }

  test("local tuning is atomic and applies without resetting the match", () => {
    const { g, d } = fjords();
    const other = fjords();
    d.points[0] = 20;
    expect(applyCrownRules(d, fixture)).toBeFalse();
    expect(applyCrownRules(d, { ...fixture, base: -1 })).toBeFalse();
    expect(applyCrownRules(d, { ...fixture, base: 5.5 })).toBeFalse();
    expect(applyCrownRules(d, { ...fixture, cap: 4 })).toBeFalse();
    expect(applyCrownRules(d, { ...fixture, cutOff: 6 })).toBeFalse();
    expect(
      applyCrownRules(d, { ...fixture, neutralTurns: 3, captureTurns: 3 }),
    ).toBeFalse();
    expect(applyCrownRules(d, { target: 180 })).toBeFalse();
    expect(d.rules).toEqual(fixture);
    expect(
      applyCrownRules(d, { ...fixture, target: 180, base: 7, cap: 11 }),
    ).toBeTrue();
    expect(Object.isFrozen(d.rules)).toBeTrue();
    expect(victoryTarget("crown", d.rules)).toBe(180);
    expect(victoryTarget("trade", d.rules)).toBe(100);
    expect(other.d.rules).toEqual(fixture);
    expect(turnIncome(other.g, other.d, 0)).toBe(5);
    g.time = 10;
    resolveDomination(g, d, 0.05);
    expect(d.points[0]).toBe(27);
  });
  test("Crown counts open partner ports up to 10 and wins at 150", () => {
    const { g, d, port, supply } = fjords();
    expect(d.objectives).toHaveLength(1);
    d.points[0] = 95;
    g.time = 10;
    resolveDomination(g, d, 0.05);
    resolveDomination(g, d, 0.05);
    expect(d.points[0]).toBe(100);
    expect(g.winner).toBeNull();
    port.level = 2;
    let n = 1;
    for (const c of g.cities.filter((c) => c.team === -1)) {
      c.team = 0;
      supply();
      expect(d.network.crownPartners.size).toBe(++n);
      expect(turnIncome(g, d, 0)).toBe(Math.min(10, 4 + n));
    }
    expect(n).toBeGreaterThan(6);
    d.points[0] = 140;
    g.time = 20;
    resolveDomination(g, d, 0.05);
    expect(g.winner).toBe(0);
  });
  test("a blockade immediately reduces Crown income despite reserves", () => {
    const { g, d, port, supply } = fjords();
    const ship = g.units.find((u) => u.team && u.kind === "destroyer")!;
    g.units = [ship];
    supply();
    const lane = g.lanes!.get(port.tile)!;
    const p = g.grid.tiles[lane.path[Math.floor(lane.path.length / 2)]];
    ship.x = p.x;
    ship.z = p.z;
    expect(setSonar(g, ship.id, true, 1)).toBeTrue();
    expect(lane.blockedAt).not.toBeNull();
    expect(lane.reserve).toBeGreaterThan(0);
    expect(turnIncome(g, d, 0)).toBe(1);
  });
  for (const trials of [true, false]) {
    test(`Crown contention, neutralization and takeover with trials=${trials}`, () => {
      const { g, d, port } = fjords(trials);
      const ships = [0, 1].map((t) =>
        g.units.find((u) => u.team === t && u.kind === "destroyer")!,
      );
      g.units = ships;
      const p =
        g.grid.tiles[
          g.grid.neighbors[port.tile].find((n) => !g.grid.tiles[n].land)!
        ];
      for (const ship of ships) {
        ship.x = p.x;
        ship.z = p.z;
        ship.stance = "hold";
      }
      function turn() {
        for (let i = 0; i < 200; i++) tick(g, 0.05, "turn");
      }
      expect(turnIncome(g, d, 0)).toBe(0);
      turn();
      expect(port.progress).toBe(0);
      expect(d.points[0]).toBe(0);
      g.units = [ships[1]];
      turn();
      expect(port.team).toBe(0);
      turn();
      expect(port.team).toBe(-1);
      turn();
      expect(port.team).toBe(1);
      g.units = [];
      turn();
      turn();
      expect(port.team).toBe(-1);
      expect(port.progress).toBe(0);
    });
  }
});
test("trading league counts ordinary connected ports and excludes the first", () => {
  const g = create("domination", 13, { ...defaults, format: "trade" }),
    d = g.op!.contest!;
  expect(turnIncome(g, d, 0)).toBe(0);
  const c = g.cities[1];
  c.team = 0;
  expect(c.star).toBe(false);
  updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  expect(turnIncome(g, d, 0)).toBe(1);
  const ship = g.units.find((u) => u.team && u.kind === "destroyer")!;
  g.units = [ship];
  const lane = g.lanes!.get(c.tile)!;
  const p = g.grid.tiles[lane.path[Math.floor(lane.path.length / 2)]];
  ship.x = p.x;
  ship.z = p.z;
  expect(setSonar(g, ship.id, true, 1)).toBeTrue();
  expect(lane.reserve).toBeGreaterThan(0);
  expect(lane.blockedAt).not.toBeNull();
  expect(turnIncome(g, d, 0)).toBe(0);
});
test("only the solo opponent surveys, leaving both human seats untouched", () => {
  for (const opponent of ["human", "computer"] as const) {
    const g = create("domination", 13, defaults, opponent);
    tick(g, 0.05, "turn");
    expect(!!g.op?.computerIntel).toBe(opponent === "computer");
    for (const f of g.air.fighters.filter((f) => f.model === "awacs"))
      expect(!!f.orbit).toBe(opponent === "computer" && f.team === 1);
  }
  expect(experiment(new URLSearchParams("format=bad")).format).toBe(
    "domination",
  );
});

test("the computer leaves a defender at its scoring island", () => {
  const g = create("domination", 13, { ...defaults, format: "crown" }),
    d = g.op!.contest!;
  const c = d.objectives[0];
  c.team = 1;
  const ship = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const p =
    g.grid.tiles[g.grid.neighbors[c.tile].find((n) => !g.grid.tiles[n].land)!];
  ship.x = p.x;
  ship.z = p.z;
  ship.waypoint = 0;
  expand(g, d, [ship], () => {
    throw Error("left the crown");
  });
  expect(ship.waypoint).toBeNull();
});

test("alternate victory rules are public for solo games, including direct links", () => {
  for (const format of ["crown", "trade"] as const) {
    const params = new URLSearchParams({ format });
    for (const host of [
      "localhost",
      "tidefront.localhost",
      "127.0.0.1",
      "[::1]",
    ])
      expect(experiment(params, host).format).toBe(format);
    for (const host of [
      "",
      "tidefront.example",
      "localhost.example",
      "evil-localhost",
    ])
      expect(experiment(params, host).format).toBe(format);
  }
});

test("Trading League shares a passage until a southern hub bypasses the blockade", () => {
  const g = create("domination", 13, {
    ...defaults,
    format: "trade",
    size: "compact",
    layout: "atolls",
    seed: 178,
    trials: true,
  });
  const d = g.op!.contest!;
  expect(g.cities).toHaveLength(9);
  for (const c of g.cities.slice(1, 5)) c.team = 0;
  const ship = g.units.find((u) => u.team && u.kind === "destroyer")!;
  g.units = [ship];
  const refresh = () => updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  refresh();
  expect(turnIncome(g, d, 0)).toBe(4);
  const north = g.lanes!.get(g.cities[2].tile)!;
  const pass = north.path.find((i) => i % g.grid.width === 22)!;
  expect(g.grid.tiles[pass].littoral).toBeFalse();
  expect(g.lanes!.get(g.cities[4].tile)!.path).toContain(pass);
  ship.x = g.grid.tiles[pass].x;
  ship.z = g.grid.tiles[pass].z;
  expect(setSonar(g, ship.id, true, 1)).toBeTrue();
  expect(turnIncome(g, d, 0)).toBe(2);
  g.cities[3].level = 2;
  refresh();
  expect(turnIncome(g, d, 0)).toBe(4);
  expect(d.network.routes.filter((r) => r.blockedAt !== null)).toHaveLength(2);
});

test("a solo seed owns its rules and combat cursor independently of other games", () => {
  const options = { ...defaults, format: "domination" as const };
  const first = create("domination", 13, options);
  const second = create("domination", 13, options);
  options.ports = 13;
  expect(first.op!.contest!.options.ports).toBe(defaults.ports);
  const expected = Array.from({ length: 8 }, () => first.air.roll());
  expect(Array.from({ length: 8 }, () => second.air.roll())).toEqual(expected);
});
