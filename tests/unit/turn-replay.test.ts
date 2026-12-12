import { test, expect } from "bun:test";
import { match, world } from "../../src/multiplayer/duel";
import { launch } from "../../src/game/air";
import { playbackFrame } from "../../src/multiplayer/playback";

function play(kind: "cruiser" | "carrier", roll: number) {
  const g = world(178, 37);
  const ship = g.units.find((u) => !u.team && u.kind === kind)!;
  const target = g.units.find((u) => u.team && u.kind === "destroyer")!;
  if (kind === "cruiser") target.hp = 1;
  g.units = [ship, target];
  target.x = ship.x + 5;
  target.z = ship.z;
  target.stance = "hold";
  g.air.roll = () => roll;
  g.time = 9.95;
  if (kind === "carrier") launch(g, ship, target);
  const game = match(g, true);
  game.view(0);
  game.view(1);
  expect(game.submit(0, 0, [])).toBe("waiting");
  expect(game.submit(1, 0, [])).toEqual([[], []]);
  return game.replays;
}
test("both seats animate a late missile and receive the server outcome", () => {
  for (const replay of play("cruiser", 0.99)) {
    const shot = replay.shots.find((s) => s.kind === "missile")!;
    expect(shot.outcome).toBe("hit");
    const t = shot.at + shot.path.length / 2;
    const { projectiles } = playbackFrame(replay, -1, t, () => {});
    expect(projectiles[0].trail?.length).toBeGreaterThan(0);
    const events: string[] = [];
    playbackFrame(replay, t, replay.ticks, (_x, _z, kind) => events.push(kind));
    expect(events).toContain("hit");
  }
});
test("blocked shots play exactly once across skipped frames", () => {
  for (const replay of play("cruiser", 0)) {
    const events: string[] = [];
    const show = (_x: number, _z: number, kind: string) => events.push(kind);
    playbackFrame(replay, -1, replay.ticks, show);
    playbackFrame(replay, replay.ticks, replay.ticks + 1, show);
    expect(events).toEqual(["blocked"]);
  }
});
test("a late wing has a return leg after the impact, with seat-relative colors", () => {
  for (const [team, r] of play("carrier", 0.99).entries()) {
    const hit = r.effects.find((e) => e.kind === "hit")!;
    const jets = playbackFrame(r, hit.at, hit.at + 2, () => {}).planes;
    expect(jets.some((j) => j.team === team)).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(
      /"home"|"target"|"attacker"|"defender"/,
    );
  }
});
