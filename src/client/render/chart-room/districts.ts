import { openFooting, streets } from "./streets";
import { cityBase, cityTileOfBase } from "../../../game/air";
import { airfield } from "./airfield";
import type { State, Tile, City } from "../../../game/isles";
import { SculptKit } from "./palette";
import * as T from "three";

type Use =
  | "airfield"
  | "strip"
  | "center"
  | "works"
  | "storage"
  | "village"
  | "worksSite"
  | "storageSite"
  | "airSite";
export type District = { tile: Tile; use: Use; via: Tile; angle: number };
export function portAngle(g: State, id: number) {
  const t = g.grid.tiles[id];
  let x = 0,
    z = 0;
  const { chart } = g.op.seats[0].intel;
  for (const i of g.grid.neighbors[id]) {
    if (!chart.has(i)) continue;
    const v = g.grid.tiles[i];
    if (!v.land) {
      x += v.x - t.x;
      z += v.z - t.z;
    }
  }
  return Math.hypot(x, z) > 0.01 ? Math.atan2(x, z) : 0;
}
export type DistrictLayout = { lots: District[]; compact: Use[] };

// Keep a working strip even when the port has no fixed-wing aircraft.
// Incoming transfers need their destination drawn before touchdown.
export function droneStrips(g: State, active = new Set<number>()) {
  active.clear();
  for (const { team, home, state } of g.air.drones) {
    if (team !== 0 || state.mode === "lost") continue;
    if (home < 0) active.add(cityTileOfBase(home));
    if (
      state.mode === "patrol" &&
      state.transfer !== undefined &&
      state.transfer < 0
    )
      active.add(cityTileOfBase(state.transfer));
  }
  return active;
}

export function districtsFor(g: State, city: City, level: number) {
  return districtLayout(g, city, level).lots;
}

// Leave the first ring open for the gate approach and garrison. The second
// ring is reached through a known land neighbour, never across an inlet.
export function districtLayout(
  g: State,
  city: City,
  level: number,
  previous?: DistrictLayout,
  strips = droneStrips(g),
): DistrictLayout {
  const map = g.grid,
    port = map.tiles[city.tile];
  const { chart, ports } = g.op.seats[0].intel;
  const land = (id: number) =>
    chart.has(id) &&
    !ports.has(id) &&
    map.tiles[id].land &&
    !map.tiles[id].mountain;
  const inner = map.neighbors[city.tile].filter(land);
  const outer = new Map<number, Tile>();
  for (const via of inner)
    for (const id of map.neighbors[via]) {
      if (land(id) && !inner.includes(id) && !outer.has(id))
        outer.set(id, map.tiles[via]);
    }
  const own = city.team === 0 && ports.get(city.tile)?.team === 0;
  const uses: Use[] = [];
  // The active runway and civic blocks keep their lots. Append completed
  // industries in purchase order, then queue construction in the free lots.
  // Short islands use the harbor fallback instead of displacing a tenant.
  const runway =
    own &&
    (strips.has(city.tile) ||
      g.air.fighters.some(
        (f) =>
          !f.team &&
          f.hp > 0 &&
          !f.grounded &&
          (f.home === cityBase(city.tile) ||
            f.transit?.to === cityBase(city.tile)),
      ));
  if (runway)
    uses.push(city.buildings.includes("aviation") ? "airfield" : "strip");
  if (level >= 3) uses.push("village");
  if (level >= 4) uses.push("center");
  if (own) {
    for (const name of city.buildings) {
      if (name === "aviation" && !runway) uses.push("airfield");
      if (name === "factory") uses.push("works");
      if (name === "depot") uses.push("storage");
    }
    for (const job of city.jobs) {
      if (job.remaining <= 0) continue;
      if (job.kind === "aviation" && !runway) uses.push("airSite");
      if (job.kind === "factory") uses.push("worksSite");
      if (job.kind === "depot") uses.push("storageSite");
    }
  }
  const plan: District[] = [];
  // A rush can complete slot two before slot one. Keep all surviving lots
  // (including their approach roads) before placing any newcomers.
  const identity = (use: Use) => {
    if (use === "strip" || use === "airSite") return "airfield";
    if (use === "worksSite") return "works";
    if (use === "storageSite") return "storage";
    return use;
  };
  for (const old of previous?.lots ?? []) {
    const id = old.tile.id;
    if (
      !outer.has(id) ||
      !inner.includes(old.via.id) ||
      !map.neighbors[old.via.id].includes(id)
    )
      continue;
    const index = uses.findIndex((use) => identity(use) === identity(old.use));
    if (index < 0) continue;
    const [use] = uses.splice(index, 1);
    plan.push({
      tile: map.tiles[id],
      via: map.tiles[old.via.id],
      angle: old.angle,
      use,
    });
    outer.delete(id);
  }
  // An arriving aircraft needs a working runway. Reclaim a decorative
  // lot first, leaving actual industry in place wherever possible.
  if (
    runway &&
    !outer.size &&
    uses.some((use) => identity(use) === "airfield") &&
    plan.length
  ) {
    const civic = plan.findIndex(
      (d) => d.use === "village" || d.use === "center",
    );
    const [displaced] = plan.splice(civic, 1);
    outer.set(displaced.tile.id, displaced.via);
    uses.push(displaced.use);
  }
  const compact: Use[] = [];
  for (const use of uses) {
    // A wharf site also occupies a real footprint. Cancelling another
    // job must not move it inland just because a plot opened up.
    const key = identity(use);
    if (
      !outer.size ||
      (previous?.compact.includes(key) && !(runway && key === "airfield"))
    ) {
      if (key === "works" || key === "storage" || key === "airfield")
        compact.push(key);
      continue;
    }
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
    const tile = map.tiles[id],
      via = outer.get(id)!;
    const dx = tile.x - via.x,
      dz = tile.z - via.z;
    const angle =
      use === "airfield" || use === "strip" || use === "airSite"
        ? Math.atan2(dx, dz) + Math.PI * 0.5
        : 0;
    plan.push({ tile, via, use, angle });
    outer.delete(id);
  }
  return { lots: plan, compact };
}

