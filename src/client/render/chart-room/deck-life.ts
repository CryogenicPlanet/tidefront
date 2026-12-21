import * as T from "three";
import { miniature } from "./miniature";
import { flightFor, type Fighter } from "../../../game/air";
import type { State } from "../../../game/isles";
import { aircraftHP, isSupportAir } from "../../../game/unit-spec";
import { smooth } from "../../../game/motion";
import { unitPresentation } from "../unit-presentation";
import { apron, parking } from "./deck";

// Local, presentation-only choreography. The aft fighter rolls onto the
// outboard lift before it descends, then returns by the same path.
export function apronCycle(time: number) {
  const phase = time % 12;
  const tow = smooth((phase - 0.15) / 2.15) - smooth((phase - 5.6) / 2.15);
  const drop = smooth((phase - 2.4) / 1.1) - smooth((phase - 4.35) / 1.1);
  return { tow, drop };
}

type Watch = { idle: number; clear: number; work: number; offset: T.Vector3 };
const floor = 0.167;
// Leave a full interceptor half-span outside the carrier before descending.
export const liftCenter = 0.344;
// Roll aft into the straight section of deck before crossing the gunwale.
export const towAft = 0.085;
const travel = liftCenter - apron(0);
const amber = 0xffb429,
  ivory = 0xfff4c6,
  steel = 0x577078,
  ink = 0x182432;

