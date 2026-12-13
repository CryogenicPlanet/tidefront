import type { State, Tile, City } from "../../../game/isles";
import { SculptKit } from "./palette";
import * as T from "three";

type Use = "airfield" | "strip" | "center" | "works" | "storage" | "village";
export type District = { tile: Tile; use: Use; via: Tile; angle: number };
export function portAngle(g: State, id: number) {
  const t = g.grid.tiles[id];
  let x = 0,
    z = 0;
  for (const i of g.grid.neighbors[id]) {
    if (!g.op!.chart.has(i)) continue;
    const v = g.grid.tiles[i];
    if (!v.land) {
      x += v.x - t.x;
      z += v.z - t.z;
    }
  }
  return Math.hypot(x, z) > 0.01 ? Math.atan2(x, z) : 0;
}
// Leave the first ring open for the gate approach and garrison. The second
// ring is reached through a known land neighbour, never across an inlet.
export function districtsFor(g: State, city: City, level: number): District[] {
  const map = g.grid,
    port = map.tiles[city.tile];
  const land = (id: number) =>
    g.op!.chart.has(id) &&
    !g.op!.ports.has(id) &&
    map.tiles[id].land &&
    !map.tiles[id].mountain;
  const inner = map.neighbors[city.tile].filter(land);
  const outer = new Map<number, Tile>();
  for (const via of inner)
    for (const id of map.neighbors[via]) {
      if (land(id) && !inner.includes(id) && !outer.has(id))
        outer.set(id, map.tiles[via]);
    }
  const own = city.team === 0 && g.op!.ports.get(city.tile)?.team === 0;
  const uses: Use[] = [];
  if (own && city.buildings.includes("aviation")) uses.push("airfield");
  else if (
    own &&
    g.air.fighters.some(
      (f) =>
        !f.team &&
        f.hp > 0 &&
        !f.grounded &&
        (f.home === -city.tile - 1 || f.transit?.to === -city.tile - 1),
    )
  )
    uses.push("strip");
  if (own && city.buildings.includes("factory")) uses.push("works");
  if (own && city.buildings.includes("depot")) uses.push("storage");
  if (level >= 4) uses.push("center");
  if (level >= 3 && uses.length < 3) uses.push("village");
  const plan: District[] = [];
  for (const use of uses) {
    // Prefer lateral sites. Tall buildings on the near side of the camera
    // project up by 0.75 world units per unit of height.
    const score = (id: number) => {
      const t = map.tiles[id],
        dx = t.x - port.x,
        dz = t.z - port.z;
      const gap = Math.min(
        3,
        ...plan.map(({ tile }) => Math.hypot(t.x - tile.x, t.z - tile.z)),
      );
      return (
        gap * 1.3 +
        Math.abs(dx) * 1.1 +
        Math.abs(dz) * 0.3 +
        dx * 0.015 +
        dz * 0.01
      );
    };
    const id = [...outer.keys()].sort(
      (a, b) => score(b) - score(a) || a - b,
    )[0];
    if (id === undefined) break;
    const tile = map.tiles[id],
      via = outer.get(id)!;
    const dx = tile.x - via.x,
      dz = tile.z - via.z;
    const angle =
      use === "airfield" || use === "strip"
        ? Math.atan2(dx, dz) + Math.PI * 0.5
        : 0;
    plan.push({ tile, via, use, angle });
    outer.delete(id);
  }
  return plan;
}

const box = new T.BoxGeometry(),
  cylinder = new T.CylinderGeometry(1, 1, 1, 12);
// Flare the foot of the runway into the ground without expanding the
// paved top or moving any neighboring lots or aircraft stands.
function embankment(x: number, z: number) {
  const mesh = new T.BoxGeometry();
  const points = mesh.attributes.position;
  for (let i = 0; i < points.count; i++) {
    if (points.getY(i) > 0) continue;
    points.setX(i, points.getX(i) * x);
    points.setZ(i, points.getZ(i) * z);
  }
  mesh.computeVertexNormals();
  return mesh;
}
const bank = embankment(1.19, 1.09),
  verge = embankment(1.27, 1.29);
const shrub = new T.IcosahedronGeometry();
const pave = "#928978",
  white = "#dcd7c7",
  dark = "#343f4a",
  tile = "#884d35",
  slate = "#51565a",
  gold = "#daa64b",
  glass = "#244556";
