import { expect, test } from "bun:test";
import { create, tick } from "../../src/game/isles";
import { defaults, generateMap } from "../../src/game/archipelago-map";
import {
  expand,
  turnIncome,
  resolveDomination,
} from "../../src/game/domination";
import { updateSupply } from "../../src/game/supply";
import { experiment } from "../../src/game/experiments";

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
test("the crown scores once per supplied turn and stops on isolation", () => {
  const g = create("domination", 13, { ...defaults, format: "crown" }),
    d = g.op!.contest!;
  expect(d.objectives).toHaveLength(1);
  const port = d.objectives[0];
  port.team = 0;
  updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  g.time = 10;
  resolveDomination(g, d, 0.05);
  resolveDomination(g, d, 0.05);
  expect(d.points).toEqual([10, 0]);
  g.lanes!.get(port.tile)!.reserve = 0;
  g.time = 20;
  resolveDomination(g, d, 0.05);
  expect(d.points).toEqual([10, 0]);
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
  g.lanes!.get(c.tile)!.reserve = 0;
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

test("alternate victory rules are local only, including direct links", () => {
  for (const format of ["crown", "trade"] as const) {
    const params = new URLSearchParams({ format });
    for (const host of ["localhost", "tidefront.localhost", "127.0.0.1", "[::1]"])
      expect(experiment(params, host).format).toBe(format);
    for (const host of ["", "tidefront.example", "localhost.example", "evil-localhost"])
      expect(experiment(params, host).format).toBe("domination");
  }
});
