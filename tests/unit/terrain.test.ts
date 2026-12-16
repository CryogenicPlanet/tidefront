import { test, expect } from "bun:test";
import { world, match } from "../../src/multiplayer/duel";
import {
  attackRange,
  order,
  reachable,
  route,
  setLeader,
  splitRoute,
  tick,
  travelCost,
} from "../../src/game/isles";
import { acrossRidge, grid } from "../../src/game/grid";
import { inSight, seen, intel } from "../../src/game/missions";
import { cityTarget } from "../../src/game/air";
import { defaults, generateMap } from "../../src/game/archipelago-map";
function field() {
  const g = world(178, 7);
  g.grid = grid(41, 21, () => false);
  g.units.forEach((u) => (u.grid = g.grid));
  g.cities = [];
  const d = g.op!.contest!;
  d.objectives = [];
  g.op.seats[0].intel.chart.clear();
  g.op.seats[0].intel.ports.clear();
  g.op.seats[1].intel.chart.clear();
  return g;
}
test("ridge interrupts surface sight and reduces effective range independently of air scouting", () => {
  const g = field(),
    m = g.grid;
  const cruiser = g.units[4],
    target = g.units[7];
  g.units = [cruiser, target];
  g.air.fighters = [];
  const start = m.tiles[m.id(3, 10)],
    peak = m.tiles[m.id(5, 10)];
  peak.land = true;
  peak.mountain = true;
  Object.assign(cruiser, { x: start.x, z: start.z });
  const behind = m.tiles[m.id(6, 10)];
  expect(seen(g, peak)).toBeTrue();
  expect(seen(g, behind)).toBeFalse();
  expect(
    inSight(g, { ...start, radius: 15, airborne: true }, behind),
  ).toBeTrue();
  intel(g);
  expect(g.op.seats[0].intel.chart.has(behind.id)).toBeFalse();
  expect(attackRange(g, cruiser, m.tiles[m.id(16, 10)])).toBeCloseTo(
    attackRange(g, cruiser) * 0.6,
  );
  expect(attackRange(g, cruiser, m.tiles[m.id(3, 1)])).toBe(
    attackRange(g, cruiser),
  );
  const city = {
    ...g.cities[0],
    tile: start.id,
    team: 0 as const,
    level: 2,
    progress: 0,
    buildings: [],
    jobs: [],
    name: "Test",
  };
  const p = m.tiles[m.id(11, 10)];
  Object.assign(target, { x: p.x, z: p.z });
  g.units.push({ ...cruiser, id: 700, x: p.x + 2 });
  expect(cityTarget(g, city, "battery", target)).toBeFalse();
  expect(cityTarget(g, city, "air", target)).toBeTrue();
});
test("tanks detour around mountains and cannot land on them", () => {
  const g = field(),
    m = g.grid;
  const tank = g.units.find((u) => u.kind === "armor" && !u.team)!;
  const ship = g.units[0];
  g.units = [tank];
  g.air.fighters = [];
  const [start, hill, summit, plain, end] = [3, 4, 5, 6, 7].map(
    (x) => m.tiles[m.id(x, 10)],
  );
  for (const t of [start, hill, summit, plain, end]) t.land = true;
  hill.mountain = summit.mountain = true;
  Object.assign(tank, { x: start.x, z: start.z, remaining: 4 });
  Object.assign(ship, { x: start.x - Math.sqrt(3), z: start.z });
  expect(route(ship, summit.id, g).every((i) => !m.tiles[i].land)).toBeTrue();
  expect(travelCost(tank, hill, g)).toBe(Infinity);
  expect(travelCost(tank, plain, g)).toBe(1);
  expect(order(g, tank.id, summit.id)).toBeFalse();
  for (const id of m.neighbors[hill.id]) m.tiles[id].land = true;
  const reach = reachable(g, tank).map((t) => t.id);
  expect(reach).not.toContain(hill.id);
  expect(reach).not.toContain(summit.id);
  expect(order(g, tank.id, end.id)).toBeTrue();
  expect(tank.path.at(-1)).toBe(end.id);
  expect(tank.path.every((id) => !m.tiles[id].mountain)).toBeTrue();
  const stop = splitRoute(g, tank, tank.path).now.at(-1)!;

  for (let i = 0; i < 199; i++) tick(g, 0.05, "turn");
  expect(tank.x).toBeCloseTo(stop.x);
  expect(tank.z).toBeCloseTo(stop.z);
});
test("an embarked tank cannot land on a mountain even with a stale route", () => {
  const g = field(),
    m = g.grid;
  const tank = g.units.find((u) => u.kind === "armor" && !u.team)!;
  g.units = [tank];
  g.air.fighters = [];
  const start = m.tiles[m.id(3, 10)],
    hill = m.tiles[m.id(4, 10)];
  hill.land = hill.mountain = true;
  Object.assign(tank, { x: start.x, z: start.z, remaining: 4, path: [] });
  expect(order(g, tank.id, hill.id)).toBeFalse();
  tank.path = [hill.id];
  tank.waypoint = hill.id;
  tick(g, 0.05, "turn");
  expect(tank.path).toEqual([]);
  expect(tank.x).toBe(start.x);
});
test("ship routes, reach and movement agree on a shallow crossing", () => {
  const g = world(178, 7),
    ship = g.units[0];
  g.units = [ship];
  const path = [13, 14, 15, 16].map((x) => g.grid.id(x, 36));
  for (const t of g.grid.tiles) t.littoral = true;
  expect(travelCost(ship, g.grid.tiles[path[0]])).toBe(1.5);
  expect(reachable(g, ship).some((p) => p.id === path[2])).toBeFalse();
  ship.path = [...path];
  const stop = splitRoute(g, ship, path).now.at(-1)!;
  for (let i = 0; i < 199; i++) tick(g, 0.05, "turn");
  expect(ship.x).toBeCloseTo(stop.x, 5);
  expect(ship.remaining).toBe(0);
});
test("unknown terrain stays off both private charts", () => {
  const g = world(210, 7),
    m = match(g);
  for (const t of [0, 1] as const) {
    const v = m.view(t);
    expect(v.elevations).toEqual(
      v.chart
        .filter((i) => g.grid.tiles[i].elevation !== undefined)
        .map((i) => [i, g.grid.tiles[i].elevation!] as const),
    );
    expect(v.mountains).toEqual(
      v.chart.filter((id) => g.grid.tiles[id].mountain),
    );
    expect(v.littoral).toEqual(
      v.chart.filter((id) => g.grid.tiles[id].littoral),
    );
    expect(v.lit.every((i) => v.chart.includes(i))).toBeTrue();
  }
});
test("map seeds move ports, home and stars and sea types change shelf area", () => {
  const a = generateMap({ ...defaults, seed: 14, sea: "ocean" }),
    b = generateMap({ ...defaults, seed: 31, sea: "banks" });
  expect(a.start).not.toBe(b.start);
  expect(a.cities[0].name).not.toBe(b.cities[0].name);
  expect(a.cities.filter((c) => c.star).map((c) => c.tile)).not.toEqual(
    b.cities.filter((c) => c.star).map((c) => c.tile),
  );
  expect(a.map.tiles.filter((t) => t.littoral).length).toBeLessThan(
    b.map.tiles.filter((t) => t.littoral).length,
  );
});
test("open water gives carriers five hexes on a four-point budget", () => {
  const g = world(178, 7),
    ship = g.units[0];
  g.units = [ship];
  const path = [13, 14, 15, 16, 17, 18].map((x) => g.grid.id(x, 36));
  for (const i of path)
    Object.assign(g.grid.tiles[i], { land: false, littoral: false });
  expect(reachable(g, ship).map((t) => t.id)).toContain(path[4]);
  expect(reachable(g, ship).map((t) => t.id)).not.toContain(path[5]);
  ship.path = [...path];
  for (let i = 0; i < 199; i++) tick(g, 0.05, "turn");
  expect(ship.x).toBeCloseTo(g.grid.tiles[path[4]].x, 5);
});
for (const bend of [0, 1, 2])
  test("carrier clears three escorts through channel " + bend, () => {
    const g = world(178, 13),
      [leader, a, b, , c] = g.units;
    const units = [leader, a, b, c];
    g.units = units;
    const m = g.grid;
    for (const t of m.tiles) {
      const x = t.id % m.width,
        y = Math.floor(t.id / m.width);
      if (x >= 22 && x <= 56 && y >= 24 && y <= 48) {
        t.littoral = false;
        const r = 36 + Math.min(Math.max(x - 33, 0), bend * 3) * 2;
        t.land =
          x >= 30 &&
          x < 43 &&
          y !== r &&
          !(x >= 34 && x <= 33 + bend * 3 && y >= r - 2 && y <= r);
      }
    }
    for (const [i, u] of units.entries()) {
      const p = m.tiles[m.id([28, 31, 26, 33][i], 36)];
      u.x = p.x;
      u.z = p.z;
    }
    for (const ship of units.slice(1))
      expect(setLeader(g, ship, leader)).toBeTrue();
    const end = m.id(47, 36 + bend * 6);
    order(g, leader.id, end);

    for (let i = 0; i < 2700; i++) {
      tick(g, 0.05, "turn");
      for (const u of units) {
        expect(m.nearest(u.x, u.z).land).toBeFalse();
        for (const v of units)
          if (v.id > u.id)
            expect(Math.hypot(v.x - u.x, v.z - u.z)).toBeGreaterThan(
              (u === leader ? 1.86 : 1.16) + (v === c ? 1.1 : 1.16) - 1e-6,
            );
      }
    }
    expect(m.nearest(leader.x, leader.z).id).toBe(end);
    for (const u of units.slice(1))
      expect(Math.hypot(u.x - leader.x, u.z - leader.z)).toBeCloseTo(
        2 * Math.sqrt(3),
        3,
      );
  });