const box = openFooting(),
  cylinder = new T.CylinderGeometry(1, 1, 1, 10);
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
const plaza = new T.CircleGeometry(1, 12).rotateX(-Math.PI / 2);
const marking = new T.PlaneGeometry().rotateX(-Math.PI / 2);
const pave = "#928978",
  white = "#dcd7c7",
  dark = "#343f4a",
  tile = "#884d35",
  slate = "#51565a",
  glass = "#244556";
// Share the exact tangent and junction geometry with the animated traffic.
export function districtRoads(
  port: Tile,
  plan: District[],
  yaw: number,
  radius: number,
  road: (x: number, z: number, endX: number, endZ: number) => void,
  court?: (vx: number, vz: number) => void,
) {
  const roads = new Set<number>();
  let gateBuilt = false;

  const gx = -Math.sin(yaw) * radius,
    gz = -Math.cos(yaw) * radius;
  for (const { tile: lot, use, via } of plan) {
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
    const setback =
      use === "airfield" || use === "strip" || use === "airSite"
        ? 0.385
        : 0.402;
    const endX = dx - Math.sin(end) * setback,
      endZ = dz - Math.cos(end) * setback;
    if (gated && !gateBuilt) {
      road(gx * 0.69, gz * 0.69, entryX, entryZ);
      gateBuilt = true;
    }
    if (fork) {
      if (!roads.has(via.id)) {
        court?.(vx, vz);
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
  }
}
export function addDistricts(
  kit: SculptKit,
  port: Tile,
  plan: District[],
  trim: string,
  yaw: number,
  radius: number,
  expandingStrip = false,
  cratered = false,
  runwayWear = 0,
) {
  const neighborhood = streets(kit);
  function road(x: number, z: number, endX: number, endZ: number) {
    neighborhood.road(x, z, endX, endZ);
    const dx = endX - x,
      dz = endZ - z;
    const length = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz);
    kit.add(
      box,
      "#af9e7f",
      (x + endX) * 0.5,
      0.232,
      (z + endZ) * 0.5,
      0.115,
      0.139,
      length + 0.044,
      angle,
    );
    kit.add(
      marking,
      "#4c5e60",
      (x + endX) / 2,
      0.303,
      (z + endZ) / 2,
      0.094,
      1,
      length + 0.028,
      angle,
    );
    const dashes = Math.floor(length / 0.155);
    for (let i = 0; i < dashes; i++) {
      const t = (i + 0.5) / dashes;
      kit.add(
        marking,
        "#efc583",
        x + dx * t,
        0.304,
        z + dz * t,
        0.008,
        1,
        0.073,
        angle,
      );
    }
  }
  districtRoads(port, plan, yaw, radius, road, (vx, vz) => {
    neighborhood.corner(vx, vz);
    // A flush circular market square keeps the garrison anchor unobstructed.
    kit.add(cylinder, "#aa9679", vx, 0.247, vz, 0.336, 0.119, 0.336);
    kit.add(cylinder, "#475754", vx, 0.309, vz, 0.299, 0.009, 0.299);
    kit.add(plaza, "#beae8a", vx, 0.317, vz, 0.158, 1, 0.158);
    kit.add(plaza, "#627849", vx, 0.318, vz, 0.137, 1, 0.137);
    for (const side of [-1, 1]) {
      kit.add(marking, "#bfb397", vx, 0.32, vz, 0.267, 1, 0.027, side * 0.785);
      kit.add(plaza, "#3d6342", vx + 0.08 * side, 0.319, vz, 0.042, 1, 0.042);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      kit.add(
        marking,
        white,
        vx + 0.24 * Math.sin(a),
        0.315,
        vz + 0.24 * Math.cos(a),
        0.063,
        1,
        0.01,
        a,
      );
    }
  });
  neighborhood.fill(port.id);
  for (const { tile: lot, use, angle } of plan) {
    const site = new SculptKit();
    const dx = lot.x - port.x,
      dz = lot.z - port.z;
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
      block(slate, x + 0.055, 0.31 + h + 0.05, z - 0.065, 0.041, 0.13, 0.04);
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
    if (use === "airfield" || use === "strip" || use === "airSite") {
      site.add(bank, "#827e55", 0.088, 0.19, 0, 0.956, 0.232, 1.48);
      if (use !== "airSite")
        airfield(
          site,
          use === "airfield",
          trim,
          expandingStrip,
          cratered,
          runwayWear,
        );
      else {
        block(pave, 0.088, 0.31, 0, 0.95, 0.013, 1.47);
        for (const x of [-0.336, -0.034]) {
          block("#645d52", x, 0.318, 0, 0.022, 0.005, 1.405);
          for (let i = -4; i <= 4; i++)
            block("#f1c783", x, 0.322, i * 0.154, 0.025, 0.005, 0.083);
        }
        for (const z of [-0.595, 0.595])
          for (let i = 0; i < 5; i++)
            block(white, -0.272 + 0.043 * i, 0.32, z, 0.019, 0.006, 0.095);
      }
    } else {
      for (const side of [-1, 1]) {
        neighborhood.tree(dx + side * 0.558, dz - 0.312, lot.id % 5);
        neighborhood.tree(dx + side * 0.537, dz + 0.357, (lot.id + 1) % 4);
        if (side === 1)
          neighborhood.tree(dx + side * 0.288, dz + 0.529, (lot.id + 2) % 4);
        site.add(marking, "#68685b", 0, 0.315, side * 0.405, 0.875, 1, 0.055);
      }
      site.add(bank, "#817859", 0, 0.165, 0, 0.974, 0.252, 0.897);
      site.add(verge, "#889058", 0, 0.284, 0, 0.98, 0.045, 0.9);
      block(pave, 0, 0.31, 0, 0.965, 0.008, 0.883);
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
          for (const s of [-1, 1]) {
            site.add(
              marking,
              "#394751",
              x + 0.037 * s,
              h + 0.403,
              z,
              0.053,
              1,
              0.087,
            );
            site.add(
              marking,
              "#819292",
              x + 0.037 * s,
              h + 0.404,
              z,
              0.04,
              1,
              0.067,
            );
          }
          block(white, x, h + 0.316, z, 0.274, 0.04, 0.267);
          block(slate, x, h + 0.368, z, 0.175, 0.067, 0.14);
        }
      } else if (use === "works") {
        block("#84918e", 0, 0.503, -0.03, 0.78, 0.392, 0.56);
        for (let i = 0; i < 4; i++) {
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
          // Runs of skylights on the raised side of each sawtooth roof.
          for (let j = 0; j < 4; j++)
            site.add(
              marking,
              j === 1 ? "#8da7a5" : glass,
              -0.259 + i * 0.2,
              0.786,
              -0.236 + j * 0.137,
              0.054,
              1,
              0.122,
              0,
              0,
              0.32,
            );
        }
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
        // A delivery truck is parked outside the loading doors.
        block(dark, -0.07, 0.34, 0.361, 0.217, 0.045, 0.082);
        block("#bd6c3d", -0.106, 0.39, 0.361, 0.15, 0.072, 0.085);
        block(glass, 0.006, 0.38, 0.361, 0.058, 0.053, 0.08);
        block(white, 0.006, 0.412, 0.361, 0.06, 0.012, 0.083);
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
      } else if (use === "village") {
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