export function addDistricts(
  kit: SculptKit,
  port: Tile,
  plan: District[],
  trim: string,
  yaw: number,
  radius: number,
) {
  const roads = new Set<number>();
  let gateBuilt = false;

  function grove(x: number, z: number, n: number) {
    for (let i = 0; i < n; i++) {
      const px = x + 0.081 * Math.sin(2.4 * i),
        pz = z + 0.086 * Math.cos(2.4 * i);
      const r = 0.081 + 0.029 * Math.sin(i * 1.8 + x);
      kit.add(cylinder, "#694832", px, 0.343, pz, 0.016, 0.155, 0.016);
      for (let j = 0; j < 3; j++)
        kit.add(
          shrub,
          ["#425329", "#5b7333", "#778a39"][j],
          px + r * 0.28 * Math.sin(j * 2.1 + i),
          0.38 + r * 0.41 * j,
          pz + r * 0.27 * Math.cos(j * 2.1 + i),
          r * 0.91,
          r,
          r * 0.91,
          i,
          j,
          0,
          0.45,
        );
    }
  }
  const gx = -Math.sin(yaw) * radius,
    gz = -Math.cos(yaw) * radius;
  function road(x: number, z: number, endX: number, endZ: number) {
    const dx = endX - x,
      dz = endZ - z;
    kit.add(
      box,
      "#af9e7f",
      (x + endX) * 0.5,
      0.232,
      (z + endZ) * 0.5,
      0.115,
      0.139,
      Math.hypot(dx, dz) + 0.044,
      Math.atan2(dx, dz),
    );
  }
  for (const { tile: lot, use, via, angle } of plan) {
    const site = new SculptKit();
    const dx = lot.x - port.x,
      dz = lot.z - port.z;
    const vx = via.x - port.x,
      vz = via.z - port.z;
    // A compact motor court catches the branches before they cross
    // the tile center. Leave the center free for the garrison.
    const fork = plan.some((d) => d.via.id === via.id && d.tile.id !== lot.id);
    const gated = gx * vx + gz * vz > 0.5;
    const entryX = gated ? gx * 1.2 : 0,
      entryZ = gated ? gz * 1.2 : 0;
    const start = Math.atan2(entryX - vx, entryZ - vz);
    const end = Math.atan2(dx - vx, dz - vz);
    const arc = Math.atan2(Math.sin(end - start), Math.cos(end - start));
    const setback = use === "airfield" || use === "strip" ? 0.385 : 0.402;
    const endX = dx - Math.sin(end) * setback,
      endZ = dz - Math.cos(end) * setback;
    if (gated && !gateBuilt) {
      road(gx * 0.69, gz * 0.69, entryX, entryZ);
      gateBuilt = true;
    }
    if (fork) {
      if (!roads.has(via.id)) {
        // Flush junction, low enough for a land unit to stand over it.
        kit.add(box, "#9b927b", vx, 0.271, vz, 0.55, 0.067, 0.55);
        kit.add(box, "#5b655f", vx, 0.307, vz, 0.487, 0.012, 0.487);
        for (const side of [-1, 1])
          kit.add(
            box,
            "#d7b069",
            vx + side * 0.185,
            0.315,
            vz,
            0.011,
            0.004,
            0.375,
          );
        road(
          entryX,
          entryZ,
          vx + 0.21 * Math.sin(start),
          vz + 0.21 * Math.cos(start),
        );
        roads.add(via.id);
      }
      road(vx + 0.21 * Math.sin(end), vz + 0.21 * Math.cos(end), endX, endZ);
    } else {
      // Single access roads run along tangents to a clear central disk.
      // Their shape must never depend on the position of a hidden unit.
      const radius = 0.585;
      const tangent = (x: number, z: number) =>
        Math.acos(Math.min(1, radius / Math.hypot(x - vx, z - vz)));
      const enter = tangent(entryX, entryZ);
      const sweep = Math.abs(arc) - enter - tangent(endX, endZ);
      let x = entryX,
        z = entryZ;
      if (sweep > 0) {
        const steps = Math.ceil(sweep / 0.28);
        for (let i = 0; i <= steps; i++) {
          const a = start + Math.sign(arc) * (enter + (sweep * i) / steps);
          const nx = vx + radius * Math.sin(a),
            nz = vz + radius * Math.cos(a);
          road(x, z, nx, nz);
          x = nx;
          z = nz;
        }
      }
      road(x, z, endX, endZ);
    }
    const block = (
      c: string,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      tilt = 0,
    ) => site.add(box, c, x, y, z, w, h, d, 0, 0, tilt, 0.27);
    const drum = (
      c: string,
      x: number,
      y: number,
      z: number,
      r: number,
      h: number,
    ) => site.add(cylinder, c, x, y, z, r, h, r);
    function house(
      x: number,
      z: number,
      w: number,
      h: number,
      d: number,
      c: string,
    ) {
      block(white, x, 0.309 + h / 2, z, w, h, d);
      for (const side of [-1, 1]) {
        block(
          c,
          x + side * w * 0.25,
          0.31 + h + w * 0.095,
          z,
          w * 0.6,
          0.026,
          d + 0.05,
          -side * 0.39,
        );
        block(
          glass,
          x,
          0.309 + h * 0.52,
          z + side * d * 0.5,
          w * 0.68,
          0.059,
          0.014,
        );
      }
    }
    // Lots are entirely inside a non-mountain land hex.
    if (use === "airfield" || use === "strip") {
      site.add(bank, "#827e55", 0.088, 0.19, 0, 0.956, 0.232, 1.48);
      block("#95896d", 0.088, 0.31, 0, 0.956, 0.014, 1.48);
      // Low equipment shed and a striped field marker, clear of the apron.
      if (use === "strip") {
        block("#c0b197", 0.438, 0.402, -0.411, 0.172, 0.139, 0.275);
        block(slate, 0.438, 0.48, -0.411, 0.187, 0.03, 0.299);
        block(dark, 0.343, 0.397, -0.411, 0.014, 0.102, 0.185);
        drum(white, 0.43, 0.478, 0.35, 0.012, 0.29);
        for (let i = 0; i < 4; i++)
          block(
            i % 2 ? white : "#c25934",
            0.45 + i * 0.044,
            0.61 - i * 0.009,
            0.35,
            0.046,
            0.058 - i * 0.009,
            0.048 - i * 0.006,
          );
      }
      block("#c6b696", 0.23, 0.321, -0.513, 0.27, 0.013, 0.197);
      block(slate, 0.193, 0.322, 0.015, 0.41, 0.019, 0.14);
      block(dark, -0.145, 0.322, 0, 0.41, 0.023, 1.469);
      for (const side of [-1, 1]) {
        block(
          use === "airfield" ? "#ff5e27" : white,
          -0.145 + side * 0.18,
          0.337,
          0,
          0.017,
          0.009,
          1.41,
        );
        block("#bca887", -0.145 + side * 0.201, 0.337, 0, 0.006, 0.009, 1.41);
        for (let j = 0; j < 5; j++)
          block(
            white,
            -0.257 + j * 0.056,
            0.338,
            side * 0.617,
            0.021,
            0.01,
            0.126,
          );
        for (let j = 0; j < 7; j++)
          block(
            gold,
            -0.145 + side * 0.223,
            0.353,
            -0.62 + 0.206 * j,
            0.026,
            0.044,
            0.023,
          );
      }
      for (let j = -4; j <= 4; j++)
        block(white, -0.145, 0.337, j * 0.118, 0.019, 0.009, 0.069);
      block(slate, 0.297, 0.32, 0, 0.53, 0.023, 1.29);
      for (let j = 0; j < 6; j++)
        block(white, 0.178, 0.334, -0.675 + j * 0.27, 0.21, 0.007, 0.012);
      if (use === "airfield") {
        for (const side of [-1, 1]) {
          block("#fa723c", -0.145, 0.337, side * 0.697, 0.36, 0.009, 0.022);
          for (let n = 0; n < 5; n++)
            block(
              "#b6a895",
              -0.145 + side * 0.074,
              0.334,
              -0.457 + n * 0.206,
              0.009,
              0.004,
              0.131,
            );
        }

        // Keep the existing landing centerline and the four parking stands clear.
        for (const z of [-0.25, 0.117]) {
          block("#95a6a3", 0.449, 0.39, z, 0.245, 0.119, 0.288);
          site.add(
            cylinder,
            "#527175",
            0.449,
            0.439,
            z,
            0.147,
            0.255,
            0.102,
            0,
            0,
            Math.PI / 2,
          );
          for (const x of [0.334, 0.41, 0.488, 0.561])
            site.add(
              cylinder,
              dark,
              x,
              0.439,
              z,
              0.149,
              0.009,
              0.105,
              0,
              0,
              Math.PI / 2,
            );
          block("#182c37", 0.316, 0.402, z, 0.013, 0.125, 0.237);
          block(trim, 0.313, 0.479, z, 0.016, 0.021, 0.25);
          for (let j = -2; j <= 2; j++)
            block(
              j === 1 ? "#ffa857" : glass,
              0.31,
              0.452,
              z + 0.041 * j,
              0.008,
              0.017,
              0.031,
            );
        }
        block(slate, 0.44, 0.492, 0.459, 0.109, 0.332, 0.134);
        block(white, 0.44, 0.639, 0.459, 0.189, 0.038, 0.194);
        block(glass, 0.44, 0.692, 0.459, 0.17, 0.075, 0.174);
        block("#bec1ad", 0.44, 0.742, 0.459, 0.194, 0.024, 0.208);
        drum(dark, 0.43, 0.826, 0.459, 0.009, 0.163);
        drum("#ff7844", 0.43, 0.915, 0.459, 0.015, 0.022);
        for (const x of [0.374, 0.508]) {
          drum(white, x, 0.421, -0.55, 0.058, 0.194);
          drum(dark, x, 0.51, -0.55, 0.061, 0.015);
          drum("#c8b79d", x, 0.522, -0.55, 0.055, 0.012);
        }
      }
    } else {
      site.add(bank, "#817859", 0, 0.165, 0, 0.974, 0.252, 0.897);
      site.add(verge, "#889058", 0, 0.284, 0, 0.98, 0.045, 0.9);
      block(pave, 0, 0.31, 0, 0.965, 0.008, 0.883);
      // Plant the two verges facing away from the approach road.
      const sx = Math.sign(dx - vx) || 1,
        sz = Math.sign(dz - vz) || 1;
      grove(dx + sx * 0.56, dz + sz * 0.382, 3);
      if (Math.abs(dx - vx) > 0.6) grove(dx + sx * 0.548, dz - sz * 0.237, 2);
      else grove(dx - sx * 0.386, dz + sz * 0.54, 2);
      if (use === "center") {
        for (const [x, z, h] of [
          [-0.244, -0.144, 0.958],
          [0.182, -0.154, 1.248],
          [-0.253, 0.194, 0.638],
          [0.148, 0.211, 0.776],
        ]) {
          block(glass, x, 0.312 + h * 0.5, z, 0.252, h, 0.247);
          const stone = x < 0 ? "#b6af9d" : "#98a7a7";
          for (let j = 0.42; j < h + 0.3; j += x < 0 ? 0.142 : 0.183)
            block(stone, x, j, z, 0.266, 0.024, 0.261);
          for (const side of [-1, 1]) {
            block(stone, x + side * 0.096, 0.31 + h * 0.5, z, 0.023, h, 0.26);
            block(stone, x, 0.31 + h * 0.5, z + side * 0.063, 0.259, h, 0.018);
          }
          if (h > 0.8)
            block(slate, x + 0.026, h + 0.376, z - 0.016, 0.139, 0.095, 0.16);
          block(white, x, h + 0.316, z, 0.274, 0.04, 0.267);
          block(slate, x, h + 0.368, z, 0.175, 0.067, 0.14);
        }
      } else if (use === "works") {
        block("#84918e", 0, 0.503, -0.03, 0.78, 0.392, 0.56);
        for (let i = 0; i < 4; i++)
          block(
            slate,
            -0.303 + i * 0.2,
            0.736,
            -0.026,
            0.211,
            0.06,
            0.576,
            0.32,
          );
        for (const side of [-1, 1]) {
          const x = side * 0.185;
          drum(tile, x, 0.998, -0.216, 0.074, 0.566);
          for (const h of [1.07, 1.2]) drum(white, x, h, -0.216, 0.077, 0.055);
          drum(dark, x, 1.28, -0.216, 0.08, 0.025);
          block(glass, x, 0.598, 0.258, 0.316, 0.064, 0.019);
          for (let j = -2; j <= 2; j++)
            block(slate, x + 0.061 * j, 0.599, 0.268, 0.011, 0.072, 0.008);
          block(dark, x, 0.423, 0.259, 0.247, 0.207, 0.018);
          block("#e18d53", x, 0.523, 0.271, 0.239, 0.014, 0.01);
        }
      } else if (use === "storage") {
        for (const x of [-0.217, 0.217])
          for (const z of [-0.2, 0.2]) {
            drum(white, x, 0.505, z, 0.17, 0.39);
            drum(trim, x, 0.604, z, 0.174, 0.029);
            drum(dark, x, 0.386, z, 0.173, 0.016);
            for (const d of [-1, 1])
              block(slate, x + 0.019 * d, 0.534, z + 0.17, 0.011, 0.38, 0.01);
            for (let j = 0; j < 7; j++)
              block(dark, x, 0.39 + 0.047 * j, z + 0.178, 0.049, 0.009, 0.011);
            drum(slate, x, 0.716, z, 0.176, 0.029);
            drum("#a6acaf", x, 0.735, z, 0.13, 0.026);
          }
      } else {
        for (const s of [-1, 1])
          for (let j = -1; j <= 1; j++)
            house(
              j * 0.302,
              s * 0.21,
              0.234,
              0.178 + 0.047 * (j + 1),
              0.277,
              j === s ? slate : tile,
            );
      }
    }

    const geom = site.buildGeometry();
    kit.parts.push(geom.rotateY(angle).translate(dx, 0, dz));
  }
}