export function deckLife(scene: T.Scene, g: State) {
  const watches = new WeakMap<T.Mesh, Watch>();
  const offsets = new Map<number, T.Vector3>();
  const geometry = miniature();
  const material = new T.MeshStandardMaterial({ roughness: 0.75 });
  const batch = new T.InstancedMesh(geometry, material, 1536);
  batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
  batch.frustumCulled = false;
  batch.castShadow = batch.receiveShadow = true;
  batch.layers.set(1);
  batch.count = 0;
  scene.add(batch);
  const local = new T.Object3D(),
    frame = new T.Object3D();
  const basis = new T.Matrix4(),
    matrix = new T.Matrix4(),
    color = new T.Color();
  function box(
    tint: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    l: number,
    tilt = 0,
  ) {
    if (batch.count === batch.instanceMatrix.count) return;
    local.position.set(x, y, z);
    local.scale.set(w, h, l);
    local.rotation.x = tilt;
    local.updateMatrix();
    matrix.multiplyMatrices(basis, local.matrix);
    batch.setMatrixAt(batch.count, matrix);
    batch.setColorAt(batch.count++, color.setHex(tint));
  }
  function at(
    ship: T.Mesh,
    x: number,
    y: number,
    z: number,
    yaw: number,
    scale = 1,
  ) {
    frame.position.set(x, y, z);
    frame.rotation.y = yaw;
    frame.scale.setScalar(scale);
    frame.updateMatrix();
    basis.multiplyMatrices(ship.matrixWorld, frame.matrix);
  }
  function crew(jacket: number, stride: number, signal = 0) {
    box(ink, 0, 0.002, 0, 0.021, 0.003, 0.017);
    for (const side of [-1, 1]) {
      box(
        ink,
        side * 0.004,
        0.009,
        side * stride * 0.003,
        0.006,
        0.018,
        0.007,
        side * stride * 0.46,
      );
      box(
        ink,
        side * 0.004,
        0.002,
        side * stride * 0.003 + 0.002,
        0.0065,
        0.004,
        0.011,
      );
      box(ink, side * 0.007, 0.034, 0.001, 0.003, 0.007, 0.006);
      const angle = -side * stride * 0.58 - signal * 2.4;
      box(
        jacket,
        side * 0.009,
        0.028 - 0.007 * Math.cos(angle),
        -0.007 * Math.sin(angle),
        0.005,
        0.016,
        0.006,
        angle,
      );
      box(
        ink,
        side * 0.009,
        0.028 - 0.015 * Math.cos(angle),
        -0.015 * Math.sin(angle),
        0.005,
        0.005,
        0.006,
        angle,
      );
      if (signal)
        box(
          ivory,
          side * 0.009,
          0.028 - 0.017 * Math.cos(angle),
          -0.017 * Math.sin(angle),
          0.003,
          0.014,
          0.003,
          angle,
        );
    }
    box(jacket, 0, 0.023, 0, 0.014, 0.015, 0.011);
    box(ivory, 0, 0.026, 0, 0.0145, 0.002, 0.012);
    box(ink, 0, 0.033, 0.001, 0.011, 0.008, 0.012);
    box(0x385463, 0, 0.033, 0.0068, 0.011, 0.005, 0.003);
    box(ink, 0, 0.017, 0, 0.015, 0.003, 0.012);
    box(jacket, 0, 0.038, 0, 0.014, 0.007, 0.015);
    box(ivory, 0, 0.042, 0, 0.004, 0.001, 0.014);
  }
  function lift(
    ship: T.Mesh,
    tow: number,
    drop: number,
    time: number,
    tug: number,
    detail: number,
  ) {
    const z = parking(0) - towAft + 0.032;
    const y = floor - 0.067 * drop;
    at(ship, 0.242 * (1 - detail), y * (1 - detail), z * (1 - detail), 0, detail);
    // A fixed threshold spans the gap without descending through the hull.
    box(steel, 0.244, floor - 0.004, z - 0.01, 0.023, 0.009, 0.235);
    for (const side of [-1, 1]) {
      box(ink, 0.248, 0.105, z + side * 0.135, 0.015, 0.12, 0.013);
      box(steel, 0.317, y - 0.029, z + side * 0.108, 0.149, 0.02, 0.016);
    }
    box(ink, liftCenter, y - 0.012, z, 0.176, 0.024, 0.3);
    box(steel, liftCenter, y + 0.0005, z, 0.174, 0.003, 0.296);
    for (const side of [-1, 1]) {
      box(ivory, liftCenter, y + 0.003, z + side * 0.124, 0.13, 0.002, 0.003);
      for (let j = 0; j < 6; j++)
        box(amber, liftCenter + 0.079, y + 0.003, z + side * (0.009 + 0.017 * j), 0.009, 0.002, 0.011);
    }
    if (tug < 0.01) return;
    const x = apron(0) + travel * tow;
    const nose = parking(0) - towAft * smooth(tow * 2) + 0.16;
    at(ship, x, y, nose, Math.PI * 0.5, tug);
    box(ink, 0, 0.009, 0, 0.037, 0.012, 0.064);
    box(amber, 0, 0.017, 0, 0.035, 0.011, 0.061);
    box(steel, 0, 0.027, -0.005, 0.03, 0.014, 0.02);
    box(ivory, 0, 0.035, -0.005, 0.034, 0.004, 0.024);
    box(ink, 0, 0.024, -0.023, 0.027, 0.004, 0.016);
    for (const end of [-1, 1]) box(ivory, end * 0.011, 0.016, 0.03, 0.006, 0.005, 0.004);
    box(0xff7023, 0.011, 0.039, -0.006, 0.006, 0.006, 0.006);
    for (const sign of [-1, 1])
      for (const end of [-1, 1]) {
        box(ink, 0.018 * sign, 0.008, 0.021 * end, 0.008, 0.016, 0.013);
        box(steel, 0.023 * sign, 0.008, 0.021 * end, 0.003, 0.009, 0.007);
      }
    // Connect the drawbar to a small nose strut under the fuselage.
    box(steel, 0.051, 0.009, 0, 0.08, 0.006, 0.007);
    box(ink, 0.088, 0.014, 0, 0.006, 0.024, 0.007);
    box(ink, 0.088, 0.006, 0, 0.01, 0.01, 0.013);
    at(ship, 0.034, floor, -0.365, 2.6, tug);
    crew(amber, 0, 0.58 + 0.34 * Math.sin(time * 5));
  }
  function draw(
    objects: Map<string, T.Mesh>,
    berths: WeakMap<Fighter, { slot: number }>,
    dt: number,
    scale: number,
    bounds: { minX: number; minZ: number; maxX: number; maxZ: number },
  ) {
    batch.count = 0;
    offsets.clear();
    const detail = smooth((scale - 58) / 55);
    if (detail)
      for (const unit of g.units) {
        const job = unitPresentation[unit.kind].action;
        if (job !== "flightDeck" && job !== "hatch") continue;
        const ship = objects.get("u" + unit.id);
        if (!ship?.visible || unit.hp <= 0) continue;
        const { x, z } = ship.position;
        if (
          x < bounds.minX - 1 ||
          x > bounds.maxX + 1 ||
          z < bounds.minZ - 1 ||
          z > bounds.maxZ + 1
        )
          continue;
        // Reserve a complete detail set. Avoid offsetting a plane when
        // there is no instance budget left to draw its platform.
        if (batch.count + 192 > batch.instanceMatrix.count) break;
        const watch = watches.get(ship) ?? {
          idle: 0,
          clear: 0,
          work: 0,
          offset: new T.Vector3(),
        };
        watches.set(ship, watch);
        ship.updateMatrixWorld();
        watch.work += dt;
        const t = watch.work;
        if (job === "hatch") {
          for (const sign of [-1, 1]) {
            const phase = t * 0.83 + sign;
            at(
              ship,
              sign * 0.18,
              0.131,
              -0.572 + 0.15 * Math.sin(phase),
              Math.PI * smooth(0.5 - 6 * Math.cos(phase)),
              detail,
            );
            crew(
              sign === 1 ? amber : 0x62d9ff,
              Math.sin(phase * 13) * Math.cos(phase),
            );
          }
          continue;
        }
        let plane: Fighter | undefined;
        let serviceSlot: number | undefined;
        // Remote tracks are authoritative. Do not infer aircraft readiness
        // from a spotted enemy hull or move a plane during a recorded flight.
        let busy = !!g.remote?.planes;
        for (const f of g.air.fighters) {
          if (unit.team !== 0 || f.team !== unit.team || f.hp <= 0) continue;
          if (f.transit?.to === unit.id) busy = true;
          if (f.home !== unit.id) continue;
          if (f.orbit) {
            if (g.time - f.orbit.start < 2) busy = true;
            continue;
          }
          if (f.transit || f.scout || flightFor(g, f)) busy = true;
          const slot = berths.get(f)?.slot;
          if (slot === 0) plane = f;
          if (f.hp < aircraftHP && slot !== undefined && !isSupportAir(f.model))
            serviceSlot = slot;
        }
        if (!busy) watch.idle += dt;
        watch.clear = T.MathUtils.clamp(
          watch.clear + (busy ? dt * 3.9 : -dt * 1.4),
          0,
          1,
        );
        if (watch.clear === 1) watch.idle = 0;
        const safe = smooth(watch.clear);
        const duty = detail * (1 - safe);
        const { tow, drop } = apronCycle(watch.idle);
        // Return the lift to deck height before sliding inboard on a scramble.
        const transfer = plane
          ? tow *
            smooth((detail - 0.3) / 0.7) *
            (1 - smooth((safe - 0.32) / 0.68))
          : 0;
        const lower = plane
          ? drop * smooth((detail - 0.95) / 0.05) * (1 - smooth(safe / 0.32))
          : 0;
        if (plane && transfer) {
          offsets.set(
            plane.id,
            watch.offset
              .set(travel * transfer, -0.067 * lower, -towAft * smooth(transfer * 2))
              .applyQuaternion(ship.quaternion),
          );
        }
        lift(ship, transfer, lower, t, plane ? duty : 0, detail);
        // The technician and tool cart stay with a damaged parked aircraft.
        // The lift has its own work party, so keep clear during transfer.
        if (serviceSlot !== undefined && duty > 0) {
          const work =
            duty * (serviceSlot === 0 ? 1 - smooth(transfer * 5) : 1);
          const side = Math.sign(apron(serviceSlot));
          const x = apron(serviceSlot) - side * 0.089;
          const z = parking(serviceSlot);
          at(ship, x, floor, z - 0.038, 0, work);
          box(ink, 0, 0.005, 0, 0.022, 0.009, 0.035);
          box(0xca4e37, 0, 0.014, 0, 0.024, 0.013, 0.037);
          box(steel, 0, 0.022, 0, 0.025, 0.003, 0.038);
          at(
            ship,
            x + side * 0.009,
            floor,
            z + 0.013 * Math.sin(t * 1.7),
            (side * Math.PI) / 2,
            work,
          );
          crew(0x69cc9a, 0, 0.52 + 0.16 * Math.sin(t * 6));
        }
        const colors = [0x6cd5ff, 0xed5140, amber, 0x78d577, ivory];
        for (let j = 0; j < 5; j++) {
          const phase = t * (0.55 + 0.037 * j) + j * 2.17;
          const moving = j < 3;
          const step = moving ? Math.cos(phase) : 0;
          const along = moving
            ? [-0.68, 0.05, 0.63][j] + 0.21 * Math.sin(phase)
            : j === 3
              ? 0.281
              : 0.502;
          const across = moving
            ? -0.174 + j * 0.024
            : 0.024 + 0.005 * Math.sin(3 * t + j);
          const edge = along > 0.5 ? -0.141 : -0.198;
          at(
            ship,
            T.MathUtils.lerp(across, edge, safe),
            floor,
            along,
            moving ? Math.PI * smooth(0.5 - step * 6) : 1.5,
            detail,
          );
          crew(
            colors[j],
            Math.sin(phase * 14) * step,
            moving ? 0 : 0.28 + 0.15 * Math.sin(3 * t + j),
          );
        }
      }
    batch.visible = batch.count > 0;
    if (batch.visible) {
      batch.instanceMatrix.needsUpdate = true;
      if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
    }
  }
  return {
    draw,
    offsets,
    dispose() {
      batch.removeFromParent();
      batch.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
