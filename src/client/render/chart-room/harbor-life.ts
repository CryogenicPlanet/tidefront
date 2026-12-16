import * as T from "three";
import { miniature } from "./miniature";
import type { State } from "../../../game/isles";
import { smooth } from "../../../game/motion";
import { districtRoads, type District } from "./districts";
import { portScale, type Reservation } from "./settlement";

type Road = { x: number; z: number; yaw: number; length: number };
type Dock = {
  id: number;
  x: number;
  z: number;
  level: number;
  yaw: number;
  roads: Road[];
  building: boolean;
  battery: boolean;
};
const ink = 0x172a32,
  glass = 0x26495a,
  ivory = 0xffedc8,
  amber = 0xffb52e,
  vermilion = 0xec5625,
  blue = 0x188fad,
  steel = 0x627783;
const sides = [-1, 1];
const limit = 2048;
const quayRoad = { x: -0.53, z: 0.564, yaw: Math.PI / 2, length: 1.04 };

// Everything from boot soles to the crane spreader uses one renderer-owned
// batch. Idle time is presentation-only and has no effect on the simulation.
export function harborLife(scene: T.Scene) {
  const docks: Dock[] = [];
  const mesh = new T.InstancedMesh(
    miniature(),
    new T.MeshStandardMaterial({ roughness: 0.78 }),
    limit,
  );
  mesh.name = "Harbor traffic";
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.receiveShadow = mesh.castShadow = true;
  mesh.setColorAt(0, new T.Color());
  mesh.instanceColor?.setUsage(T.DynamicDrawUsage);
  scene.add(mesh);
  const obj = new T.Object3D(),
    tint = new T.Color();
  let ox = 0,
    oz = 0,
    heading = 0,
    cos = 1,
    sin = 0;
  function frame(x: number, z: number, yaw: number) {
    ox = x;
    oz = z;
    heading = yaw;
    cos = Math.cos(yaw);
    sin = Math.sin(yaw);
  }
  function box(
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw = 0,
    tilt = 0,
  ) {
    const i = mesh.count++;
    obj.position.set(ox + cos * x + sin * z, y, oz + cos * z - sin * x);
    obj.rotation.set(tilt, heading + yaw, 0, "YXZ");
    obj.scale.set(w, h, d);
    obj.updateMatrix();
    mesh.setMatrixAt(i, obj.matrix);
    mesh.setColorAt(i, tint.setHex(color));
  }
  function vehicle(clock: number, road: Road, truck: boolean) {
    // Pull to a stop before turning around in the apron.
    const phase = clock % (road.length * 5 + 0.8);
    const t =
      smooth(phase / (road.length * 2.5)) -
      smooth((phase - road.length * 2.5 - 0.4) / (road.length * 2.5));
    const turn =
      smooth((phase - road.length * 2.5) / 0.4) +
      smooth((phase - road.length * 5 - 0.4) / 0.4);
    const yaw = turn * Math.PI;
    // Swing the front over the stopped rear axle while reversing heading.
    const a = road.yaw + yaw;
    const x =
        road.x + Math.sin(road.yaw) * t * road.length + 0.033 * Math.sin(a),
      z = road.z + Math.cos(road.yaw) * t * road.length + 0.033 * Math.cos(a);
    const color = truck ? amber : ivory;
    box(ink, x, 0.32, z, 0.064, 0.026, 0.129, a);
    box(color, x, 0.337, z, 0.061, 0.023, 0.138, a);
    box(
      glass,
      x + 0.032 * Math.sin(a),
      0.355,
      z + 0.032 * Math.cos(a),
      0.056,
      0.022,
      0.049,
      a,
    );
    box(
      color,
      x + 0.032 * Math.sin(a),
      0.369,
      z + 0.032 * Math.cos(a),
      0.061,
      0.008,
      0.048,
      a,
    );
    box(
      truck ? vermilion : blue,
      x - 0.03 * Math.sin(a),
      0.36,
      z - 0.03 * Math.cos(a),
      0.06,
      0.038,
      0.073,
      a,
    );
    // Roof ribs, cab vent, and rear lights read along the direction of travel.
    for (const offset of [-0.053, -0.035, -0.017])
      box(
        truck ? 0xac4026 : 0x14617a,
        x + offset * Math.sin(a),
        0.379,
        z + offset * Math.cos(a),
        0.051,
        0.003,
        0.005,
        a,
      );
    box(
      steel,
      x + 0.033 * Math.sin(a),
      0.374,
      z + 0.033 * Math.cos(a),
      0.025,
      0.005,
      0.019,
      a,
    );
    for (const s of sides) {
      box(
        0xff4526,
        x - 0.069 * Math.sin(a) + s * 0.022 * Math.cos(a),
        0.335,
        z - 0.069 * Math.cos(a) - s * 0.022 * Math.sin(a),
        0.012,
        0.009,
        0.004,
        a,
      );
      box(
        ivory,
        x + 0.069 * Math.sin(a) + s * 0.02 * Math.cos(a),
        0.335,
        z + 0.069 * Math.cos(a) - s * 0.02 * Math.sin(a),
        0.014,
        0.012,
        0.005,
        a,
      );
      for (const k of sides)
        box(
          ink,
          x + 0.044 * k * Math.sin(a) + s * 0.03 * Math.cos(a),
          0.321,
          z + 0.044 * k * Math.cos(a) - s * 0.03 * Math.sin(a),
          0.012,
          0.026,
          0.026,
          a,
        );
    }
  }
  function worker(
    t: number,
    x: number,
    y: number,
    z: number,
    span: number,
    color: number,
  ) {
    const phase = t * 0.46;
    const pos = x + span * Math.sin(phase);
    const stride = Math.cos(phase) * Math.sin(t * 8);
    // Scale all parts around the boots so the worker stays on the quay.
    const scale = 0.43;
    function part(
      tint: number,
      px: number,
      py: number,
      pz: number,
      w: number,
      h: number,
      d: number,
      yaw = 0,
      tilt = 0,
    ) {
      box(
        tint,
        pos + (px - pos) * scale,
        y + (py - y) * scale,
        z + (pz - z) * scale,
        w * scale,
        h * scale,
        d * scale,
        yaw,
        tilt,
      );
    }
    const bob = Math.abs(stride) * 0.005;
    part(color, pos, y + 0.061 + bob, z, 0.036, 0.046, 0.042);
    part(ink, pos, y + 0.089 + bob, z, 0.029, 0.023, 0.029);
    part(ink, pos, y + 0.041 + bob, z, 0.037, 0.007, 0.043);
    part(
      glass,
      pos + 0.014 * Math.tanh(10 * Math.cos(phase)),
      y + 0.09 + bob,
      z,
      0.008,
      0.013,
      0.031,
    );
    part(amber, pos, y + 0.104 + bob, z, 0.041, 0.014, 0.036);
    part(ivory, pos, y + 0.054 + bob, z, 0.037, 0.009, 0.043);
    for (const s of sides) {
      part(
        ink,
        pos + s * stride * 0.016,
        y + 0.023,
        z + s * 0.011,
        0.016,
        0.046,
        0.016,
        Math.PI / 2,
        s * stride * 0.63,
      );
      part(
        color,
        pos - s * stride * 0.017,
        y + 0.058 + bob,
        z + s * 0.025,
        0.014,
        0.043,
        0.015,
        Math.PI / 2,
        -s * stride * 0.75,
      );
    }
  }
  function crane(t: number, level: number) {
    // Hoist, carry, then lower onto the vacant outboard loading bay.
    const cycle = t % 10;
    const u = Math.min(cycle, 10 - cycle);
    const x = 0.804 - 0.271 * smooth((u - 1.32) / 2.2);
    const h =
      0.388 + 0.16 * smooth((u - 0.2) / 1.1) - 0.164 * smooth((u - 3.6) / 1.1);
    box(ink, x, 0.699, 1.086, 0.061, 0.014, 0.118);
    for (const s of sides) {
      box(amber, x, 0.706, 1.086 + s * 0.052, 0.065, 0.012, 0.019);
      box(steel, x + s * 0.03, 0.711, 1.086, 0.008, 0.013, 0.106);
    }
    box(steel, x, 0.679, 1.086, 0.073, 0.045, 0.174);
    for (const s of sides)
      box(ink, x, (0.62 + h) / 2, 1.086 + 0.06 * s, 0.008, 0.62 - h, 0.008);
    box(ink, x, h, 1.086, 0.088, 0.024, 0.162);
    box(
      level === 4 ? vermilion : blue,
      x,
      h - 0.052,
      1.086,
      0.079,
      0.08,
      0.153,
    );
    for (const s of sides)
      box(ivory, x, h - 0.053, 1.086 + 0.057 * s, 0.081, 0.081, 0.007);
  }
  function launch(t: number) {
    const x = -0.217 + 0.025 * Math.sin(t * 0.85),
      z = 1.24 + 0.19 * (1 - Math.cos(t * 0.94)),
      y = 0.012 * Math.sin(t * 2.9);
    box(ink, x, 0.042 + y, z, 0.126, 0.084, 0.294);
    box(ink, x, 0.048 + y, z + 0.147, 0.088, 0.073, 0.088, Math.PI / 4);
    box(vermilion, x, 0.087 + y, z, 0.127, 0.021, 0.294);
    box(ivory, x, 0.117 + y, z + 0.007, 0.094, 0.041, 0.133);
    box(glass, x, 0.149 + y, z + 0.022, 0.083, 0.034, 0.086);
    box(ivory, x, 0.171 + y, z + 0.022, 0.109, 0.012, 0.11);
    box(steel, x, 0.181 + y, z + 0.021, 0.054, 0.009, 0.043);
    box(amber, x, 0.232 + y, z + 0.007, 0.015, 0.012, 0.015);
    box(ink, x, 0.1 + y, z - 0.109, 0.081, 0.01, 0.046);
    for (const s of sides) {
      box(ivory, x + s * 0.046, 0.136 + y, z + 0.018, 0.007, 0.071, 0.009);
      box(ink, x + s * 0.06, 0.083 + y, z, 0.012, 0.012, 0.27);
      box(steel, x + s * 0.041, 0.111 + y, z + 0.108, 0.006, 0.032, 0.007);
      box(ivory, x + s * 0.041, 0.129 + y, z + 0.114, 0.005, 0.005, 0.066);
    }
    box(ink, x, 0.2 + y, z + 0.007, 0.01, 0.057, 0.01);
    for (const s of sides) {
      box(ink, x - 0.069, 0.078 + y, z + s * 0.098, 0.028, 0.042, 0.024);
      const v = Math.sin(t * 0.94);
      box(
        0xbde1d7,
        x + s * 0.079,
        0.018,
        z - v * 0.175,
        0.013,
        0.009,
        0.022 + 0.12 * Math.abs(v),
        -s * 0.19 * v,
      );
    }
  }
  function loader(t: number) {
    const x = 0.397 + 0.095 * Math.sin(t * 1.18);
    const lift = 0.097 + 0.09 * Math.cos(t * 1.18);
    box(ink, x, 0.361, 0.56, 0.11, 0.033, 0.068);
    box(amber, x - 0.007, 0.389, 0.56, 0.098, 0.044, 0.056);
    box(glass, x - 0.014, 0.421, 0.56, 0.043, 0.03, 0.051);
    box(amber, x - 0.014, 0.442, 0.56, 0.05, 0.01, 0.061);
    box(ink, x + 0.056, 0.456, 0.56, 0.013, 0.224, 0.041);
    box(steel, x + 0.098, 0.36 + lift, 0.56, 0.09, 0.009, 0.06);
    box(0xb26632, x + 0.098, 0.39 + lift, 0.56, 0.07, 0.052, 0.056);
  }
  return {
    refresh(
      g: State,
      angles: ReadonlyMap<number, number>,
      plans: ReadonlyMap<number, District[]>,
      reserved: ReadonlyMap<number, Reservation[]>,
    ) {
      docks.length = 0;
      for (const [id, plan] of plans) {
        const port = g.op.seats[0].intel.ports.get(id);
        if (!port || port.team === -1) continue;
        const tile = g.grid.tiles[id],
          yaw = angles.get(id) ?? 0,
          roads: Road[] = [];
        districtRoads(
          tile,
          plan,
          yaw,
          portScale(port.level),
          (x, z, ex, ez) => {
            const dx = ex - x,
              dz = ez - z,
              length = Math.hypot(dx, dz);
            // Trim any portion passing beneath the central town mesh.
            const inset = Math.max(0.095, 1.03 - Math.hypot(x, z));
            if (length - inset < 0.58) return;
            roads.push({
              x: x + (dx * inset) / length,
              z: z + (dz * inset) / length,
              yaw: Math.atan2(dx, dz),
              length: length - inset - 0.09,
            });
          },
        );
        const battery =
          port.team === 0 &&
          !!g.cities
            .find((c) => c.tile === id && c.team === 0)
            ?.buildings.includes("battery");
        docks.push({
          id,
          x: tile.x,
          z: tile.z,
          level: port.level,
          yaw,
          roads,
          battery,
          building: reserved.has(id),
        });
      }
    },
    draw(
      time: number,
      scale: number,
      x: number,
      z: number,
      cam: T.OrthographicCamera,
      visibility: Uint8Array,
    ) {
      mesh.count = 0;
      if (scale > 23)
        for (const dock of docks) {
          if (
            visibility[dock.id] !== 255 ||
            Math.abs(x - dock.x) > cam.right + 4 ||
            Math.abs(z - dock.z) > cam.top * 1.25 + 4
          )
            continue;
          const t = time + dock.id * 0.137,
            r = portScale(dock.level);
          frame(dock.x, dock.z, 0);
          if (scale > 38)
            for (let j = 0; j < Math.min(6, dock.roads.length); j++)
              vehicle(t + j * 2.51, dock.roads[j], j % 2 === 0);
          frame(dock.x, dock.z, dock.yaw);
          cos *= r;
          sin *= r;
          if (dock.level >= 2) launch(t);
          if (dock.level >= 3) crane(t, dock.level);
          if (scale > 48) {
            if (!dock.battery) worker(t, 0.015, 0.279, 0.757, 0.246, vermilion);
            worker(t + 1, 0.468, 0.279, 0.747, 0.108, blue);
            worker(t + 3, -0.511, 0.279, 0.742, 0.098, amber);
            if (dock.building) loader(t);
            else vehicle(t, quayRoad, false);
          }
          if (mesh.count > limit - 300) break;
        }
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) return;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.clearUpdateRanges();
        mesh.instanceColor.addUpdateRange(0, mesh.count * 3);
        mesh.instanceColor.needsUpdate = true;
      }
    },
    dispose() {
      mesh.removeFromParent();
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
}
