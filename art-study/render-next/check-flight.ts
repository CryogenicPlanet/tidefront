import assert from "node:assert/strict";
import { create } from "./src/game/isles";
import { prepare, sceneFrame } from "./sequences";
import {
  deckRun,
  parkedSize,
  deckHeading,
} from "./src/client/render/chart-room/deck";
import { flightPoint } from "./src/multiplayer/flight-replay";
import { transfer } from "./src/client/render/chart-room/transfer";
import { angleDelta } from "./src/game/motion";
for (const name of ["outbound", "inbound", "defend", "trio", "scout"]) {
  const g = create("domination");
  const b = {
    recenter() {},
    magnify() {},
    planePosition() {
      return { x: 0, y: 0, z: 0 };
    },
  } as unknown as Parameters<typeof prepare>[1];
  prepare(g, b, name);
  sceneFrame(g, b, name, name === "outbound" || name === "inbound" ? 14 : 11);
  const grounded = new Map<number, { x: number; z: number }[]>();
  let closest = Infinity;
  for (const f of g.air.fighters) {
    if (
      !f.transit &&
      !g.air.flights.get(f.home)?.ids.includes(f.id) &&
      !f.scout
    )
      continue;
    const getPose = (id: number) =>
      id < 0
        ? { x: -92.52, z: 1.5, yaw: Math.PI }
        : { x: g.units[id].x, z: g.units[id].z, yaw: f.team ? -1.95 : 1.18 };
    const slot = f.team || f.home < 0 ? 0 : f.id - 1;
    const raw = (t: number) =>
      flightPoint(
        g,
        f,
        t,
        { slot, origin: slot },
        (id, s, t, p) => ({ ...p, y: 0.19, size: parkedSize }),
        getPose,
      );
    const sample = (t: number) =>
      deckRun(
        g,
        f,
        t,
        raw(t)!,
        f.transit && t > g.time + 5 ? 1 : slot,
        getPose,
        128,
        raw,
        slot,
        1,
      );
    let prev = sample(g.time),
      heading = getPose(f.home).yaw,
      screen = 1;
    let maxJump = 0,
      maxAt = 0,
      seam = 0,
      lastSpeed = 0;
    let turn = 0,
      snap = 0,
      total = 0;
    let taxi = 0;
    for (let i = 1; i <= (f.transit || f.scout ? 600 : 384); i++) {
      const p = sample(g.time + i / 60);
      if (name === "trio" && f.id === 1 && i > 300 && p.lift <= 0.041) {
        const t = g.time + i / 60,
          a = sample(t - 0.045),
          b = sample(t + 0.045);
        const dx = b.x - a.x,
          dz = b.z - a.z;
        const axis = getPose(f.home).yaw;
        const yaw = deckHeading(
          axis,
          Math.atan2(dx, dz),
          Math.hypot(dx, dz),
          p.lift,
        );
        taxi = Math.max(taxi, Math.abs(angleDelta(axis, yaw)));
      }
      if (p.lift < 0.05 && f.team === 0) {
        const others = grounded.get(i) ?? [];
        for (const other of others)
          closest = Math.min(closest, Math.hypot(other.x - p.x, other.z - p.z));
        others.push(p);
        grounded.set(i, others);
      }
      const dx = p.x - prev.x,
        dz = p.z - prev.z,
        s = 0.8 * dz - 0.6 * (p.y - prev.y);
      const speed = Math.hypot(dx, dz, p.y - prev.y) * 60;
      const jump = Math.abs(speed - lastSpeed);
      if (jump > maxJump) {
        maxJump = jump;
        maxAt = i;
      }
      if (p.lift > 0.041 !== prev.lift > 0.041) seam = Math.max(seam, jump);
      lastSpeed = speed;
      const yaw = Math.atan2(dx, dz),
        angle = Math.atan2(dx, s);
      const delta = Math.abs(angleDelta(heading, yaw)),
        proj = Math.abs(angleDelta(screen, angle));
      if (p.lift > 0.05 && delta > turn) {
        turn = delta;
      }
      if (p.lift > 0.05 && proj > snap) {
        snap = proj;
      }
      if (p.lift > 0.05) {
        total += delta;
      }

      heading = yaw;
      screen = angle;
      prev = p;
    }
    if (name === "trio" && f.id === 1) {
      console.log("Aft stand peak taxi angle", (taxi * 180) / Math.PI);
      assert(
        taxi > 0.1 && taxi <= Math.PI / 6,
        "Excessive or absent steering at the aft stand",
      );
    }
    assert.ok(Number.isFinite(total));
    assert.ok(seam < 0.28, name + " speed jump at touchdown or liftoff");
    assert.ok(maxJump < 0.65, name + " acceleration spike at " + maxAt);
    assert.ok(
      turn < Math.PI / 15 && snap < Math.PI / 12,
      name + " has an abrupt heading change",
    );
    if (f.transit)
      assert.ok(total < Math.PI * 1.5, "Unexpected loop in " + name);
    console.log(
      name,
      f.id,
      "jump",
      maxJump.toFixed(2),
      maxAt,
      "seam",
      seam.toFixed(2),
      "turn",
      Math.round(turn * 57.3),
      "screen",
      Math.round(snap * 57.3),
    );
  }
  // Fighter wingspan is .72 times its uniform model scale.
  assert.ok(closest > 0.8 * parkedSize, name + " overlapping jets on deck");
  if (closest < Infinity) console.log(name, "minimum ground spacing", closest);
}

// Recalling a patrol uses the displayed aircraft as the airborne origin.
// A second sample must reuse that original pose even after the model moves.
{
  const deck = {
    x: 0,
    z: 0,
    yaw: 0.29,
    park: -0.335,
    lane: -0.107,
    runway: -0.107,
    height: 0.195,
    edge: -0.803,
  };
  const last = { x: 7, z: 3, y: 3.6, yaw: -1.1 };
  const trip = { arrival: 10 };
  const at = (t: number, x: number) =>
    transfer(trip, t, deck, deck, parkedSize, 0.73, { ...last, x }, true);
  const start = at(0, last.x);
  assert.equal(start.lift, 1);
  assert(
    Math.hypot(start.x - last.x, start.z - last.z, start.y - last.y) < 1e-6,
  );
  assert.deepEqual(at(1, 7), at(1, 5));
  assert.equal(at(10, 0).lift, 0);
}
