import { inStation, stationAt } from "./src/game/fleet";
import assert from "node:assert/strict";
import { create } from "./src/game/isles";
import { angleDelta, clamp01 } from "./src/game/motion";
import { motionClock, sailing } from "./src/client/render/chart-room/sailing";
import { convoy } from "./convoy";
import { Scene } from "three";
import { trails } from "./src/client/render/trails";

for (const pace of [1, 4])
  for (const id of [1, 0, 4]) {
    const g = create("domination"),
      motion = sailing(),
      clock = motionClock();
    const u = g.units.find((u) => u.id === id)!;
    let previous = { x: u.x, z: u.z },
      pose = { ...previous, yaw: 1.18 };
    let speed = 0,
      rate = 0,
      maxTurn = 0,
      maxSpeed = 0,
      maxStep = 0,
      maxRateChange = 0,
      maxSlip = 0,
      maxError = 0,
      frame = 0;
    const sim = {
      magnify() {},
      recenter() {},
      beforeStep() {
        previous = { x: u.x, z: u.z };
      },
      draw(time: number, dt: number, simTime: number, planning: boolean) {
        const alpha = clamp01(1 - (g.time - simTime) / 0.05);
        const p = {
          x: previous.x + (u.x - previous.x) * alpha,
          z: previous.z + (u.z - previous.z) * alpha,
        };
        const old = { ...pose };
        motion.move(
          u,
          pose,
          p,
          clock(simTime, dt).step,
          time,
          undefined,
          planning,
        );
        if (planning) assert.equal(pose.yaw, old.yaw);
        const dx = pose.x - old.x,
          dz = pose.z - old.z;
        const v = Math.hypot(dx, dz) / dt,
          w = (angleDelta(old.yaw, pose.yaw) * 180) / Math.PI / dt;
        maxSpeed = Math.max(maxSpeed, v);
        maxTurn = Math.max(maxTurn, Math.abs(w));
        maxStep = Math.max(maxStep, Math.abs(v - speed));
        maxRateChange = Math.max(maxRateChange, Math.abs(rate - w));
        maxError = Math.max(maxError, Math.hypot(p.x - pose.x, p.z - pose.z));
        if (v > 0.6)
          maxSlip = Math.max(
            maxSlip,
            (Math.abs(angleDelta(pose.yaw, Math.atan2(dx, dz))) * 180) /
              Math.PI,
          );
        speed = v;
        rate = w;
        if (
          process.env.VERBOSE &&
          frame % 6 === 0 &&
          id === Number(process.env.VERBOSE)
        )
          console.log(
            frame,
            ...[
              v,
              w,
              (pose.yaw * 180) / Math.PI,
              pose.x,
              pose.z,
              u.remaining,
              u.path.length,
              (Math.atan2(dx, dz) * 180) / Math.PI,
            ].map((v) => v.toFixed(2)),
          );
      },
    };
    const run = convoy(
      g,
      sim as unknown as Parameters<typeof convoy>[1],
      id === 1 ? "underway" : "convoy",
      pace,
    );
    previous = { x: u.x, z: u.z };
    pose = { ...previous, yaw: 1.18 };
    for (frame = 0; frame < (pace === 1 ? 480 : 211); frame++) run(frame);
    const error = Math.hypot(u.x - pose.x, u.z - pose.z);
    console.log(u.kind, pace, {
      maxSpeed,
      maxTurn,
      maxStep,
      maxRateChange,
      maxSlip,
      maxError,
      error,
    });
    if (pace !== 1) {
      assert(maxSpeed <= 2.15 * pace && maxSpeed > pace);
      assert(
        maxTurn < 85 * pace && maxStep < 0.17 * pace ** 2,
        "Abrupt accelerated movement",
      );
      assert(
        maxError < 0.56 && maxSlip < 3 && error < 0.001,
        "Accelerated movement failed to follow its route",
      );
      continue;
    }
    assert(maxSpeed > 1 && maxSpeed <= 2.15, "Unexpected speed");
    assert(maxTurn < 85 && maxRateChange < 16, "Abrupt helm change");
    assert(maxStep < 0.17, "Jump in forward speed");
    assert(maxSlip < 3, "Hull is sliding sideways");
    assert(
      maxError < 0.56 && error < 0.001,
      "Excessive drift from the simulation",
    );
  }

// One actual carrier order moves the whole linked group. Every escort should
// follow its own water track and hold its assigned offset throughout the bend.
{
  const g = create("domination"),
    motion = sailing(),
    clock = motionClock();
  const poses = new Map<number, { x: number; z: number; yaw: number }>();
  const previous = new Map<number, { x: number; z: number }>();
  let maxDrift = 0,
    maxTurn = 0;
  const sim = {
    magnify() {},
    recenter() {},
    beforeStep() {
      for (const u of g.units) previous.set(u.id, { x: u.x, z: u.z });
    },
    draw(time: number, dt: number, simTime: number, planning: boolean) {
      const alpha = clamp01(1 - (g.time - simTime) / 0.05);
      const carrier = g.units[0];
      const { step } = clock(simTime, dt);
      for (const u of g.units) {
        const prior = previous.get(u.id) ?? u;
        const p = {
          x: prior.x + (u.x - prior.x) * alpha,
          z: prior.z + (u.z - prior.z) * alpha,
        };
        const pose = poses.get(u.id) ?? { ...p, yaw: 1.18 };
        const old = pose.yaw;
        motion.move(
          u,
          pose,
          p,
          step,
          time,
          u === carrier ? undefined : carrier,
          planning,
        );
        if (planning) assert.equal(pose.yaw, old);
        poses.set(u.id, pose);
        maxTurn = Math.max(
          maxTurn,
          (Math.abs(angleDelta(old, pose.yaw)) * 180) / Math.PI / dt,
        );
        if (u === carrier) continue;
        assert(inStation(u, carrier));
        const target = stationAt(u, poses.get(carrier.id)!);
        maxDrift = Math.max(
          maxDrift,
          Math.hypot(pose.x - target.x, pose.z - target.z),
        );
      }
    },
  };
  const run = convoy(
    g,
    sim as unknown as Parameters<typeof convoy>[1],
    "convoy-fleet",
  );
  const start = g.units[0].x;
  for (let frame = 0; frame < 480; frame++) run(frame);
  assert(g.units.length === 4 && g.units[0].x - start > 6);
  assert(maxDrift < 0.001 && maxTurn < 65);
  console.log("Linked fleet", { maxDrift, maxTurn });
}

// The arms and stern churn start with a transparent section of zero
// width even if the first moving frame is already at cruising speed.
{
  const wake = trails(new Scene());
  for (let i = 0; i <= 20; i++) {
    const time = i / 30;
    wake.sample(
      5,
      { x: 0, y: 0, z: Math.max(0, i - 4) / 24, yaw: 0, time },
      false,
      1,
    );
    wake.draw(time);
  }
  const buffer = wake.mesh.geometry;
  const { params, position } = buffer.attributes;
  const vertices = (buffer.drawRange.count * 2) / 3;
  assert(vertices >= 72);
  for (let i = vertices - 12; i < vertices; i += 4) {
    assert.equal(params.getZ(i), 0);
    assert.equal(position.getX(i), position.getX(i + 1));
    assert(params.getZ(i + 2) > 0);
    assert.equal(params.getZ(i + 2), params.getZ(i - 12));
  }
  wake.draw(1);
  assert(!wake.mesh.visible, "Unseen ship retained a wake");
}
