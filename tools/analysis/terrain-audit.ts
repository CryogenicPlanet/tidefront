import { generateMap, defaults, mirror } from "../../src/game/archipelago-map";
import assert from "node:assert/strict";
const rows = [];
for (const size of ["large", "vast"] as const)
  for (const variation of ["low", "medium", "high"] as const)
    for (const ports of [19, 27, 35, 43])
      for (let n = 0; n < 32; n++) {
        const seed =
          n < 8 ? n + 1 : 1 + (((n + 32 * ports) * 1937417) % 2147483646);
        const opts = {
          ...defaults,
          sea: (["random", "ocean", "banks", "ridges"] as const)[n % 4],
          size,
          ports,
          variation,
          seed,
          islets: n % 3 !== 1,
          rough: n % 5 !== 3,
        };
        const { map: m, cities, start } = generateMap(opts);
        const flip = (id: number) =>
          m.id(...mirror(m, id % m.width, Math.floor(id / m.width)));
        assert.equal(cities.length, ports);
        assert.equal(new Set(cities.map((c) => c.name)).size, ports);
        assert.equal(new Set(cities.map((c) => c.tile)).size, ports);
        assert.equal(cities.filter((c) => c.star).length, 5);
        const reached = new Set([0]);
        for (const i of reached)
          for (const j of m.neighbors[i]) if (!m.tiles[j].land) reached.add(j);
        for (const c of cities) {
          assert(
            m.tiles[c.tile].land &&
              !m.tiles[c.tile].mountain &&
              m.neighbors[c.tile].filter((i) => reached.has(i)).length >= 2,
          );
          assert(
            cities.some((d) => d.star === c.star && d.tile === flip(c.tile)),
          );
        }
        for (const [x, y] of [
          [12, start],
          [15, start - 6],
          [15, start + 6],
          [17, start - 2],
          [9, start + 5],
        ]) {
          assert(reached.has(m.id(x, y)) && reached.has(flip(m.id(x, y))));
        }
        for (const t of m.tiles) {
          if (!t.land) assert(reached.has(t.id));
          if (t.id % m.width === m.width - 1 && Math.floor(t.id / m.width) % 2)
            continue;
          const p = m.tiles[flip(t.id)];
          if (
            p.land !== t.land ||
            p.mountain !== t.mountain ||
            p.littoral !== t.littoral
          )
            throw Error(JSON.stringify({ opts, p, t }));
        }
        rows.push({
          size,
          ports,
          seed,
          start,
          variation,
          land: m.islands.length,
          shelf: m.tiles.filter((t) => t.littoral).length,
          ridges: m.tiles.filter((t) => t.mountain).length,
        });
      }
console.log(rows.length, "maps passed");
for (const k of ["start", "land", "shelf", "ridges"] as const)
  console.log(
    k,
    Math.min(...rows.map((r) => r[k])),
    Math.max(...rows.map((r) => r[k])),
  );
