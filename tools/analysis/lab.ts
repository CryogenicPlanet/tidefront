import { create, tick } from "../../src/game/isles";
import { defaults, generateMap } from "../../src/game/archipelago-map";
import { strict as assert } from "node:assert";
for (const layout of ["fjords", "atolls"] as const) {
  let count = 0;
  for (const size of ["large", "vast"] as const)
    for (const ports of [19, 27, 35, 43])
      for (const variation of ["low", "medium", "high"] as const)
        for (let seed = 1; seed <= 20; seed++) {
          const options = { ...defaults, layout, size, ports, variation, seed };
          try {
            const { map, cities } = generateMap(options);
            const sea = new Set([0]);
            for (const i of sea)
              for (const n of map.neighbors[i])
                if (!map.tiles[n].land) sea.add(n);
            assert.equal(sea.size, map.tiles.filter((t) => !t.land).length);
            assert.equal(new Set(cities.map((c) => c.tile)).size, ports);
            assert(
              cities.every(
                (c) =>
                  map.neighbors[c.tile].filter((n) => sea.has(n)).length >= 2 &&
                  !map.tiles[c.tile].mountain,
              ),
            );
            count++;
          } catch (e) {
            console.error(options);
            throw e;
          }
        }
  console.log(layout, count, "connected layouts");
}
for (const layout of ["fjords", "atolls"] as const)
  for (const format of ["domination", "crown", "trade"] as const)
    for (const seed of [1, 2, 3, 178]) {
      const g = create("domination", 13, { ...defaults, layout, format, seed });
      let dice = seed;
      g.air.roll = () => (dice = (dice * 16807) % 2147483647) / 2147483647;
      const d = g.op!.contest!;
      for (let i = 0; i < 30000 && d.round < 60 && g.winner === null; i++)
        tick(g, 0.05, "turn");
      console.log(layout, format, seed, d.round, g.winner, d.points[1]);
    }
