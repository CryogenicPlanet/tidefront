import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { arenaServer } from "./arena-mcp";
import { openDuel } from "../../src/multiplayer/duel-server";
import { world, type Command, type View } from "../../src/multiplayer/duel";
import type { Replay } from "../replays/replay-view";
import { once } from "node:events";

export async function call<T>(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const res = await client.callTool({ name, arguments: args });
  const first = (res.content as { text: string }[])[0];
  if (res.isError) throw Error(first.text);
  return JSON.parse(first.text);
}
export async function seat(port: number) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const m = arenaServer(port),
    client = new Client({ name: "arena", version: "1" });
  await m.server.connect(b);
  await client.connect(a);
  return {
    client,
    close: async () => {
      m.close();
      await client.close();
    },
    turn: () =>
      call<{ view: View; failed: number[]; phase: string }>(client, "turn", {
        full: true,
        waitMs: 10000,
      }),
    submit: (round: number, orders: Command[]) =>
      call(client, "submit", { round, orders }),
  };
}
// Project only fields missing from older versions out of the comparison.
export function matchesFrame(expected: [View, View], actual: [View, View]) {
  return expected.every((v, i) => {
    const now = actual[i];
    return (
      JSON.stringify(v) ===
      JSON.stringify({
        ...now,
        planes: now.planes.map((p, j) =>
          v.planes[j]?.bases === undefined ? { ...p, bases: undefined } : p,
        ),
        income: v.income === undefined ? undefined : now.income,
        cities: now.cities.map((c, j) =>
          v.cities[j]?.claimant === undefined
            ? { ...c, claimant: undefined }
            : c,
        ),
      })
    );
  });
}
export async function game(seed: number, names: [string, string]) {
  const app = openDuel({
    create: () => world(seed, 1 + ((seed * 1777) % 2147483646)),
  });
  app.http.listen(0, "127.0.0.1");
  await once(app.http, "listening");
  const addr = app.http.address();
  if (!addr || typeof addr === "string") throw Error("Missing local port");
  const seats = await Promise.all([seat(addr.port), seat(addr.port)] as const);
  const close = async () => {
    app.close();
    await Promise.all(seats.map((s) => s.close()));
  };
  const replay: Replay = { names, seed, frames: [], orders: [], failed: [] };
  async function frame() {
    const [a, b] = await Promise.all(seats.map((s) => s.turn()));
    if (
      a.phase === "closed" ||
      b.phase === "closed" ||
      (a.view.round !== replay.frames.length &&
        !(
          a.view.winner !== null && a.view.round === replay.frames.length - 1
        )) ||
      a.view.round !== b.view.round ||
      a.view.winner !== b.view.winner ||
      String(a.view.points) !== String(b.view.points)
    )
      throw Error(
        JSON.stringify([
          replay.frames.length,
          a.phase,
          b.phase,
          a.view.round,
          b.view.round,
          a.view.winner,
          b.view.winner,
        ]),
      );
    replay.frames.push([a.view, b.view]);
    if (replay.frames.length > 1) replay.failed.push([a.failed, b.failed]);
    return [a.view, b.view] as [View, View];
  }
  try {
    const { invite } = await call<{ invite: string }>(seats[0].client, "host");
    await call(seats[1].client, "join", { invite });
    await frame();
    return { close, replay, seats, frame };
  } catch (e) {
    await close();
    throw e;
  }
}
