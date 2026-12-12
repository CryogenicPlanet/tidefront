import { defaults, generateMap } from "../../src/game/archipelago-map";
import { strict as assert } from "node:assert";
for (const size of ["large", "vast", "grand"] as const) {
  let runs = 0;
  for (const ports of [19, 27, 35, 43])
    for (const variation of ["low", "medium", "high"] as const)
      for (let seed = 1; seed <= 20; seed++) {
        const options = {
          ...defaults,
          seed,
          ports,
          variation,
          layout: "canal" as const,
          size: size === "grand" ? ("vast" as const) : size,
          grand: size === "grand",
        };
        try {
          const { map, cities } = generateMap(options);
          const sea = new Set([0]);
          for (const i of sea)
            for (const n of map.neighbors[i])
              if (!map.tiles[n].land && !map.tiles[n].lock) sea.add(n);
          assert(
            cities.every((c) => map.neighbors[c.tile].some((i) => sea.has(i))),
          );
          assert.equal(map.tiles.filter((t) => t.lock).length, 2);
          assert.equal(cities.length, ports);
          const x = (map.width - 1) / 2,
            y = (map.height - 1) / 2;
          for (const a of [x - 7, x + 6]) assert(sea.has(map.id(a, y - 1)));
          runs++;
        } catch (e) {
          console.error(options);
          throw e;
        }
      }
  console.log(size, runs);
}
