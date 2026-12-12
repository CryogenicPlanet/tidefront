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
    expect(game.submit(1, 0, pending.orders)).toBe("waiting");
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
    expect(restored.submit(1, 0, [])).toBe("Turn unavailable");
    expect(restored.checkpoint().state.air.roll()).toBe(state.air.roll());
    expect(restored.submit(0, 0, [])).toEqual(game.submit(0, 0, []));
    for (const team of [0, 1] as const)
      expect(restored.view(team)).toEqual(game.view(team));
    db.expire(1);
    expect(db.load("x")).toBeUndefined();
  } finally {
    db.close();
  }
});
