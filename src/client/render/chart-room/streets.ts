import * as T from "three";
import type { SculptKit } from "./palette";

// The board is always viewed from above. Spend the downward faces on streets.
export function openFooting() {
  const shape = new T.BoxGeometry();
  const index = shape.getIndex()!;
  const normal = shape.getAttribute("normal");
  shape.setIndex(Array.from(index.array).filter((i) => normal.getY(i) > -0.99));
  return shape;
}

const slab = openFooting(),
  paving = new T.PlaneGeometry().rotateX(-Math.PI / 2);
const foliage = new T.IcosahedronGeometry(1),
  crown = new T.OctahedronGeometry(1);
const tile = ["#b95633", "#d9844a", "#3e6167", "#884733", "#b75936"];
const canopy = ["#497944", "#80934b", "#35644b", "#5c8144"];

// Infill stays on surveyed access lots. Keep the garrison center and the
// actual paths the trucks use clear, including roads serving other blocks.
export function streets(kit: SculptKit) {
  const roads: [number, number, number, number][] = [];
  const corners: [number, number][] = [];
  function road(x: number, z: number, u: number, v: number) {
    roads.push([x, z, u, v]);
    const w = Math.hypot(u - x, v - z);
    if (w < 0.35) return;
    const angle = Math.atan2(u - x, v - z);
    kit.add(
      paving,
      "#a49a80",
      (x + u) / 2,
      0.296,
      (v + z) / 2,
      0.26,
      1,
      w + 0.04,
      angle,
    );
    for (const s of [-1, 1])
      kit.add(
        paving,
        "#e4ce9d",
        (x + u) / 2 + s * 0.066 * Math.cos(angle),
        0.302,
        (v + z) / 2 - s * 0.066 * Math.sin(angle),
        0.012,
        1,
        w,
        angle,
      );
  }
  function tree(x: number, z: number, i: number) {
    const h = 0.09 + 0.034 * (i % 4);
    kit.add(slab, "#534d3f", x, 0.257, z, 0.032, 0.217, 0.032);
    kit.add(
      foliage,
      canopy[i % 4]!,
      x,
      0.333 + h * 0.4,
      z,
      0.091,
      h,
      0.094,
      i * 1.26,
      0,
      0.14,
      0.52,
    );
    kit.add(
      crown,
      "#90a555",
      x - 0.031,
      0.355 + h * 0.76,
      z - 0.016,
      0.063,
      h * 0.55,
      0.062,
      i * 0.57,
      0,
      0.08,
      0.42,
    );
  }
  function clear(x: number, z: number, r: number) {
    return roads.every(([a, b, c, d]) => {
      const dx = c - a,
        dz = d - b;
      const t = T.MathUtils.clamp(
        ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz || 1),
        0,
        1,
      );
      return Math.hypot(x - a - dx * t, z - b - dz * t) > r + 0.074;
    });
  }
  function fill(seed: number) {
    let count = 0;
    for (const [cx, cz] of corners) {
      // Pocket neighborhoods sit in the wedges between converging roads.
      const spin = seed % 12;
      for (let j = 0; j < 12; j++) {
        const i = (j + spin) % 12,
          a = (i * Math.PI) / 6;
        const x = cx + 0.595 * Math.sin(a),
          z = cz + 0.595 * Math.cos(a);
        if (Math.hypot(x, z) < 1.19 || !clear(x, z, 0.101)) continue;
        if (count++ >= 19) return;
        if (!clear(x, z, 0.191) || (j + seed) % 4 === 0) {
          tree(x, z, j);
          continue;
        }
        const h = 0.11 + 0.039 * ((i + seed) % 4),
          y = 0.302 + h;
        const yaw = Math.round(a / (Math.PI * 0.5)) * Math.PI * 0.5;
        kit.add(slab, "#918571", x, 0.232, z, 0.293, 0.123, 0.328, yaw);
        kit.add(
          slab,
          i % 2 ? "#dfc38e" : "#c5baa4",
          x,
          (y + 0.25) / 2,
          z,
          0.207,
          y - 0.25,
          0.239,
          yaw,
        );
        kit.add(slab, "#354552", x, y - 0.054, z, 0.211, 0.034, 0.242, yaw);
        for (const side of [-1, 1]) {
          kit.add(
            paving,
            tile[(seed + i) % tile.length]!,
            x + side * 0.057 * Math.cos(yaw),
            y + 0.025,
            z - side * 0.057 * Math.sin(yaw),
            0.139,
            1,
            0.282,
            yaw,
            0,
            -side * 0.43,
          );
        }
        kit.add(
          slab,
          "#845d46",
          x + 0.048,
          y + 0.05,
          z + 0.065,
          0.036,
          0.114,
          0.04,
        );
      }
    }
  }
  return {
    road,
    corner: (x: number, z: number) => corners.push([x, z]),
    fill,
    tree,
  };
}
