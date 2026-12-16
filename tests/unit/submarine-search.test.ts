import { test, expect } from "bun:test";
import { world, match } from "../../src/multiplayer/duel";
import { setBlockade, updateSupply } from "../../src/game/supply";
import { visible, intel } from "../../src/game/missions";
import {
  resolveSearch,
  echoes,
  signature,
} from "../../src/game/submarine-search";
import { order, engage, tick } from "../../src/game/isles";

function scenario() {
  const g = world(178, 6);
  const sub = g.units.find((u) => u.team === 1 && u.kind === "submarine")!;
  const ship = g.units[1];
  g.units = [sub, ship];
  const place = (u: typeof ship, x: number) => {
    const t = g.grid.tiles[g.grid.id(x, 36)];
    t.land = false;
    t.littoral = false;
    u.x = t.x;
    u.z = t.z;
    return t.id;
  };
  place(sub, 15);
  place(ship, 10);
  return { g, ship, sub, place };
}
test("public blockade closes all nearby routes, one ship contests, no sonar is switched on", () => {
  const { g, ship, sub, place } = scenario();
  const network = g.op!.contest!.network;
  const center = g.grid.id(15, 36);
  g.units = [sub];
  for (const x of [15, 17, 18, 19]) {
    const i = g.grid.id(x, 36);
    g.grid.tiles[i].land = false;
    network.routes.push({
      team: 0,
      source: g.cities[0].tile,
      port: g.cities[1].tile,
      path: [i],
      blockedAt: null,
    });
  }
  const closed = () => network.routes.map((r) => r.blockedAt !== null);
  const refresh = () => updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  expect(setBlockade(g, sub.id, true, 1, "area")).toBeTrue();
  expect(closed()).toEqual([true, true, true, false]);
  expect(sub.sonar).toBeFalse();
  expect(visible(g, sub)).toBeTrue();
  const deep = { ...ship, kind: "submarine" as const, submerged: true };
  place(deep, 13);
  g.units.push(deep);
  refresh();
  expect(visible(g, deep, 1)).toBeFalse();
  expect(closed()).toEqual([true, true, true, false]);
  g.units.pop();
  const cruiser = { ...ship, kind: "cruiser" as const };
  place(cruiser, 12);
  g.units.push(cruiser);
  refresh();
  expect(closed()).toEqual([false, false, false, false]);
  expect(visible(g, sub)).toBeTrue();
  place(cruiser, 11);
  refresh();
  expect(closed()).toEqual([true, true, true, false]);
  g.op.seats[1].intel.chart.add(center);
  expect(setBlockade(g, sub.id, true, 1)).toBeTrue();
  expect(closed()).toEqual([true, false, false, false]);
  expect(visible(g, sub)).toBeFalse();
  expect(order(g, sub.id, center + 1, 1)).toBeTrue();
  expect(sub.blockading).toBeFalse();
  expect(closed()).toEqual([false, false, false, false]);
});
test("uncertain contacts are stable per seat, have no unit id or target, and expire", () => {
  const { g, sub, ship } = scenario();
  const m = match(g);
  g.air.roll = () => 0.2;
  resolveSearch(g);
  const first = m.view(0);
  expect(first.echoes).toHaveLength(1);
  expect(first.echoes[0].tile).not.toBe(g.grid.nearest(sub.x, sub.z).id);
  expect(Object.keys(first.echoes[0]).sort()).toEqual([
    "radius",
    "strength",
    "tile",
  ]);
  expect(first.units.some((u) => u.kind === "submarine")).toBeFalse();
  expect(engage(g, ship.id, sub.id)).toBeFalse();
  expect(m.view(1).echoes).toEqual([]);
  intel(g);
  expect(m.view(0).echoes).toEqual(first.echoes);
  g.air.roll = () => 0.99;
  g.time += 10;
  resolveSearch(g);
  expect(echoes(g, 0)).toEqual([]);
  g.air.roll = () => 0;
  g.time += 10;
  resolveSearch(g);
  expect(visible(g, sub)).toBeTrue();
  g.time += 10;
  expect(visible(g, sub)).toBeFalse();
});
test("noise and stealth are independent and streaks clear at rest", () => {
  const { g, sub, place, ship } = scenario();
  const t = g.grid.nearest(sub.x, sub.z);
  const calm = signature(sub);
  t.littoral = true;
  expect(signature(sub).stealth).toBeGreaterThan(calm.stealth);
  const s = sub.search!;
  s.distance = 2;
  const slow = signature(sub);
  s.distance = 6;
  const fast = signature(sub);
  expect(fast.noise).toBeGreaterThan(slow.noise);
  resolveSearch(g);
  s.distance = 6;
  expect(signature(sub).noise).toBeGreaterThan(fast.noise);
  s.fired = true;
  expect(signature(sub).noise).toBeGreaterThan(fast.noise + 1);
  resolveSearch(g);
  resolveSearch(g);
  expect(signature(sub).noise).toBe(0);
  sub.sonar = true;
  expect(signature(sub).noise).toBeGreaterThan(0);
  sub.sonar = false;
  ship.sonar = true;
  place(ship, 12);
  expect(visible(g, sub)).toBeTrue();
  sub.submerged = true;
  g.air.roll = () => 0;
  resolveSearch(g);
  expect(visible(g, sub)).toBeFalse();
});
test("one roll per turn, never per tick or view", () => {
  const { g, sub } = scenario();
  let rolls = 0;
  g.air.roll = () => {
    rolls++;
    return 0.95;
  };
  for (let i = 0; i < 199; i++) {
    tick(g, 0.05, "turn");
    visible(g, sub);
  }
  expect(rolls).toBe(0);
  tick(g, 0.05, "turn");
  expect(rolls).toBe(1);
});
test("a public declaration is controllable from either seat and does not disclose terrain", () => {
  for (const t of [0, 1] as const) {
    const g = world(178, 3),
      m = match(g),
      other = t ? 0 : 1;
    const sub = m.view(t).units.find((u) => u.own && u.kind === "submarine")!;
    const marker = g.grid.nearest(sub.x, sub.z).id;
    expect(
      m.submitPlan(t, 0, [{ kind: "area", id: sub.id, on: true }]),
    ).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(other, 0, [])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
    const v = m.view(other);
    expect(v.units.some((u) => u.area && u.team === t)).toBeTrue();
    expect(v.chart).not.toContain(marker);
  }
});
