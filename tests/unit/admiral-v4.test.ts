import { expect, test } from "bun:test";
import { world, match } from "../../src/multiplayer/duel";
import {
  diceForSeed,
  mapOptionsForPreset,
} from "../../tools/analysis/admiral/env";
import { play } from "../../tools/analysis/admiral/v3/league";
import {
  createAdmiral,
  coastal,
  expansion,
} from "../../tools/analysis/admiral/v4/player";
import prior from "../../tools/analysis/admiral/v4/prior.json";

test("hidden opponents cannot alter either player's opening orders", () => {
  for (const team of [0, 1] as const) {
    const g = world(4343, 5821, "human", mapOptionsForPreset("compact", 4343));
    const room = match(g, false);
    const before = room.view(team);
    const orders = createAdmiral().plan(before);
    g.cash[1 - team] += 400;
    for (const u of g.units) if (u.team !== team) u.hp = 1;
    const after = room.view(team);
    expect(after).toEqual(before);
    expect(createAdmiral().plan(after)).toEqual(orders);
    expect(orders.length).toBeGreaterThan(0);
  }
});

test("the scouting setting changes real orders and each seat has independent memory", () => {
  const seed = 71000011;
  const g = world(seed, diceForSeed(seed), "human", {
    ...mapOptionsForPreset("compact", seed),
    variedStarts: true,
  });
  const room = match(g, false);
  const a = createAdmiral(),
    b = createAdmiral(coastal),
    c = createAdmiral({ ...coastal, centerWeight: 0 });
  let changed = false;
  for (let i = 0; i < 8; i++) {
    const v = room.view(0);
    const orders = a.plan(v);
    const alternative = c.plan(v);
    expect(orders).toEqual(b.plan(v));
    if (JSON.stringify(orders) !== JSON.stringify(alternative)) changed = true;
    expect(room.submitPlan(0, v.round, orders)._tag).toBe("Waiting");
    expect(room.submitPlan(1, v.round, [])._tag).toBe("Resolved");
  }
  expect(changed).toBe(true);
});

test("V4 completes repeated native and seat-swapped games with legal plans", () => {
  for (const seat of [0, 1] as const) {
    const r = play(["v4", "v4", 71000011, "canal", prior, seat, 125]);
    expect(r.native).toBe(false);
    expect(r.orders).toBeGreaterThan(0);
  }
  const run = () => ({
    ...play(["v4", "v4", 71200013, "fjords", "vet", 0, 617, "large", false]),
    time: 0,
  });
  const result = run();
  expect(result).toEqual(run());
  expect(result).toEqual({
    ...play([
      "v4",
      { v4: expansion },
      71200013,
      "fjords",
      "vet",
      0,
      617,
      "large",
      false,
    ]),
    time: 0,
  });
}, 20000);

test("the lobby comparison uses default dice with Fleet trials on", () => {
  const game = play([
    "lobby",
    "v4",
    71200031,
    "classic",
    "vet",
    0,
    0,
    "compact",
    true,
    true,
  ]);
  expect(game.lobby).toBe(true);
  expect(game.orders).toBeGreaterThan(0);
  expect(() =>
    play([
      "lobby",
      "v4",
      71200031,
      "classic",
      "vet",
      0,
      42,
      "compact",
      true,
      true,
    ]),
  ).toThrow("default dice");
});

test("the new center opening changes Vast orders only", () => {
  for (const preset of ["compact", "large", "vast"] as const) {
    const seed = 71000011;
    const g = world(
      seed,
      diceForSeed(seed),
      "human",
      mapOptionsForPreset(preset, seed),
    );
    const room = match(g, false);
    const player = createAdmiral();
    const old = createAdmiral(undefined, false, false);
    let differs = false;
    for (let t = 0; t < 6; t++) {
      const view = room.view(0);
      const orders = player.plan(view);
      if (JSON.stringify(orders) !== JSON.stringify(old.plan(view)))
        differs = true;
      expect(room.submitPlan(0, view.round, orders)._tag).toBe("Waiting");
      expect(room.submitPlan(1, view.round, [])._tag).toBe("Resolved");
    }
    expect(differs).toBe(preset === "vast");
  }
}, 15000);
