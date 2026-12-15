import { test, expect } from "bun:test";
import { defaults } from "../../src/game/archipelago-map";
import { create, tick } from "../../src/game/isles";
import { scout } from "../../src/game/missions";
import {
  advanceAir,
  airspaceAt,
  autoCities,
  available,
  canPatrol,
  cityAA,
  cityBase,
  commission,
  interceptors,
  orderCityStrike,
  orderPortAttack,
  portTargetId,
  runwayClosed,
  runwayHP,
} from "../../src/game/air";
import { repairInfrastructure } from "../../src/game/port-combat";

function scenario() {
  const g = create(
    "domination",
    13,
    { ...defaults, trials: true, seed: 178 },
    "human",
  );
  const own = g.cities[0],
    city = g.cities.at(-1)!;
  const point = g.grid.tiles[city.tile];
  const cruiser = g.units.find((u) => u.team === 0 && u.kind === "cruiser")!;
  const coast = g.grid.neighbors[city.tile]
    .map((id) => g.grid.tiles[id])
    .find((t) => !t.land)!;
  cruiser.x = coast.x;
  cruiser.z = coast.z;
  cruiser.reloadAt = 0;
  g.units = [cruiser];
  g.air.fighters = [];
  g.air.roll = () => 0.99;
  g.damageLog = [[], []];
  city.level = 4;
  city.buildings = ["tower", "walls", "aviation"];
  const base = cityBase(city.tile);
  return {
    g,
    own,
    city,
    point,
    cruiser,
    base,
    runway: portTargetId(city.tile, "runway"),
    walls: portTargetId(city.tile, "walls"),
  };
}

test("a cruiser can reduce city defense, and a blocked missile does no damage", () => {
  for (const blocked of [true, false]) {
    const { g, city, cruiser, walls } = scenario();
    g.air.roll = () => (blocked ? 0 : 0.99);
    expect(cityAA(city)).toBe(50);
    expect(orderPortAttack(g, cruiser, walls)).toBeTrue();
    for (let i = 0; i < 95; i++) tick(g, 0.05, "turn");
    expect(cityAA(city)).toBe(blocked ? 50 : 45);
    expect(runwayHP(city)).toBe(100);
    expect(cruiser.target).toBeNull();
  }
});

test("bombers take city damage, close a runway and leave its planes intact until repairs", () => {
  const { g, own, city, runway, base, point } = scenario();
  own.tile = g.grid.neighbors[city.tile][0];
  own.level = 4;
  const home = cityBase(own.tile);
  commission(g, 0, home, "bomber");
  commission(g, 0, home, "bomber");
  commission(g, 1, base, "awacs");
  expect(orderCityStrike(g, own, "bomber", runway)).toBeTrue();
  autoCities(g);
  expect(g.strikes[0].to).toBe(runway);
  for (let i = 0; i < 110; i++) {
    g.time += 0.05;
    advanceAir(g);
  }
  expect(g.air.fighters.filter((f) => !f.team).map((f) => f.hp)).toEqual([
    50, 50,
  ]);
  expect(runwayHP(city)).toBe(0);
  expect(
    g.damageLog?.[0].some((h) => h.site === "runway" && h.destroyed),
  ).toBeTrue();
  commission(g, 1, base);
  commission(g, 1, base, "interceptor");
  expect(available(g, base)).toHaveLength(0);
  expect(interceptors(g, base)).toHaveLength(0);
  expect(scout(g, g.air.fighters[3].id, point.id, 1)).toBeFalse();
  expect(canPatrol(g, g.air.fighters[2], 1)).toBeFalse();
  repairInfrastructure(g);
  expect(runwayHP(city)).toBe(0);
  city.progress = 1;
  repairInfrastructure(g);
  city.progress = 0;
  expect(runwayHP(city)).toBe(0);
  for (let i = 0; i < 3; i++) repairInfrastructure(g);
  expect(runwayClosed(city)).toBeTrue();
  repairInfrastructure(g);
  expect(runwayHP(city)).toBe(40);
  expect(runwayClosed(city)).toBeFalse();
  expect(interceptors(g, base)).toHaveLength(2);
});

test("known airspace follows ready aircraft and drops hidden opponents", () => {
  const { g, own, point, base, city } = scenario();
  const home = cityBase(own.tile);
  commission(g, 1, base, "interceptor");
  expect(airspaceAt(g, point).label).toBe("Air superiority · Rival");
  commission(g, 1, base, "interceptor");
  expect(airspaceAt(g, point).label).toBe("Air supremacy · Rival");
  g.units = [];
  expect(airspaceAt(g, point).enemy).toBe(0);
  own.tile = g.grid.neighbors[city.tile][0];
  expect(home).not.toBe(cityBase(own.tile));
  commission(g, 0, cityBase(own.tile), "interceptor");
  commission(g, 0, cityBase(own.tile), "interceptor");
  expect(airspaceAt(g, point).label).toBe("Contested");
  city.runwayHP = 0;
  expect(airspaceAt(g, point).label).toBe("Air supremacy · You");
});
