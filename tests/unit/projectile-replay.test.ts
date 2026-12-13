import { playbackFrame } from "../../src/multiplayer/playback";
import { expect, test } from "bun:test";
import { world } from "../../src/multiplayer/duel";
import {
  sampleProjectiles,
  projectileOverlay,
  type ProjectileSample,
} from "../../src/multiplayer/projectile-replay";
import { cityBase, coastalGuns, missileTime } from "../../src/game/air";
const project = (x: number, z: number, y = 0) => ({ x, y: z - y });
const overlay = (samples: ProjectileSample[]) =>
  projectileOverlay(samples, project, 20);
for (const team of [0, 1] as const) {
  test(
    "hidden launches only animate after entering view on seat " + team,
    () => {
      const g = world(178, 19);
      const player = g.units.find(
        (u) => u.team === team && u.kind === "carrier",
      )!;
      const enemy = g.units.find(
        (u) => u.team !== team && u.kind === "submarine",
      )!;
      const start = { x: enemy.x, z: enemy.z },
        end = { x: player.x, z: player.z };
      const base = {
        from: enemy.id,
        to: player.id,
        team: enemy.team,
        close: false,
        arrival: missileTime,
      };
      g.air.rounds.push(
        {
          ...base,
          source: "submarine",
          missile: null,
          torpedo: { from: start, end, duration: missileTime },
        },
        { ...base, source: "cruiser", missile: start, torpedo: null },
      );
      const sample = (time: number) =>
        sampleProjectiles(
          g,
          team,
          time,
          (o) => g.air.rounds.indexOf(o as (typeof g.air.rounds)[number]) + 100,
        );
      const before = sample(0);
      expect(before).toEqual(
        (["torpedo", "missile"] as const).map((kind, i) => ({
          kind,
          id: i + 100,
          ...end,
          y: 0,
          warningOnly: true,
          warning: [end.x, end.z],
        })),
      );
      expect(overlay(before)).toContain("data-warning");
      expect(overlay(before)).not.toContain("data-missile");
      expect(overlay(before)).not.toContain("data-torpedo");
      const after = sample(missileTime - 0.005);
      expect(overlay(after)).toContain("data-torpedo");
      expect(overlay([after[0]])).not.toContain("<rect");
      expect(overlay(after)).toContain("data-missile");
      expect(overlay(after)).not.toContain("NaN");
      expect(sampleProjectiles(g, enemy.team, 0, () => 0)).toEqual([]);
      player.x += 5;
      expect(after[0].warning).toEqual([end.x, end.z]);
      expect(before[0].x).toBe(end.x);
    },
  );
  test(
    "a visible port and ship draw coastal and surface fire for seat " + team,
    () => {
      const g = world(178, 19);
      const target = g.units.find(
        (u) => u.team === team && u.kind === "carrier",
      )!;
      const enemy = g.units.find(
        (u) => u.team !== team && u.kind === "destroyer",
      )!;
      enemy.x = target.x + 0.25;
      enemy.z = target.z;
      const tile = g.grid.nearest(enemy.x, enemy.z);
      const base = {
        team: enemy.team,
        missile: null,
        torpedo: null,
        to: target.id,
        close: false,
      };
      g.air.rounds.push(
        {
          ...base,
          from: cityBase(tile.id),
          source: "walls",
          arrival: coastalGuns.duration,
        },
        { ...base, from: enemy.id, source: "destroyer", arrival: 0.35 },
      );
      const samples = sampleProjectiles(g, team, 0.25, () => 101);
      expect(overlay(samples)).toContain("data-coastal-shot");
      expect(overlay(samples)).toContain("data-shell-shot");
      expect(overlay(samples)).not.toContain("data-warning");
    },
  );
}
test("the renderer never connects a trail across a fog gap or warning", () => {
  const frame = (tick: number) =>
    playbackFrame(
      {
        ticks: 8,
        flights: [],
        effects: [],
        losses: [],
        shots: [
          {
            kind: "missile",
            at: 0,
            path: [
              [1, 2, 1],
              [2, 2, 1],
            ],
          },
          { kind: "missile", at: 3, path: [[4, 2, 1]] },
          { kind: "missile", at: 4, path: [[5, 2, 1]], warningOnly: true },
          { kind: "missile", at: 5, path: [[6, 2, 1]] },
        ],
      },
      tick - 1,
      tick,
      () => {},
    ).projectiles;
  expect(frame(1)[0].trail).toEqual([[1, 2, 1]]);
  expect(frame(2)).toEqual([]);
  expect(frame(3)[0].trail).toEqual([]);
  expect(frame(5)[0].trail).toEqual([]);
});
