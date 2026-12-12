import { test, expect } from "bun:test";
import { create, route, order, tick, setLeader } from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import { updateSupply } from "../../src/game/supply";
function canal() {
  const g = create(
    "domination",
    13,
    { ...defaults, grand: true, layout: "canal" },
    "human",
  );
  const m = g.grid,
    u = g.units[1],
    lock = g.cities.find((c) => c.canal)!;
  const a = m.tiles[m.id(73, 47)],
    b = m.tiles[m.id(86, 47)];
  u.x = a.x;
  u.z = a.z;
  return { g, m, u, lock, a, b };
}
test("Grand canal allows recapture from either side and always offers a cape route", () => {
  const { g, m, u, lock, a, b } = canal();
  expect(m.width).toBe(161);
  expect(m.height).toBe(97);
  for (const [start, end] of [
    [a, b],
    [b, a],
  ]) {
    u.x = start.x;
    u.z = start.z;
    for (const team of [-1, 0, 1] as const) {
      lock.team = team;
      const path = route(u, end.id, g);
      expect(path.at(-1)).toBe(end.id);
      expect(path.some((i) => m.tiles[i].lock)).toBe(team !== 1);
      expect(route(u, lock.tile, g).length).toBeGreaterThan(0);
      expect(route(u, lock.tile, g).length).toBeLessThan(10);
      if (team === 1) expect(path.length).toBeGreaterThan(80);
      else expect(path.length).toBe(13);
    }
  }
});
test("an ownership change diverts existing orders and recomputes cached trade routes", () => {
  const { g, m, u, lock, b } = canal();
  const east = g.cities.at(-1)!;
  g.units = [u];
  east.team = 0;
  function through() {
    updateSupply(g, 0, m.tiles, m.neighbors);
    return g.lanes!.get(east.tile)!.path.some((i) => m.tiles[i].lock);
  }
  expect(through()).toBeTrue();
  expect(order(g, u.id, b.id)).toBeTrue();
  lock.team = 1;
  expect(through()).toBeFalse();
  for (let n = 0; n < 600; n++) tick(g, 0.05, "turn");
  expect(u.path.some((i) => m.tiles[i].lock)).toBeFalse();
  expect(u.x).toBeLessThan(0);
  lock.team = 0;
  expect(through()).toBeTrue();
});

test("an escort falls out of formation rather than sliding into a closed lock", () => {
  const { g, m, u, lock } = canal();
  const carrier = g.units[0];
  g.units = [carrier, u];
  lock.team = 1;
  const place = (ship: typeof u, x: number, y: number) => {
    const tile = m.tiles[m.id(x, y)];
    ship.x = tile.x;
    ship.z = tile.z;
  };
  place(carrier, 82, 49);
  place(u, 81, 47);
  expect(setLeader(g, u, carrier)).toBeTrue();
  expect(order(g, carrier.id, m.id(81, 49))).toBeTrue();
  for (let i = 0; i < 200; i++) {
    tick(g, 0.05, "turn");
    expect(m.nearest(u.x, u.z).lock).toBeUndefined();
  }
  expect(u.leader).toBe(carrier.id);
});
