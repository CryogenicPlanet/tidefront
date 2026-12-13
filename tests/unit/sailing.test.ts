import { expect, test } from "bun:test";
import { sailing } from "../../src/client/render/chart-room/sailing";
import { defaults } from "../../src/game/archipelago-map";
import { create, stats } from "../../src/game/isles";
import { angleDelta } from "../../src/game/motion";

test("an observed hull carries speed through a 60 degree bend without a catch-up lunge", () => {
  const g = create("domination", 13, { ...defaults, trials: true });
  const tile = (x: number, z: number) => g.grid.tiles[g.grid.id(x, z)];
  const start = tile(31, 10),
    corner = tile(32, 10),
    end = tile(32, 11);
  const enemy = g.units.find((u) => u.team)!;
  for (const kind of ["frigate", "destroyer", "carrier"] as const) {
    for (const dt of [1 / 60, 1 / 20]) {
      const u = { ...enemy, kind, path: [], x: start.x, z: start.z };
      const pose = { x: u.x, z: u.z, yaw: Math.PI / 2 };
      const motion = sailing(),
        speed = stats[kind].speed;
      let slowest = Infinity,
        fastest = 0,
        slip = 0,
        lag = 0;
      for (let frame = 0; frame * dt < 4; frame++) {
        const time = frame * dt,
          d = Math.min(2, (time * speed) / Math.sqrt(3));
        const [a, b, f] = d < 1 ? [start, corner, d] : [corner, end, d - 1];
        u.x = a.x + (b.x - a.x) * f;
        u.z = a.z + (b.z - a.z) * f;
        const { x, z } = pose;
        motion.move(u, pose, { x: u.x, z: u.z }, dt, time);
        const velocity = Math.hypot(pose.x - x, pose.z - z) / dt;
        if (d >= 1 && d < 1.9) slowest = Math.min(slowest, velocity);
        fastest = Math.max(fastest, velocity);
        lag = Math.max(lag, Math.hypot(u.x - pose.x, u.z - pose.z));
        if (velocity > 0.6)
          slip = Math.max(
            slip,
            Math.abs(angleDelta(pose.yaw, Math.atan2(pose.x - x, pose.z - z))),
          );
      }
      expect(slowest).toBeGreaterThan(speed * 0.78);
      expect(fastest).toBeLessThan(speed * 1.1);
      expect(slip).toBeLessThan(Math.PI / 7);
      expect(lag).toBeLessThan(0.5);
      expect(pose.x).toBeCloseTo(end.x, 3);
      expect(pose.z).toBeCloseTo(end.z, 3);
    }
  }
});
