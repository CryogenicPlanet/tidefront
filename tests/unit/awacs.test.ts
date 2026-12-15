import { sampleFlights } from "../../src/multiplayer/flight-replay";
import { match, world } from "../../src/multiplayer/duel";
import { expect, test } from "bun:test";
import { create, buy, tick, rush } from "../../src/game/isles";
import {
  moveAwacs,
  awacsSight,
  patrolRange,
  cityBase,
  setOrbit,
  available,
  slotCount,
  canRebase,
  rebase,
  refreshBases,
  advanceAir,
  recordFlights,
  recoverFighters,
} from "../../src/game/air";
import { sources, scout, scoutPosition } from "../../src/game/missions";

test("AWACS is a 60-credit support aircraft with its own berth on a full carrier", () => {
  const g = create("domination"),
    home = g.cities[0],
    deck = g.units[0];
  g.cash[0] = 59;
  expect(buy(g, home.tile, "awacs")).toBeFalse();
  g.cash[0] = 130;
  expect(buy(g, home.tile, "awacs")).toBeTrue();
  expect(g.cash[0]).toBe(70);
  expect(home.jobs[0].remaining).toBe(20);
  expect(rush(g, home, 0)).toBeTrue();
  const plane = g.air.fighters.at(-1)!;
  expect(plane.model).toBe("awacs");
  expect(plane.home).toBe(cityBase(home.tile));
  expect(available(g, plane.home)).not.toContain(plane);
  expect(scout(g, plane.id, home.tile)).toBeFalse();
  expect(slotCount(g, deck.id)).toBe(3);
  expect(rebase(g, plane.id, deck.id)).toBeFalse();
  g.air.fighters = g.air.fighters.filter(
    (f) => f.home !== deck.id || f.model !== "awacs",
  );
  expect(rebase(g, plane.id, deck.id)).toBeTrue();
  expect(setOrbit(g, plane, true)).toBeFalse();
  for (let i = 0; i < 200; i++) tick(g, 0.05);
  expect(plane.home).toBe(deck.id);
  expect(setOrbit(g, plane, true)).toBeTrue();
  expect(canRebase(g, plane.id, cityBase(home.tile))).toBeFalse();
  g.time += 2;
  expect(sources(g, 0).some((s) => s.radius === 13 * Math.sqrt(3))).toBeTrue();
  expect(available(g, deck.id)).toHaveLength(3);
  expect(setOrbit(g, plane, false)).toBeTrue();
  expect(sources(g, 0).some((s) => s.radius === 13 * Math.sqrt(3))).toBeFalse();
});

test("only airborne interception damages an orbiting AWACS and it cannot heal on patrol", () => {
  const g = create("domination"),
    carrier = g.units[0],
    enemy = g.units[6],
    escort = g.units[7];
  const plane = g.air.fighters.find(
    (f) => f.home === carrier.id && f.model === "awacs",
  )!;
  expect(setOrbit(g, plane, true)).toBeTrue();
  escort.x = carrier.x + 4;
  escort.z = carrier.z;
  g.time = 2;
  advanceAir(g);
  expect(plane.hp).toBe(100);
  enemy.x = carrier.x + 7;
  enemy.z = carrier.z;
  g.air.defense.add(enemy.id);
  for (const t of [3, 4, 5, 6, 10]) {
    g.time = t;
    recordFlights(g);
    advanceAir(g);
    refreshBases(g);
  }
  expect(plane.hp).toBe(50);
  recoverFighters(g);
  expect(plane.hp).toBe(50);
  for (const t of [11, 12]) {
    g.time = t;
    advanceAir(g);
    refreshBases(g);
  }
  expect(g.air.fighters).not.toContain(plane);
});

test("an airborne AWACS holds after carrier loss until a friendly berth opens", () => {
  const g = create("domination"),
    carrier = g.units[0],
    city = g.cities[0];
  const plane = g.air.fighters.find(
    (f) => f.home === carrier.id && f.model === "awacs",
  )!;
  expect(setOrbit(g, plane, true)).toBeTrue();
  g.time = 2;
  g.units = g.units.filter((u) => u !== carrier);
  city.level = 1;
  refreshBases(g);
  expect(plane.orbit).not.toBeNull();
  expect(sources(g, 0).some((s) => s.radius === 13 * Math.sqrt(3))).toBeTrue();
  city.level = 2;
  refreshBases(g);
  expect(plane.transit?.to).toBe(cityBase(city.tile));
  g.time += 10;
  refreshBases(g);
  expect(plane.home).toBe(cityBase(city.tile));
  expect(plane.hp).toBe(100);
  expect(g.air.fighters).toContain(plane);
});

test("AWACS moves its sight gradually, holds the chosen hex and can patrol again from there", () => {
  const g = create("domination"),
    deck = g.units[0];
  const f = g.air.fighters.find(
    (f) => f.home === deck.id && f.model === "awacs",
  )!;
  const next = g.grid.tiles[g.grid.id(12 + patrolRange, 36)];
  expect(moveAwacs(g, f, next.id + 1)).toBeFalse();
  expect(f.orbit).toBeNull();
  expect(moveAwacs(g, f, next.id)).toBeTrue();
  expect(moveAwacs(g, f, next.id + 1)).toBeFalse();
  g.time = 5;
  expect(scoutPosition(g, f)!.x).toBeCloseTo((next.x + deck.x) / 2);
  g.time = 10;
  deck.x -= 3;
  refreshBases(g);
  const source = sources(g, 0).find(
    (s) => s.radius === Math.sqrt(3) * awacsSight,
  )!;
  expect(source.x).toBeCloseTo(next.x);
  expect(source.z).toBeCloseTo(next.z);
  expect(moveAwacs(g, f, next.id + 7)).toBeTrue();
  g.time = 20;
  expect(scoutPosition(g, f)!.x).toBeCloseTo(g.grid.tiles[next.id + 7].x);
  expect(setOrbit(g, f, false)).toBeTrue();
  expect(f.transit?.to).toBe(deck.id);
  expect(f.orbit).toBeNull();
  g.time += 10;
  refreshBases(g);
  expect(f.transit).toBeNull();
});

