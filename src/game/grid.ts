import type { Team, Tile } from "./isles";
export const gateClosed = (tile: Tile, team: Team) =>
  !!tile.lock && tile.lock.team !== -1 && tile.lock.team !== team;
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
        ddx = x - p.x,
        ddz = z - p.z,
        d = ddx * ddx + ddz * ddz;
      if (d < best) {
        tile = p;
        best = d;
      }
    }
    return tile;
  }
  return {
    tiles,
    // Derived visibility is local to the current terrain snapshot.
    sight: {
      peaks: undefined as Tile[] | undefined,
      rays: new Map<number, Map<number, boolean>>(),
    },
    islands: tiles.filter((t) => t.land),
    neighbors,
    id,
    nearest,
    width,
    height,
    classic: false,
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
export function createStraits() {
  return grid(65, 39, (x, y) =>
    islands.some(
      ([a, b, w, h]) => ((x - a) / w) ** 2 + ((y - b) / h) ** 2 <= 1.01,
    ),
  );
}

// Clip the segment against the three pairs of parallel sides of each land hex.
const halfDx = dx / 2;
type Point = Pick<Tile, "x" | "z">;
export function openWater(
  map: Grid,
  a: Point,
  b: Point,
  chart?: ReadonlySet<number>,
) {
  return clearSegment(map.islands, a, b, false, chart);
}
function clearSegment(
  obstacles: Tile[],
  a: Point,
  b: Point,
  skipEnds = false,
  chart?: ReadonlySet<number>,
) {
  const ax = a.x,
    az = a.z;
  const vx = b.x - ax,
    vz = b.z - az;
  const lowX = (ax < b.x ? ax : b.x) - 1,
    highX = (ax > b.x ? ax : b.x) + 1;
  const lowZ = (az < b.z ? az : b.z) - 1,
    highZ = (az > b.z ? az : b.z) + 1;
  const s0 = vx;
  const s1 = 0.5 * vx + halfDx * vz;
  const s2 = -0.5 * vx + halfDx * vz;
  const absS0 = Math.abs(s0),
    absS1 = Math.abs(s1),
    absS2 = Math.abs(s2);
  const invS0 = absS0 >= 1e-8 ? 1 / s0 : 0;
  const invS1 = absS1 >= 1e-8 ? 1 / s1 : 0;
  const invS2 = absS2 >= 1e-8 ? 1 / s2 : 0;
  const epsLimit = halfDx + 1e-8;
  for (let k = 0; k < obstacles.length; k++) {
    const tile = obstacles[k];
    if (skipEnds && (tile === a || tile === b)) continue;
    const tx = tile.x,
      tz = tile.z;
    if (tx < lowX || tx > highX || tz < lowZ || tz > highZ) continue;
    if (chart && !chart.has(tile.id)) continue;
    const ox = tx - ax,
      oz = tz - az;
    let start = 0,
      end = 1;
    // Axis 0: (1, 0)
    if (absS0 < 1e-8) {
      if (Math.abs(ox) > epsLimit) continue;
    } else {
      const l = (ox - halfDx) * invS0,
        r = (ox + halfDx) * invS0;
      if (l < r) {
        if (l > start) start = l;
        if (r < end) end = r;
      } else {
        if (r > start) start = r;
        if (l < end) end = l;
      }
      if (start > end + 1e-8) continue;
    }
    // Axis 1: (0.5, halfDx)
    const d1 = 0.5 * ox + halfDx * oz;
    if (absS1 < 1e-8) {
      if (Math.abs(d1) > epsLimit) continue;
    } else {
      const l = (d1 - halfDx) * invS1,
        r = (d1 + halfDx) * invS1;
      if (l < r) {
        if (l > start) start = l;
        if (r < end) end = r;
      } else {
        if (r > start) start = r;
        if (l < end) end = l;
      }
      if (start > end + 1e-8) continue;
    }
    // Axis 2: (-0.5, halfDx)
    const d2 = -0.5 * ox + halfDx * oz;
    if (absS2 < 1e-8) {
      if (Math.abs(d2) > epsLimit) continue;
    } else {
      const l = (d2 - halfDx) * invS2,
        r = (d2 + halfDx) * invS2;
      if (l < r) {
        if (l > start) start = l;
        if (r < end) end = r;
      } else {
        if (r > start) start = r;
        if (l < end) end = l;
      }
      if (start > end + 1e-8) continue;
    }
    return false;
  }
  return true;
}

// A remote seat learns new terrain between turns. Discard positive and
// negative results together before testing sight on the new chart.
export function resetSight(map: Grid) {
  map.sight.peaks = undefined;
  map.sight.rays.clear();
}
export function acrossRidge(map: Grid, from: Point, to: Point) {
  let a =
    "id" in from && typeof from.id === "number" && map.tiles[from.id] === from
      ? map.tiles[from.id]
      : map.nearest(from.x, from.z);
  let b =
    "id" in to && typeof to.id === "number" && map.tiles[to.id] === to
      ? map.tiles[to.id]
      : map.nearest(to.x, to.z);
  if (a === b) return false;
  if (a.id > b.id) {
    const tmp = a;
    a = b;
    b = tmp;
  }
  let cache = map.sight.rays.get(a.id);
  if (!cache) {
    cache = new Map();
    map.sight.rays.set(a.id, cache);
  }
  const known = cache.get(b.id);
  if (known !== undefined) return known;
  const peaks = (map.sight.peaks ??= map.tiles.filter((t) => t.mountain));
  const blocked = !clearSegment(peaks, a, b, true);
  cache.set(b.id, blocked);
  return blocked;
}
export function ridgeRange(map: Grid, from: Point, to: Point, range: number) {
  return acrossRidge(map, from, to) ? range * 0.6 : range;
}
