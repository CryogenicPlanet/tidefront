import { expect, test } from "bun:test";
import {
  defaults,
  generateMap,
  mirror,
  optionsFrom,
  startingMap,
} from "../../src/game/archipelago-map";
import { create, income } from "../../src/game/isles";
import { visible } from "../../src/game/missions";

test("only new map links opt into varied capitals, and both seats reproduce the seed", () => {
  const legacy = optionsFrom(new URLSearchParams("seed=178"));
  const classic = create("domination", 13, legacy);
  expect(classic.cities[0].tile).toBe(classic.grid.id(5, 36));
  expect(
    classic.units.slice(0, 6).map((u) => classic.grid.nearest(u.x, u.z).id),
  ).toEqual([
    classic.grid.id(12, 36),
    classic.grid.id(15, 30),
    classic.grid.id(15, 42),
    classic.grid.id(17, 34),
    classic.grid.id(9, 41),
    classic.grid.id(5, 37),
  ]);
  const opts = optionsFrom(
    new URLSearchParams("seed=1&size=compact&starts=varied"),
  );
  expect(opts.variedStarts).toBeTrue();
  const g = create("domination", 13, opts, "human");
  const { cities, deployment } = generateMap(opts);
  expect(g.cities.map((c) => c.tile)).toEqual(cities.map((c) => c.tile));
  expect(g.grid.tiles[cities[0].tile].x).toBeGreaterThan(0);
  for (const team of [0, 1] as const) {
    expect(
      g.units
        .filter((u) => u.team === team)
        .map((u) => g.grid.nearest(u.x, u.z).id),
    ).toEqual(deployment(team).map(([, x, y]) => g.grid.id(x, y)));
  }
});

for (const format of ["domination", "annihilation", "trade", "crown"] as const)
  test(format + " rotates the whole fleet with its home port", () => {
    const quadrants = new Set<string>();
    for (const [i, layout] of (
      [undefined, "canal", "atolls", "fjords"] as const
    ).entries()) {
      const g = create("domination", 13, {
        ...defaults,
        ...startingMap,
        layout,
        format,
        seed: [1, 2, 4, 9][i],
        variedStarts: true,
        trials: true,
      });
      const { tiles, width, neighbors } = g.grid;
      const [home, rival] = g.op!.contest!.capitals;
      const capital = tiles[home.tile];
      quadrants.add(Math.sign(capital.x) + "/" + Math.sign(capital.z));
      expect([home.team, rival.team]).toEqual([0, 1]);
      expect(tiles[rival.tile].x).toBeCloseTo(-capital.x);
      expect(tiles[rival.tile].z).toBeCloseTo(-capital.z);
      const ocean = new Set([0]);
      for (const id of ocean)
        for (const j of neighbors[id])
          if (!tiles[j].land && !tiles[j].lock) ocean.add(j);
      expect(
        g.cities.every((c) => neighbors[c.tile].some((n) => ocean.has(n))),
      ).toBeTrue();
      const fleet = g.units.map((u) => g.grid.nearest(u.x, u.z).id);
      expect(new Set(fleet).size).toBe(12);
      for (const [j, id] of fleet.slice(0, 6).entries()) {
        expect(fleet[j + 6]).toBe(
          g.grid.id(...mirror(g.grid, id % width, Math.floor(id / width))),
        );
        if (g.units[j].kind === "armor")
          expect(neighbors[home.tile]).toContain(id);
        else expect(ocean.has(id)).toBeTrue();
      }
    }
    expect(quadrants.size).toBe(4);
  });

test("Expedition rotates the home guard but keeps the forward port supplied and the hunter unseen", () => {
  const starts = new Set<number>();
  for (const seed of [1, 2, 8, 13, 17, 33]) {
    const g = create("domination", 13, {
      ...defaults,
      format: "expedition",
      seed,
      variedStarts: true,
    });
    const d = g.op!.contest!;
    starts.add(d.capitals[0].tile);
    for (const team of [0, 1] as const) {
      const home = g.grid.tiles[d.capitals[team].tile];
      const units = g.units.filter((u) => u.team === team);
      expect(
        units.filter(
          (u) => Math.hypot(u.x - home.x, u.z - home.z) < 10 * Math.sqrt(3),
        ),
      ).toHaveLength(4);
      const hunters = units.filter((u) => u.x * home.x < 0);
      expect(hunters).toHaveLength(1);
      expect(visible(g, hunters[0], team ? 0 : 1)).toBeFalse();
      expect(income(g, team)).toBe(23);
      expect(
        g.cities
          .filter((c) => c.team === team)
          .every((c) => d.network.connected.has(c.tile)),
      ).toBeTrue();
    }
  }
  expect(starts.size).toBeGreaterThan(2);
});