test("ridge edges give both fleets the same result in either direction", () => {
  const { map } = generateMap(defaults);
  for (const [a, b] of [
    [1146, 1755],
    [67, 309],
  ]) {
    const [p, q] = [map.tiles[a], map.tiles[b]];
    const mirror = (p: typeof q) => map.nearest(-p.x, -p.z);
    expect(acrossRidge(map, p, q)).toBe(acrossRidge(map, q, p));
    expect(acrossRidge(map, p, q)).toBe(acrossRidge(map, mirror(p), mirror(q)));
  }
});

test("regional uplift keeps ports clear, mirrors ranges and favours mountain straits", () => {
  const counts = { banks: 0, ridges: 0 };
  for (const sea of ["banks", "ridges"] as const) {
    for (const seed of [1, 7, 13, 21, 178]) {
      const opts = {
        ...defaults,
        seed,
        sea,
        size: "compact" as const,
        ports: 13,
      };
      const { map, cities } = generateMap(opts);
      const peaks = map.islands.filter((t) => t.mountain);
      const again = generateMap(opts).map;
      expect(peaks.map((t) => t.id)).toEqual(
        again.islands.filter((t) => t.mountain).map((t) => t.id),
      );
      expect(peaks.every((t) => map.nearest(-t.x, -t.z).mountain)).toBeTrue();
      expect(
        cities.every((c) =>
          [c.tile, ...map.neighbors[c.tile]].every(
            (id) => !map.tiles[id].mountain,
          ),
        ),
      ).toBeTrue();
      expect(
        map.islands.every(
          (t) => t.elevation === map.nearest(-t.x, -t.z).elevation,
        ),
      ).toBeTrue();
      counts[sea] += peaks.length;
    }
  }
  expect(counts.ridges).toBeGreaterThan(counts.banks * 2);
});