test("both Domination flagships open with a stowed AWACS and a full wing", () => {
  for (const opponent of ["human", "computer"] as const) {
    const g = create("domination", 13, undefined, opponent);
    for (const team of [0, 1] as const) {
      const deck = g.units.find((u) => u.id === g.op!.flagships[team])!;
      const planes = g.air.fighters.filter(
        (f) => f.team === team && f.model === "awacs",
      );
      expect(planes).toHaveLength(1);
      expect(planes[0].home).toBe(deck.id);
      expect(available(g, deck.id)).toHaveLength(3);
      expect(scoutPosition(g, planes[0])).toBeUndefined();
      expect(sources(g, team)).not.toContainEqual(
        expect.objectContaining({
          x: deck.x,
          z: deck.z,
          radius: awacsSight * Math.sqrt(3),
        }),
      );
      const tile = g.grid.nearest(
        deck.x + (team ? -1 : 1) * 13 * Math.sqrt(3),
        deck.z,
      );
      const intel = team ? g.op!.eastIntel : g.op!;
      if (intel) expect(intel.chart.has(tile.id)).toBeFalse();
      expect(moveAwacs(g, planes[0], tile.id, team)).toBeTrue();
    }
  }
  expect(
    create("hunt").air.fighters.some((f) => f.model === "awacs"),
  ).toBeFalse();
});

test("patrol hops use current position, with a live 28-hex limit from the deck", () => {
  const g = world(178, 3),
    deck = g.units[0],
    f = g.air.fighters.find((p) => p.home === deck.id && p.model === "awacs")!;
  const target = (dx: number) => g.grid.id(12 + dx, 36);
  expect(moveAwacs(g, f, target(14))).toBeTrue();
  g.time = 10;
  expect(moveAwacs(g, f, target(28))).toBeTrue();
  g.time = 20;
  expect(moveAwacs(g, f, target(29))).toBeFalse();
  const m = match(g),
    v = m.view(0);
  expect(
    m.submitPlan(0, v.round, [
      {
        kind: "patrol",
        id: v.planes.find((p) => p.model === "awacs")!.id,
        tile: target(29),
      },
    ]),
  ).toEqual({
    _tag: "Rejected",
    message: expect.stringContaining("Invalid order"),
  });
  deck.x -= 3 * Math.sqrt(3);
  expect(scoutPosition(g, f)!.x).toBeCloseTo(g.grid.tiles[target(25)].x);
  expect(sources(g, 0).find((s) => s.airborne)!.x).toBeCloseTo(
    g.grid.tiles[target(25)].x,
  );
  expect(moveAwacs(g, f, target(10))).toBeFalse();
  expect(moveAwacs(g, f, target(11))).toBeTrue();
});
test("an airfield patrol cannot leapfrog across the map", () => {
  const g = world(178, 3),
    c = g.cities[0];
  g.cash[0] = 200;
  expect(buy(g, c.tile, "awacs")).toBeTrue();
  expect(rush(g, c, 0)).toBeTrue();
  const f = g.air.fighters.at(-1)!;
  for (const n of [14, 28]) {
    expect(moveAwacs(g, f, c.tile + n)).toBeTrue();
    g.time += 10;
  }
  expect(moveAwacs(g, f, c.tile + 29)).toBeFalse();
});

test("lost home leaves the patrol visible to its owner but unavailable for new orders", () => {
  const g = world(178, 3),
    deck = g.units[0],
    f = g.air.fighters.find((p) => p.model === "awacs" && p.home === deck.id)!;
  expect(setOrbit(g, f, true)).toBeTrue();
  g.units = g.units.filter((u) => u !== deck);
  g.cities[0].level = 1;
  refreshBases(g);
  const m = match(g),
    v = m.view(0),
    p = v.planes.find((x) => x.model === "awacs")!;
  expect(p.ready).toBeFalse();
  expect(
    m.submitPlan(0, v.round, [
      { kind: "patrol", id: p.id, tile: g.cities[0].tile },
    ]),
  ).toEqual({
    _tag: "Rejected",
    message: expect.stringContaining("Invalid order"),
  });
});

test("home orbit recall continues from the airborne pose and completes a landing", () => {
  const g = create("domination");
  const f = g.air.fighters.find(
    (f) => f.model === "awacs" && f.team === 0 && f.home >= 0,
  )!;
  expect(setOrbit(g, f, true)).toBeTrue();
  expect(setOrbit(g, f, false)).toBeTrue();
  expect(f.transit).toBeNull();
  expect(setOrbit(g, f, true)).toBeTrue();
  g.time = 12;
  const pose = (time: number) =>
    sampleFlights(g, 0, time, (id) => id).find((p) => p.id === f.id)!;
  const before = pose(g.time);
  expect(setOrbit(g, f, false)).toBeTrue();
  expect(f.transit?.to).toBe(f.home);
  const recalled = pose(g.time);
  for (const axis of ["x", "y", "z", "lift", "size"] as const)
    expect(recalled[axis]).toBeCloseTo(before[axis], 6);
  expect(pose(21).lift).toBeLessThan(1);
  g.time = 22;
  refreshBases(g);
  expect(f.transit).toBeNull();
  expect(pose(g.time)).toBeUndefined();
});
