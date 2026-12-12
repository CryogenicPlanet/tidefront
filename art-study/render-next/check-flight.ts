import assert from "node:assert/strict";
import { create } from "./src/game/isles";
import { prepare, sceneFrame } from "./sequences";
import { deckRun } from "./src/client/render/chart-room/deck";
import { flightPoint } from "./src/multiplayer/flight-replay";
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
        (id, s, t, p) => ({ ...p, y: 0.19, size: 0.266 }),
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
    let turn = 0,
      snap = 0,
      total = 0;
    for (let i = 1; i <= (f.transit || f.scout ? 600 : 384); i++) {
      const p = sample(g.time + i / 60);
      const dx = p.x - prev.x,
        dz = p.z - prev.z,
        s = 0.8 * dz - 0.6 * (p.y - prev.y);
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
    assert.ok(Number.isFinite(total));
    assert.ok(
      turn < Math.PI / 15 && snap < Math.PI / 12,
      name + " has an abrupt heading change",
    );
    if (f.transit)
      assert.ok(total < Math.PI * 1.5, "Unexpected loop in " + name);
    console.log(
      name,
      f.id,
      "peak degrees per frame",
      Math.round(turn * 57.3),
      "screen",
      Math.round(snap * 57.3),
    );
  }
}
