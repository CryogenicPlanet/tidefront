import {
  runwayEnd as stripEnd,
  stripAxis,
  parallel,
  turnAt,
  stand,
} from "./runway";
import * as T from "three";
import type { SculptKit } from "./palette";

const box = new T.BoxGeometry();
// Align the hub with the cap convention in inkArchitecture, so that
// the rim gets a single ink outline instead of spokes on every facet.
const scar = new T.CircleGeometry(1, 9).rotateX(-Math.PI / 2);
scar.setIndex(Array.from({ length: 9 }, (_, i) => [i + 1, i + 2, 0]).flat());
const drum = new T.CylinderGeometry(1, 1, 1, 12);
const vault = new T.CylinderGeometry(1, 1, 1, 8, 1, false, 0, Math.PI);
const ink = "#172e38",
  zinc = "#567979",
  cream = "#d6ceb4",
  orange = "#fc6736",
  amber = "#f1ae59";

// Local +Z follows the runway. Painted lines are flat so the moving aircraft
// can cross them at deck height, including the wing sweep of the large planes.
export function airfield(
  site: SculptKit,
  upgraded: boolean,
  trim: string,
  expanding = false,
  cratered = false,
  runwayWear = 0,
) {
  const slab = (
    c: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw = 0,
  ) => site.add(box, c, x, y, z, w, h, d, yaw);
  const line = (
    c: string,
    x: number,
    z: number,
    w: number,
    d: number,
    yaw = 0,
    y = 0.335,
  ) => slab(c, x, y, z, w, 0.0018, d, yaw);
  const axis = stripAxis;
  const runwayEnd = stripEnd(upgraded);
  // Burnt asphalt is flush with the strip once it reopens. Stagger the
  // scars across the paint, preserving the same positions through repair.
  const scars = cratered ? 3 : runwayWear;
  for (let i = 0; i < scars; i++) {
    const x = axis + [0.038, -0.043, 0.021][i];
    const z = [0.282, -0.11, -0.468][i];
    const r = [0.128, 0.154, 0.093][i] * (cratered ? 1.14 : 0.8);
    site.add(scar, "#573f31", x, 0.338, z, r, 1, r, i);
    site.add(scar, "#23232a", x, 0.34, z, r * 0.78, 1, r * 0.78, i);
    for (let j = 0; j < 7; j++) {
      const angle = i + j * 0.895;
      const spread = r * (j % 2 ? 1.08 : 0.87);
      line(
        j % 3 ? "#343037" : "#a58a69",
        x + Math.sin(angle) * spread,
        z + Math.cos(angle) * spread,
        j % 2 ? 0.014 : 0.027,
        r * (j % 2 ? 0.63 : 0.38),
        angle + 0.29,
        0.342,
      );
    }
  }
  if (cratered) {
    // Keep the closure visible even when the port label collapses at map zoom.
    for (const side of [-1, 1]) {
      for (const angle of [-0.76, 0.76])
        line(amber, axis, side * (runwayEnd - 0.19), 0.05, 0.32, angle, 0.342);
    }
  }
  // Extend the paved apron and retaining walls together. The stands stay
  // fixed so returning planes keep their own berth after construction.
  const end = runwayEnd + 0.244;
  const apronEnd = end - 0.026;
  const piles = Math.ceil(end / 0.215);
  for (const side of [-1, 1]) {
    slab("#66716b", -0.065, 0.156, side * end, 1.266, 0.313, 0.025);
    slab(cream, -0.065, 0.314, side * end, 1.269, 0.014, 0.032);
    for (let j = 0; j < 8; j++)
      slab(
        "#485960",
        -0.653 + j * 0.168,
        0.148,
        side * (end + 0.018),
        0.025,
        0.304,
        0.023,
      );
    slab("#526562", -0.065 + side * 0.634, 0.146, 0, 0.022, 0.322, 2 * end);
    slab(cream, -0.065 + side * 0.635, 0.31, 0, 0.026, 0.015, 2 * end);
    for (let j = 1; j < piles * 2; j++)
      slab(
        "#43555a",
        -0.065 + side * 0.65,
        0.147,
        ((j - piles) * end) / piles,
        0.023,
        0.31,
        0.035,
      );
  }
  const paint = upgraded ? orange : cream;
  slab("#988e77", -0.065, 0.311, 0, 1.261, 0.015, 2 * end - 0.012);
  slab("#637070", -0.06, 0.325, 0, 1.25, 0.014, 2 * apronEnd);
  // Parallel taxi lane with curved lead-ins at both ends of the strip.
  const turn = turnAt(runwayEnd);
  const lane = axis + parallel;
  line("#505f61", lane, 0, 0.13, 2 * turn, 0, 0.333);
  line(amber, lane, 0, 0.006, 2 * turn);
  for (const side of [-1, 1]) {
    const z = side * (turn + 0.096);
    line("#505f61", lane, z, 0.13, 0.192, 0, 0.333);
    line("#bcbba5", 0.395, z, 0.272, 0.006);
    for (let j = 0; j < 12; j++) {
      const theta = ((j + 0.5) * Math.PI) / 12;
      line(
        amber,
        lane - parallel / 2 + (parallel / 2) * Math.cos(theta),
        side * (turn + (parallel / 2) * Math.sin(theta)),
        0.006,
        0.052,
        -side * theta,
        0.337,
      );
    }
    for (const offset of [-0.007, 0.007])
      line(cream, lane, side * (turn - 0.025 + offset), 0.056, 0.004);
    if (upgraded) {
      for (let i = 0; i < 3; i++) {
        const x = 0.331 + i * 0.078;
        slab("#394b51", x, 0.348, side * 0.889, 0.065, 0.032, 0.13);
        slab(
          i === 1 ? "#b05f40" : "#768889",
          x,
          0.368,
          side * 0.889,
          0.065,
          0.012,
          0.13,
        );
      }
    }
  }
  // Expansion joints, parking boxes and taxi lead-ins.
  for (let i = 0; i < 5; i++) {
    const z = stand(i);
    line("#4a585b", 0.298, z - 0.15, 0.525, 0.004, 0, 0.3331);
    for (const side of [-1, 1]) {
      line(cream, 0.211, z + side * 0.138, 0.134, 0.006);
      line(cream, 0.276, z + side * 0.113, 0.006, 0.05);
    }
    line(amber, 0.055, z, 0.245, 0.006);
    line(amber, 0.178, z, 0.006, 0.059);
  }
  slab(
    upgraded ? "#454e50" : "#66665c",
    axis,
    0.326,
    0,
    0.385,
    0.015,
    2 * (runwayEnd + 0.034),
  );
  for (const sign of [-1, 1]) {
    const x = axis + sign * 0.172;
    line(paint, x, 0, upgraded ? 0.013 : 0.006, 2 * (runwayEnd + 0.01));
    line(cream, x + sign * 0.012, 0, 0.0035, 2 * (runwayEnd + 0.01));
    line(paint, axis, sign * (runwayEnd + 0.006), 0.343, 0.01, 0, 0.337);
    for (const side of [-1, 1])
      for (let i = 0; i < 4; i++) {
        line(
          cream,
          axis + side * (0.032 + i * 0.031),
          sign * (runwayEnd - 0.048),
          0.013,
          0.078,
        );
      }
    for (let i = 0; i < 2; i++) {
      line(cream, axis + sign * 0.104, (i ? 1 : -1) * 0.48, 0.022, 0.078);
      line(
        "#343f42",
        axis + sign * 0.042,
        (i ? 1 : -1) * 0.261,
        0.021,
        0.389,
        0,
        0.3347,
      );
    }
    for (let i = 0; i < 9; i++) {
      if (sign === 1 && (i === 0 || i === 8)) continue;
      const z = ((i - 4) * (runwayEnd - 0.058)) / 4;
      slab(ink, x + 0.037 * sign, 0.334, z, 0.016, 0.009, 0.024);
      slab(
        i === 0 || i === 8 ? orange : amber,
        x + 0.037 * sign,
        0.341,
        z,
        0.011,
        0.006,
        0.013,
      );
    }
  }
  const skips = upgraded ? 9 : 7;
  for (let j = -skips; j <= skips; j++)
    line(cream, axis, (j * (runwayEnd - 0.226)) / skips, 0.006, 0.047);
  // Inset threshold number, facing each approach.
  for (const sign of [-1, 1]) {
    const z = sign * (runwayEnd - 0.158);
    // Runway 18 / 36, read from the approaching end.
    for (const [i, digit] of (sign > 0 ? "18" : "36").split("").entries()) {
      const x = axis + sign * (i === 0 ? -0.017 : 0.017);
      if (digit !== "1")
        for (const end of [-1, 0, 1])
          line(cream, x, z + end * 0.025, 0.025, 0.005);
      for (const side of [-1, 1]) {
        if (side < 0 && (digit === "1" || digit === "3")) continue;
        const half = digit === "6" && side > 0;
        line(
          cream,
          x + sign * side * 0.011,
          z + (half ? sign * 0.013 : 0),
          0.005,
          half ? 0.026 : 0.052,
        );
      }
    }
  }
  if (!upgraded) {
    if (expanding) return;
    slab("#ada28a", 0.446, 0.392, -0.408, 0.158, 0.126, 0.278);
    slab(zinc, 0.446, 0.463, -0.408, 0.182, 0.023, 0.298);
    slab(ink, 0.365, 0.39, -0.408, 0.008, 0.09, 0.183);
    slab(ink, 0.421, 0.461, 0.349, 0.009, 0.267, 0.009);
    for (let i = 0; i < 4; i++)
      slab(
        i % 2 ? cream : orange,
        0.442 + i * 0.038,
        0.59 - i * 0.009,
        0.349,
        0.04,
        0.036 - i * 0.006,
        0.034 - i * 0.005,
      );
    return;
  }
  // Segmented barrel roofs. The cylinder's local +X points up after rotation.
  for (const z of [-0.218, 0.117]) {
    slab("#a9aa96", 0.451, 0.38, z, 0.248, 0.105, 0.288);
    site.add(
      vault,
      zinc,
      0.451,
      0.431,
      z,
      0.093,
      0.264,
      0.15,
      0,
      0,
      Math.PI / 2,
    );
    for (const x of [0.323, 0.385, 0.45, 0.515, 0.579])
      site.add(
        vault,
        "#374f55",
        x,
        0.431,
        z,
        0.096,
        0.006,
        0.153,
        0,
        0,
        Math.PI / 2,
      );
    slab("#193440", 0.317, 0.392, z, 0.01, 0.119, 0.25);
    for (const side of [-1, 1]) {
      slab("#455d61", 0.31, 0.391, z + 0.089 * side, 0.011, 0.114, 0.066);
      slab(amber, 0.302, 0.439, z + 0.092 * side, 0.006, 0.012, 0.043);
    }
    slab(cream, 0.311, 0.458, z, 0.018, 0.014, 0.282);
    slab(trim, 0.31, 0.478, z, 0.012, 0.019, 0.121);
    for (const side of [-1, 1])
      slab("#b7b49c", 0.45, 0.516, z + 0.036 * side, 0.218, 0.008, 0.017);
  }
  // Octagonal glazed cab, overhanging canopy and a narrow sun-facing window.
  const tower = (c: string, y: number, r0: number, r1: number, h: number) =>
    site.add(
      new T.CylinderGeometry(r1, r0, h, 8),
      c,
      0.459,
      y,
      0.491,
      1,
      1,
      1,
      Math.PI / 8,
    );
  slab("#92998e", 0.455, 0.39, 0.477, 0.181, 0.12, 0.25);
  slab(ink, 0.455, 0.439, 0.477, 0.193, 0.016, 0.25);
  tower("#adb1a4", 0.52, 0.077, 0.056, 0.15);
  tower(ink, 0.602, 0.064, 0.103, 0.033);
  tower(cream, 0.623, 0.111, 0.111, 0.011);
  tower("#1e3d48", 0.661, 0.085, 0.103, 0.066);
  tower("#adbaa9", 0.702, 0.117, 0.117, 0.016);
  tower(zinc, 0.717, 0.083, 0.077, 0.017);
  for (let j = 0; j < 8; j++) {
    const a = ((j + 0.5) * Math.PI) / 4;
    slab(
      ink,
      0.459 + Math.sin(a) * 0.094,
      0.661,
      0.491 + Math.cos(a) * 0.094,
      0.007,
      0.068,
      0.007,
    );
  }
  slab(amber, 0.368, 0.67, 0.493, 0.008, 0.012, 0.05);
  slab(ink, 0.453, 0.799, 0.49, 0.007, 0.156, 0.007);
  slab(orange, 0.453, 0.881, 0.49, 0.012, 0.017, 0.012);
  slab(ink, 0.453, 0.821, 0.49, 0.081, 0.007, 0.008);
  for (const x of [0.381, 0.511]) {
    site.add(drum, "#d6cab1", x, 0.404, -0.532, 0.056, 0.143, 0.056);
    site.add(drum, ink, x, 0.471, -0.532, 0.058, 0.009, 0.058);
    site.add(drum, "#bdbba4", x, 0.478, -0.532, 0.052, 0.009, 0.052);
  }
  slab(ink, 0.453, 0.376, -0.639, 0.196, 0.088, 0.071);
  slab(zinc, 0.453, 0.425, -0.639, 0.203, 0.012, 0.081);
}
