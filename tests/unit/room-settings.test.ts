import { expect, test } from "bun:test";
import { canBuy } from "../../src/game/isles";
import { checkpoint, restore } from "../../src/multiplayer/checkpoint";
import { readReply } from "../../src/multiplayer/connection";
import {
  applyPlan,
  createHostedRoom,
  generate,
  join,
  snapshot,
} from "../../src/multiplayer/room-core";
import { seatState, syncSeat } from "../../src/multiplayer/seat-state";

for (const [format, layout] of [
  ["domination", "classic"],
  ["trade", "fjords"],
  ["crown", "canal"],
  ["annihilation", "atolls"],
  ["expedition", "classic"],
] as const) {
  test(`both seats keep ${format} rules, terrain and fleet settings across a room restart`, () => {
    const map = `size=compact&format=${format}&layout=${layout}&trials=1&rail=friendly`;
    const room = restore(
      structuredClone(
        checkpoint(createHostedRoom("room", "host", 0, "Player", map)),
      ),
    );
    join(room, generate, "guest");
    const world = room.game!.checkpoint().state;
    const boards = ([0, 1] as const).map((team) => {
      const reply = readReply(JSON.stringify(snapshot(room, team)));
      if (reply?.type !== "state") throw new Error("Unusable state message");
      const v = reply.view,
        board = seatState(v),
        contest = board.op!.contest!;
      expect(contest.options.format).toBe(format);
      expect(contest.options.layout).toBe(
        format === "expedition"
          ? "atolls"
          : layout === "classic"
            ? undefined
            : layout,
      );
      expect(contest.options.trials).toBeTrue();
      expect(contest.options.rail).toBe("friendly");
      expect(board.grid.width).toBe(format === "expedition" ? 145 : 73);
      expect(board.rules.trials).toBeTrue();
      expect(
        board.units.some((u) => u.kind === "frigate" && u.team === 0),
      ).toBeTrue();
      const home = contest.capitals[0];
      expect(home.tile).toBe(world.op!.contest!.capitals[team].tile);
      expect(canBuy(board, 0, home, "frigate")).toBeTrue();
      expect(
        v.cities
          .find((c) => c.tile === home.tile)
          ?.own?.offers.some((o) => o.job === "frigate"),
      ).toBeTrue();
      expect(v).not.toHaveProperty("seed");
      if (format === "trade") {
        expect(v.shippingLanes).toHaveLength(world.cities.length - 1);
        for (const [port, path] of v.shippingLanes!) {
          expect(port).not.toBe(home.tile);
          expect(path.every((id) => !world.grid.tiles[id].land)).toBeTrue();
        }
      } else expect(v.shippingLanes).toBeUndefined();
      if (format === "annihilation" || format === "trade") {
        expect(v.markers.length).toBe(world.cities.length);
        const away = contest.capitals[1];
        expect(away.tile).toBe(world.op!.contest!.capitals[1 - team].tile);
        expect(away.team).toBe(-1);
        expect(away.level).toBe(0);
        expect(board.op.seats[0].intel.ports.has(away.tile)).toBeFalse();
        expect(board.op.seats[0].intel.chart.has(away.tile)).toBeFalse();
        expect(board.grid.tiles[away.tile].land).toBeFalse();
      }
      if (format === "crown" || format === "expedition")
        expect(contest.objectives[0].tile).toBe(
          world.op!.contest!.objectives[0].tile,
        );
      if (layout === "canal") {
        expect(v.locks.length).toBeGreaterThan(0);
        for (const id of v.locks)
          expect(board.grid.tiles[id].lock).toBe(
            board.cities.find((c) => c.canal)!,
          );
      }
      return board;
    });
    expect(applyPlan(room, 0, 0, [])._tag).toBe("Waiting");
    const resumed = restore(structuredClone(checkpoint(room)));
    expect(applyPlan(resumed, 1, 0, [])._tag).toBe("Resolved");
    for (const team of [0, 1] as const) {
      const v = snapshot(resumed, team).view;
      const board = boards[team],
        before = board.op!.contest!.objectives[0];
      syncSeat(board, v);
      expect(v.round).toBe(1);
      expect(v.format).toBe(format);
      expect(v.rail).toBe("friendly");
      if (before)
        expect(board.cities.find((c) => c.tile === before.tile)).toBe(before);
    }
  });
}
test("private matches default to Fleet trials with friendly fire off", () => {
  for (const map of [
    undefined,
    "size=compact&format=survival&trials=1",
    "size=compact&format=unknown&layout=unknown&rail=unknown",
  ]) {
    const state = generate(map),
      options = state.op!.contest!.options;
    expect(options.format).toBe("domination");
    expect(options.trials).toBeTrue();
    expect(options.rail).toBe("standard");
    expect(state.units.some((u) => u.kind === "frigate")).toBeTrue();
  }
});
test("an explicit classic fleet disables trial ships and purchases", () => {
  const state = generate("size=compact&trials=0");
  expect(state.op!.contest!.options.trials).toBeFalse();
  expect(state.units.some((u) => u.kind === "frigate")).toBeFalse();
  expect(canBuy(state, 0, state.cities[0], "frigate")).toBeFalse();
});
