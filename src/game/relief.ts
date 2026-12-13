import type { Tile } from "./isles";
import type { Grid } from "./grid";
// A separate noise field keeps sea routes and port placement stable. Sample
// both halves of the map together so a range can cross the central meridian.
export function uplift(seed: number, x: number, z: number) {
  const ix = Math.floor(x),
    iz = Math.floor(z);
  const dot = (i: number, j: number) => {
    let h =
      Math.imul(i, 0x27d4eb2d) ^
      Math.imul(j, 0x165667b1) ^
      Math.imul(seed, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    const angle = (h ^ (h >>> 13)) * (Math.PI / 2147483648);
    return (x - i) * Math.cos(angle) + (z - j) * Math.sin(angle);
  };
  const fade = (v: number) => v * v * v * (v * (v * 6 - 15) + 10);
  const u = fade(x - ix),
    v = fade(z - iz);
  const row = (j: number) => dot(ix, j) * (1 - u) + dot(ix + 1, j) * u;
  return row(iz) * (1 - v) + row(iz + 1) * v;
}

export const hash = (x: number, z: number) => {
  let v = Math.imul(x, 0x4f67b44b) ^ Math.imul(z, 0x2c1b3c6d);
  v = Math.imul(v ^ (v >>> 15), 0x85ebca6b);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
};
const smooth = (x: number) => x * x * (3 - 2 * x);
export const ramp = (lo: number, hi: number, x: number) =>
  smooth(Math.max(0, Math.min(1, (x - lo) / (hi - lo))));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export function noise(x: number, z: number) {
  const i = Math.floor(x),
    j = Math.floor(z),
    a = smooth(x - i),
    b = smooth(z - j);
  return mix(
    mix(hash(i, j), hash(i + 1, j), a),
    mix(hash(i, j + 1), hash(i + 1, j + 1), a),
    b,
  );
}

// Interpolate a continuous band of high ground across the chart. Overlapping
// shoulders fill the saddles, while low ground competes for the same space.
export function shoulder(distance: number) {
  const w = Math.max(0, 1 - (distance * distance) / 12.25);
  return w * w * w * w;
}

export function crest(
  x: number,
  z: number,
  mass: number,
  lowland: number,
  coverage: number,
  seed: number,
) {
  if (mass <= 0) return 0;
  // Match opposing seats. Blend the two samples around the centreline.
  const sign = x < 0 ? -1 : 1;
  const blend = 0.5 + 0.5 * ramp(0, 1.6, Math.abs(x));
  const shape = folds(sign * x, sign * z, seed);
  const height =
    blend === 1 ? shape : mix(folds(-sign * x, -sign * z, seed), shape, blend);
  const weight = mass / (0.78 + mass + lowland);
  return height * smooth(weight) * ramp(0.69, 1.62, coverage);
}
function folds(x: number, z: number, seed: number) {
  const u = 0.84 * x + 0.54 * z + 0.74 * noise(0.49 * x, 0.5 * z);
  const v = 0.84 * z - 0.54 * x + 0.92 * noise(0.35 * z + 9, 0.4 * x);
  // Long folds follow the same local grain, with shorter ribs on their flanks.
  const fold = 2 * noise(0.21 * u, 0.44 * v) - 1;
  const spine = 1 - Math.sqrt(fold * fold + 0.018);
  const flank = 2 * noise(0.73 * u + 0.31 * v, 0.26 * v) - 1;
  return (
    0.39 +
    1.18 * spine * spine +
    0.54 * noise(0.22 * u + 5, 0.18 * v) +
    0.32 * (1 - Math.sqrt(flank * flank + 0.014)) +
    0.072 * uplift(seed, 1.54 * u, 0.84 * v)
  );
}

// Gameplay samples the continuous ridge at hex centres, independent of
// camera detail, discovery order or the small rocks painted by the client.
export function assignElevations(map: Grid, seed: number) {
  for (const tile of map.islands) {
    let mass = 0,
      lowland = 0,
      coverage = 0;
    const row = Math.floor(tile.id / map.width),
      col = tile.id % map.width;
    for (
      let j = Math.max(0, row - 2);
      j <= Math.min(map.height - 1, row + 2);
      j++
    ) {
      for (
        let i = Math.max(0, col - 2);
        i <= Math.min(map.width - 1, col + 2);
        i++
      ) {
        const t = map.tiles[map.id(i, j)];
        if (!t.land) continue;
        const d = Math.hypot(tile.x - t.x, tile.z - t.z);
        coverage += shoulder(d * 1.3);
        if (t.mountain) mass += shoulder(d);
        else lowland += shoulder(d) * 0.39;
      }
    }
    const h = Math.round(
      crest(tile.x, tile.z, mass, lowland, coverage, seed) * 100,
    );
    if (h || tile.mountain) tile.elevation = h;
  }
}

// Hand-authored maps without height data retain their marked peaks.
export function isPeak(t: Tile) {
  return t.elevation === undefined ? !!t.mountain : t.elevation >= 95;
}

// One hex is sqrt(3) world units. Use the same edge limit in both directions.
// Flat land and water share the baseline so ordinary beaches stay accessible.
const riseLimit = 100 * Math.sqrt(3) * Math.tan((20 * Math.PI) / 180);
export function steepEdge(a: Tile, b: Tile) {
  return Math.abs((a.elevation ?? 0) - (b.elevation ?? 0)) > riseLimit;
}
