import { applyPlan, join, proof } from "../../src/multiplayer/room-core";
import type { SavedRoom } from "../../src/multiplayer/checkpoint";
import { test, expect } from "bun:test";
import { world, match } from "../../src/multiplayer/duel";
import { roomStore } from "../../src/multiplayer/room-store";

test("restart preserves seat IDs, random rolls and one locked production order across a final-frame effect", () => {
  const db = roomStore(":memory:");
  try {
    const state = world(178, 37);
    const game = match(state, true);
    const a = game.view(0),
      b = game.view(1);
    state.air.roll();
    state.air.saves.push({ target: state.units[0], threat: "missile" });
    const pending = {
      team: 1,
      round: 0,
      orders: [
        {
          kind: "buy",
          id: b.cities.find((c) => c.own && c.capital)!.tile,
          job: "destroyer",
        },
      ],
    } as const;
    expect(game.submitPlan(1, 0, pending.orders)).toEqual({ _tag: "Waiting" });
    db.save({
      game,
      active: 1,
      code: "x",
      names: ["host", "guest"],
      proofs: [],
      failed: [[], []],
      pending,
    });
    const restored = db.load("x")!.game!;
    expect(restored.view(0)).toEqual(a);
    expect(restored.view(1)).toEqual(b);
    expect(restored.submitPlan(1, 0, [])).toEqual({
      _tag: "Rejected",
      message: "Turn unavailable",
    });
    expect(restored.checkpoint().state.air.roll()).toBe(state.air.roll());
    expect(restored.submitPlan(0, 0, [])).toEqual(game.submitPlan(0, 0, []));
    for (const team of [0, 1] as const)
      expect(restored.view(team)).toEqual(game.view(team));
    db.expire(1);
    expect(db.load("x")).toBeUndefined();
  } finally {
    db.close();
  }
});

test("a failed map build leaves the invitation available to a different guest", () => {
  const room: SavedRoom = {
    code: "test",
    active: 0,
    names: ["Host", "East"],
    proofs: [proof("host")],
    failed: [[], []],
  };
  expect(() =>
    join(
      room,
      () => {
        throw Error("generation failed");
      },
      "first",
      "First",
    ),
  ).toThrow();
  expect(room.names).toEqual(["Host", "East"]);
  expect(room.proofs).toEqual([proof("host")]);
  expect(room.game).toBeUndefined();
  join(room, () => world(178, 37), "second", "Second");
  expect(room.proofs).toEqual([proof("host"), proof("second")]);
  expect(room.names[1]).toBe("Second");
  expect(room.game).toBeDefined();
});

test("submitPlan and applyPlan return typed PlanResult outcomes", () => {
  const room: SavedRoom = {
    code: "typed",
    active: 0,
    names: ["Host", "East"],
    proofs: [proof("host")],
    failed: [[], []],
  };
  join(room, () => world(178, 37), "guest", "Guest");
  expect(applyPlan(room, 0, 99, [])).toEqual({
    _tag: "Rejected",
    message: "Turn unavailable",
  });
  expect(applyPlan(room, 0, 0, [{ kind: "move", id: 999, tile: 0 }])).toEqual({
    _tag: "Rejected",
    message: expect.stringContaining("Invalid order 1 (move)"),
  });
  expect(applyPlan(room, 0, 0, [])).toEqual({ _tag: "Waiting" });
  expect(room.pending).toEqual({ team: 0, round: 0, orders: [] });
  expect(applyPlan(room, 1, 0, [])).toEqual({
    _tag: "Resolved",
    failed: [[], []],
  });
  expect(room.pending).toBeUndefined();
});
