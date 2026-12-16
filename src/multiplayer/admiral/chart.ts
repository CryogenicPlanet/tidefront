import type { View } from "../duel";
const SQ3 = Math.sqrt(3),
  HALF_SQ3 = SQ3 / 2,
  HEX_NEIGHBOR_DIST = 1.74;
type Pt = { x: number; z: number };
export function makeGrid(view: View) {
  const { width, height } = view;
  const midX = (width - 1) / 2;
  const midY = (height - 1) / 2;
  const land = new Set<number>(view.land);
  const chart = new Set<number>(view.chart);
  const lit = new Set<number>(view.lit);

  const tilePos = (tile: number): Pt => {
    const col = tile % width;
    const row = Math.floor(tile / width);
    return {
      x: SQ3 * (col + 0.5 * (row % 2) - midX),
      z: (row - midY) * 1.5,
    };
  };

  const nearestTile = (x: number, z: number): number => {
    const baseRow = Math.min(
      height - 1,
      Math.max(0, Math.round(z / 1.5 + midY)),
    );
    let bestDist = Infinity;
    let bestId = 0;
    for (
      let r = Math.max(0, baseRow - 1);
      r <= Math.min(height - 1, baseRow + 1);
      r++
    ) {
      const col = Math.min(
        width - 1,
        Math.max(0, Math.round(x / SQ3 + midX - 0.5 * (r % 2))),
      );
      const id = r * width + col;
      const p = tilePos(id);
      const d = (x - p.x) ** 2 + (z - p.z) ** 2;
      if (d < bestDist) {
        bestDist = d;
        bestId = id;
      }
    }
    return bestId;
  };

  const neighbors = (tile: number): number[] => {
    const col = tile % width;
    const row = Math.floor(tile / width);
    const p0 = tilePos(tile);
    const out: number[] = [];
    for (
      let r = Math.max(0, row - 1);
      r <= Math.min(height - 1, row + 1);
      r++
    ) {
      for (
        let c = Math.max(0, col - 1);
        c <= Math.min(width - 1, col + 1);
        c++
      ) {
        const id = r * width + c;
        if (id === tile) continue;
        const p1 = tilePos(id);
        if (Math.hypot(p0.x - p1.x, p0.z - p1.z) < HEX_NEIGHBOR_DIST) {
          out.push(id);
        }
      }
    }
    return out;
  };

  // Precompute charted obstacle coordinates for exact hex-segment intersection tests
  // Only charted land can obstruct the projected segment.
  const landPts: { id: number; x: number; z: number }[] = [];
  for (const id of land) {
    const p = tilePos(id);
    landPts.push({ id, x: p.x, z: p.z });
  }
  const peakPts: { id: number; x: number; z: number }[] = [];
  for (const id of view.mountains) {
    const p = tilePos(id);
    peakPts.push({ id, x: p.x, z: p.z });
  }

  const clearSegment = (
    obstacles: readonly { id: number; x: number; z: number }[],
    a: Pt,
    b: Pt,
  ): boolean => {
    const ax = a.x;
    const az = a.z;
    const vx = b.x - ax;
    const vz = b.z - az;
    const lowX = (ax < b.x ? ax : b.x) - 1;
    const highX = (ax > b.x ? ax : b.x) + 1;
    const lowZ = (az < b.z ? az : b.z) - 1;
    const highZ = (az > b.z ? az : b.z) + 1;
    const s0 = vx;
    const s1 = 0.5 * vx + HALF_SQ3 * vz;
    const s2 = -0.5 * vx + HALF_SQ3 * vz;
    const absS0 = Math.abs(s0);
    const absS1 = Math.abs(s1);
    const absS2 = Math.abs(s2);
    const invS0 = absS0 >= 1e-8 ? 1 / s0 : 0;
    const invS1 = absS1 >= 1e-8 ? 1 / s1 : 0;
    const invS2 = absS2 >= 1e-8 ? 1 / s2 : 0;
    const epsLimit = HALF_SQ3 + 1e-8;

    for (let k = 0; k < obstacles.length; k++) {
      const obs = obstacles[k];
      if (obs.x < lowX || obs.x > highX || obs.z < lowZ || obs.z > highZ) {
        continue;
      }
      const ox = obs.x - ax;
      const oz = obs.z - az;
      let start = 0;
      let end = 1;
      if (absS0 < 1e-8) {
        if (Math.abs(ox) > epsLimit) continue;
      } else {
        const l = (ox - HALF_SQ3) * invS0;
        const r = (ox + HALF_SQ3) * invS0;
        if (l < r) {
          if (l > start) start = l;
          if (r < end) end = r;
        } else {
          if (r > start) start = r;
          if (l < end) end = l;
        }
        if (start > end + 1e-8) continue;
      }
      const d1 = 0.5 * ox + HALF_SQ3 * oz;
      if (absS1 < 1e-8) {
        if (Math.abs(d1) > epsLimit) continue;
      } else {
        const l = (d1 - HALF_SQ3) * invS1;
        const r = (d1 + HALF_SQ3) * invS1;
        if (l < r) {
          if (l > start) start = l;
          if (r < end) end = r;
        } else {
          if (r > start) start = r;
          if (l < end) end = l;
        }
        if (start > end + 1e-8) continue;
      }
      const d2 = -0.5 * ox + HALF_SQ3 * oz;
      if (absS2 < 1e-8) {
        if (Math.abs(d2) > epsLimit) continue;
      } else {
        const l = (d2 - HALF_SQ3) * invS2;
        const r = (d2 + HALF_SQ3) * invS2;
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
  };

  const openKnownWater = (a: Pt, b: Pt): boolean => clearSegment(landPts, a, b);
  const acrossKnownRidge = (a: Pt, b: Pt): boolean => {
    const startId = nearestTile(a.x, a.z);
    const endId = nearestTile(b.x, b.z);
    if (startId === endId) return false;
    return !clearSegment(
      peakPts.filter((p) => p.id !== startId && p.id !== endId),
      a,
      b,
    );
  };

  const nearestWaterTile = (
    x: number,
    z: number,
    fallback: number,
    avoid?: ReadonlySet<number>,
  ): number => {
    const center = nearestTile(x, z);
    if (!land.has(center) && !avoid?.has(center)) return center;
    const visited = new Set<number>([center]);
    let frontier = [center];
    for (let ring = 0; ring < 3; ring++) {
      const next: number[] = [];
      let best = -1;
      let bestD = Infinity;
      for (const cur of frontier) {
        for (const id of neighbors(cur)) {
          if (visited.has(id)) continue;
          visited.add(id);
          next.push(id);
          if (land.has(id) || avoid?.has(id)) continue;
          const p = tilePos(id);
          const d = Math.hypot(p.x - x, p.z - z);
          if (d < bestD) {
            bestD = d;
            best = id;
          }
        }
      }
      if (best !== -1) return best;
      frontier = next;
    }
    return fallback;
  };

  return {
    width,
    height,
    land,
    chart,
    lit,
    tilePos,
    nearestTile,
    neighbors,
    openKnownWater,
    acrossKnownRidge,
    nearestWaterTile,
  };
}
