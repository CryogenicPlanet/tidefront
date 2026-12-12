import type { Tile } from "./isles";
const dx = Math.sqrt(3);
export function grid(
  width: number,
  height: number,
  land: (x: number, y: number) => boolean,
) {
  const midX = (width - 1) / 2,
    midY = (height - 1) / 2;
  const id = (col: number, row: number) => row * width + col;
  const tiles: Tile[] = Array.from({ length: width * height }, (_, i) => {
    const col = i % width,
      row = Math.floor(i / width);
    return {
      id: i,
      x: dx * (col + 0.5 * (row % 2) - midX),
      z: (row - midY) * 1.5,
      land: land(col, row),
    };
  });
  const neighbors = tiles.map((t) => {
    const col = t.id % width,
      row = Math.floor(t.id / width),
      near: number[] = [];
    for (let y = Math.max(0, row - 1); y <= Math.min(height - 1, row + 1); y++)
      for (
        let x = Math.max(0, col - 1);
        x <= Math.min(width - 1, col + 1);
        x++
      ) {
        const p = tiles[id(x, y)];
        if (p !== t && Math.hypot(t.x - p.x, t.z - p.z) < 1.74) near.push(p.id);
      }
    return near;
  });
  function nearest(x: number, z: number) {
    const row = Math.min(height - 1, Math.max(0, Math.round(z / 1.5 + midY)));
    let best = Infinity,
      tile = tiles[0];
    for (
      let r = Math.max(0, row - 1);
      r <= Math.min(height - 1, row + 1);
      r++
    ) {
      const col = Math.min(
        width - 1,
        Math.max(0, Math.round(x / dx + midX - 0.5 * (r % 2))),
      );
      const p = tiles[id(col, r)],
        d = Math.hypot(x - p.x, z - p.z);
      if (d < best) {
        tile = p;
        best = d;
      }
    }
    return tile;
  }
  return {
    tiles,
    islands: tiles.filter((t) => t.land),
    neighbors,
    id,
    nearest,
    width,
    height,
  };
}
export type Grid = ReturnType<typeof grid>;
const islands = [
  [4, 21, 4, 2],
  [60, 21, 4, 2],
  [32, 21, 4, 2],
  [20, 9, 3, 2],
  [44, 33, 3, 2],
  [12, 32, 4, 2],
  [52, 6, 4, 2],
  [31, 4, 2, 2],
  [32, 34, 2, 2],
  [42, 14, 2, 3],
  [22, 26, 2, 3],
  [13, 14, 1, 2],
  [51, 24, 1, 2],
  [37, 28, 2, 1],
  [27, 10, 2, 1],
  [9, 6, 2, 1],
  [55, 32, 2, 1],
  [17, 19, 1, 1],
  [47, 19, 1, 1],
  [25, 32, 1, 1],
  [39, 6, 1, 1],
  [6, 27, 1, 1],
  [58, 11, 1, 1],
];
export const straits = grid(65, 39, (x, y) =>
  islands.some(
    ([a, b, w, h]) => ((x - a) / w) ** 2 + ((y - b) / h) ** 2 <= 1.01,
  ),
);

// Clip the segment against the three pairs of parallel sides of each land hex.
const axes = [
  [1, 0],
  [0.5, dx / 2],
  [-0.5, dx / 2],
];
type Point = Pick<Tile, "x" | "z">;
export function openWater(map: Grid, a: Point, b: Point) {
  return clearSegment(map.islands, a, b);
}
function clearSegment(obstacles: Tile[], a: Point, b: Point, skipEnds = false) {
  const vx = b.x - a.x,
    vz = b.z - a.z;
  const lowX = Math.min(a.x, b.x) - 1,
    highX = Math.max(a.x, b.x) + 1;
  const lowZ = Math.min(a.z, b.z) - 1,
    highZ = Math.max(a.z, b.z) + 1;
  for (const tile of obstacles) {
    if (skipEnds && (tile === a || tile === b)) continue;
    if (tile.x < lowX || tile.x > highX || tile.z < lowZ || tile.z > highZ)
      continue;
    let start = 0,
      end = 1;
    for (const [x, z] of axes) {
      const d = x * (tile.x - a.x) + z * (tile.z - a.z),
        speed = x * vx + z * vz;
      if (Math.abs(speed) < 1e-8) {
        if (Math.abs(d) > dx / 2 + 1e-8) {
          end = -1;
          break;
        }
        continue;
      }
      const l = (d - dx / 2) / speed,
        r = (d + dx / 2) / speed;
      start = Math.max(start, Math.min(l, r));
      end = Math.min(end, Math.max(l, r));
      if (start > end + 1e-8) break;
    }
    if (start <= end + 1e-8) return false;
  }
  return true;
}

// Terrain is immutable for the lifetime of a generated board. Cache short
// hex rays by origin so moving a ship within a hex doesn't retrace its sight.
const ridges = new WeakMap<Grid, Tile[]>();
const ridgeCache = new WeakMap<Tile, Map<number, boolean>>();
export function acrossRidge(map: Grid, from: Point, to: Point) {
  const a =
    "id" in from && typeof from.id === "number" && map.tiles[from.id] === from
      ? map.tiles[from.id]
      : map.nearest(from.x, from.z);
  const b =
    "id" in to && typeof to.id === "number" && map.tiles[to.id] === to
      ? map.tiles[to.id]
      : map.nearest(to.x, to.z);
  if (a === b) return false;
  let cache = ridgeCache.get(a);
  if (!cache) {
    cache = new Map();
    ridgeCache.set(a, cache);
  }
  const known = cache.get(b.id);
  if (known !== undefined) return known;
  let peaks = ridges.get(map);
  if (!peaks) {
    peaks = map.tiles.filter((t) => t.mountain);
    ridges.set(map, peaks);
  }
  const blocked = !clearSegment(peaks, a, b, true);
  cache.set(b.id, blocked);
  return blocked;
}
export function ridgeRange(map: Grid, from: Point, to: Point, range: number) {
  return acrossRidge(map, from, to) ? range * 0.6 : range;
}
