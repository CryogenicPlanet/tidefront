import { recordTurn } from "../../src/multiplayer/turn-replay";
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
  expect(game.submitPlan(0, 0, [])).toEqual({ _tag: "Waiting" });
  expect(game.submitPlan(1, 0, [])).toEqual({
    _tag: "Resolved",
    failed: [[], []],
  });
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
test("cruiser launches rise before curving away in the recorded turn", () => {
  const flight = play("cruiser", 0.99)[0].shots.find(
    (s) => s.kind === "missile",
  )!;
  const start = flight.path[0];
  const lift = flight.path.find((p) => p[2] > 0.21)!;
  expect(lift[2]).toBeGreaterThan(start[2]);
  expect(Math.hypot(lift[0] - start[0], lift[1] - start[1])).toBeLessThan(0.05);
  const end = flight.path.at(-1)!;
  expect(Math.hypot(end[0] - start[0], end[1] - start[1])).toBeGreaterThan(3);
  expect(Math.max(...flight.path.map((p) => p[2]))).toBeGreaterThan(end[2]);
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

test("visible releases follow the authorized path for both seats and stop at impact", () => {
  for (const replay of play("carrier", 0.99)) {
    const hit = replay.effects.find((e) => e.kind === "hit")!;
    const at = (t: number) =>
      playbackFrame(replay, -1, t, () => {}).planes.filter((p) => p.release);
    expect(at(hit.at - 12)).not.toHaveLength(0);
    expect(at(hit.at - 11)[0].release!.left).toBeCloseTo(0.55);
    expect(at(hit.at)).toHaveLength(0);
  }
});

test("bomber release is never sampled into fog or restarted after a visibility gap", () => {
  const g = world(178, 37);
  const ship = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const target = g.units.find((u) => u.team && u.kind === "destroyer")!;
  const jet = g.air.fighters.find(
    (f) => f.home === ship.id && f.model === "multirole",
  )!;
  jet.model = "bomber";
  g.units = [ship, target];
  const hidden = { x: target.x, z: target.z };
  target.x = ship.x + 3;
  target.z = ship.z;
  const aim = { x: target.x, z: target.z };
  g.air.flights.set(ship.id, {
    ids: [jet.id],
    start: 0,
    leg: 5.2,
    target: target.id,
    role: "strike",
    aim,
  });
  g.strikes.push({ from: ship.id, to: target.id, arrival: 5.2 });
  const { sample, replay } = recordTurn(g, 0, (id) => id);
  function pose(tick: number) {
    g.time = 4 + tick / 20;
    sample(tick);
    return playbackFrame(replay, -1, tick, () => {}).planes.find(
      (p) => p.id === jet.id,
    )!;
  }
  Object.assign(aim, hidden);
  expect(pose(0).release).toBeUndefined();
  aim.x = target.x;
  aim.z = target.z;
  expect(pose(2).release!.x).toBeCloseTo(target.x);
  target.x += 0.2;
  aim.x = target.x;
  expect(pose(4).release!.x).toBeCloseTo(target.x);
  expect(
    playbackFrame(replay, 2, 3, () => {}).planes[0].release!.x,
  ).toBeCloseTo(target.x - 0.1);
  Object.assign(target, hidden);
  expect(pose(6).release).toBeUndefined();
  Object.assign(target, aim);
  expect(pose(8).release).toBeUndefined();
});
