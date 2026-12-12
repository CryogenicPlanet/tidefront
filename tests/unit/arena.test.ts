import { test, expect } from "bun:test";
import { game, call, matchesFrame } from "../../tools/arena/arena-client";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
test("MCP SDK stdio discovery, practice, turn and stale submission", async () => {
  const c = new Client({ name: "test", version: "1" });
  try {
    await c.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [import.meta.dir + "/../../tools/arena/arena-mcp.ts"],
      }),
    );
    expect((await c.listTools()).tools.map((t) => t.name)).toContain("submit");
    await call(c, "practice", { seed: 178 });
    await call(c, "submit", { round: 0, orders: [] });
    expect((await call<{ round: number }>(c, "turn")).round).toBe(1);
    await expect(call(c, "submit", { round: 0, orders: [] })).rejects.toThrow();
  } finally {
    await c.close();
  }
});
test("two isolated MCP seats use live duel sockets with private turns and atomic rejection", async () => {
  const m = await game(178, ["A", "B"]);
  try {
    const [a, b] = m.seats;
    const [v, w] = m.replay.frames[0];
    const opening = m.replay.frames[0];
    expect(
      matchesFrame(opening, [{ ...v, income: v.income + 1 }, w]),
    ).toBeFalse();
    expect(matchesFrame(opening, opening)).toBeTrue();
    expect(v.units.every((u) => u.team === 0)).toBeTrue();
    expect(w.units.every((u) => u.team === 1)).toBeTrue();
    expect(v.chart).not.toContain(w.cities.find((c) => c.own)!.tile);
    expect(
      await call(a.client, "map", {
        tile: w.cities.find((c) => c.own)!.tile,
        radius: 0,
      }),
    ).toMatchObject({ rows: [{ line: "?" }] });
    await expect(
      a.submit(0, [{ kind: "move", id: 999, tile: 3 }]),
    ).rejects.toThrow();
    await a.submit(0, [
      { kind: "buy", id: v.cities.find((c) => c.own)!.tile, job: "destroyer" },
    ]);
    await expect(a.submit(0, [])).rejects.toThrow();
    expect((await b.turn()).view).toEqual(w);
    await b.submit(0, []);
    const [next, east] = await m.frame();
    expect(next.round).toBe(1);
    expect(next.cash).toBeLessThan(east.cash);
  } finally {
    await m.close();
  }
});

test("coordinate orders, affordable options and failed plan receipts stay on the same round", async () => {
  const m = await game(178, ["A", "B"]);
  try {
    const [a, b] = m.seats;
    const v = m.replay.frames[0][0];
    const plane = v.planes.find((p) => p.model === "awacs")!;
    const valid = { kind: "patrol", id: plane.id, tile: { col: 26, row: 36 } };
    expect(v.income).toBe(4);
    await expect(
      call(a.client, "submit", {
        round: 0,
        orders: [{ ...valid, tile: { col: v.width, row: 0 } }],
      }),
    ).rejects.toThrow("outside");
    await expect(
      call(a.client, "submit", {
        round: 0,
        orders: [valid, { kind: "buy", id: 999, job: "armor" }],
      }),
    ).rejects.toThrow("Invalid order 2");
    expect((await a.turn()).view).toEqual(v);
    await Promise.all([
      call(a.client, "submit", { round: 0, orders: [valid] }),
      b.submit(0, []),
    ]);
    const [next] = await m.frame();
    expect(next.planes.find((p) => p.id === plane.id)?.position).not.toBeNull();
    expect(next.cities.some((c) => c.star)).toBeTrue();
  } finally {
    await m.close();
  }
});

import { brief } from "../../tools/arena/arena-mcp";
import { match, world } from "../../src/multiplayer/duel";

test("brief shows visible capture side and own losses without attributing a hidden cause", () => {
  const g = world(178, 37);
  const m = match(g);
  const before = m.view(0);
  const city = before.cities.find((c) => c.live && !c.own)!;
  const i = g.cities.findIndex((c) => c.tile === city.tile);
  g.cities[i].progress = 0.4;
  g.claimants[i] = 1;
  const after = m.view(0);
  after.units = after.units.filter((u) => u.id !== before.units[0].id);
  const msg = brief(after, before);
  expect(msg).toContain("capture enemy 40%");
  expect(msg).toContain("Lost last turn: u" + before.units[0].id);
  expect(
    m.view(1).cities.find((c) => c.tile === city.tile)?.claimant,
  ).toBeUndefined();
});