test("a gentle flank reaches the same hillside as a blocked direct climb", () => {
  const g = field(),
    m = g.grid;
  const tank = g.units.find((u) => u.kind === "armor" && !u.team)!;
  g.units = [tank];
  g.air.fighters = [];
  const start = m.tiles[m.id(5, 10)],
    hill = m.tiles[m.id(6, 10)],
    flank = m.tiles[m.id(5, 9)];
  start.land = hill.land = flank.land = true;
  hill.mountain = flank.mountain = true;
  hill.elevation = 80;
  flank.elevation = 40;
  Object.assign(tank, { x: start.x, z: start.z, remaining: 4, path: [] });
  expect(route(tank, hill.id, g)).toEqual([flank.id, hill.id]);
  expect(reachable(g, tank)).toContain(hill);
  expect(splitRoute(g, tank, [hill.id]).now).toHaveLength(1);
  tank.path = [hill.id];
  tank.waypoint = hill.id;
  tick(g, 0.05, "turn");
  expect(tank.path).toEqual([flank.id, hill.id]);
  for (let i = 0; i < 190; i++) tick(g, 0.05, "turn");
  expect(tank.x).toBeCloseTo(hill.x);
  expect(tank.z).toBeCloseTo(hill.z);
  expect(route(tank, start.id, g)).toEqual([flank.id, start.id]);
  flank.elevation = 98;
  expect(route(tank, flank.id, g)).toEqual([]);
});

test("landing checks the grade even for a queued transfer", () => {
  const g = field(),
    m = g.grid;
  const tank = g.units.find((u) => u.kind === "armor" && !u.team)!;
  g.units = [tank];
  g.air.fighters = [];
  const start = m.tiles[m.id(4, 10)],
    slope = m.tiles[m.id(5, 10)];
  Object.assign(tank, { x: start.x, z: start.z, remaining: 4 });
  Object.assign(slope, { land: true, mountain: true, elevation: 64 });
  expect(order(g, tank.id, slope.id)).toBeFalse();
  tank.path = [slope.id];
  tank.crossing = { to: slope.id, mode: "landing" };
  tick(g, 0.05, "turn");
  expect(tank.crossing).toBeNull();
  expect(tank.x).toBe(start.x);
  slope.elevation = 63;
  expect(order(g, tank.id, slope.id)).toBeTrue();
});

test("overlapping shoulders can form a peak outside a marked ridge", () => {
  const g = field(),
    m = g.grid;
  const tank = g.units.find((u) => u.kind === "armor")!;
  const start = m.tiles[m.id(5, 10)],
    peak = m.tiles[m.id(6, 10)];
  Object.assign(start, { land: true, elevation: 72 });
  Object.assign(peak, { land: true, elevation: 106 });
  Object.assign(tank, { x: start.x, z: start.z });
  expect(route(tank, peak.id, g)).toEqual([]);
});
