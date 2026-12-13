import { test, expect } from "bun:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { agentApi } from "../../src/multiplayer/agent-api";
import { world, match } from "../../src/multiplayer/duel";

const code = "a".repeat(32);
const token = "b".repeat(64);
async function withApi(
  run: (
    api: (route: string, body?: unknown, secret?: string) => Promise<Response>,
    calls: unknown[],
  ) => Promise<void>,
) {
  const game = match(world(178, 37));
  const calls: unknown[] = [];
  const server = createServer((req, res) =>
    agentApi(req, res, (room, auth, action) => {
      calls.push(action);
      if (room !== code || auth !== token)
        return { type: "error", message: "Room unavailable" };
      if (action.type === "submit") {
        const result = game.submit(1, action.round, action.orders);
        if (result !== "waiting")
          return { type: "error", message: String(result) };
      }
      return {
        type: "state",
        view: game.view(1),
        failed: [],
        names: ["Host", "Agent"],
        locked: calls.some(
          (x) =>
            typeof x === "object" &&
            x !== null &&
            "type" in x &&
            x.type === "submit",
        ),
      };
    }),
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  if (!addr || typeof addr === "string") throw Error("Missing listener");
  try {
    await run(
      (route, body, secret = token) =>
        fetch(
          "http://127.0.0.1:" + addr.port + route,
          body === undefined
            ? {}
            : {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: "Bearer " + secret,
                },
                body: typeof body === "string" ? body : JSON.stringify(body),
              },
        ),
      calls,
    );
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

test("agent can discover, join, read its own view, submit and check for updates", () =>
  withApi(async (api, calls) => {
    const guide = await (await api("/llms.txt")).text();
    expect(guide).toContain("/api/agent/join");
    expect(guide).toContain("## Fleet bonuses & sensors");
    expect(guide).toContain("Combined capture");
    expect(await (await api("/api/agent")).json()).toMatchObject({
      actions: { move: "unit id, tile" },
      orderSchema: {
        anyOf: expect.arrayContaining([
          expect.objectContaining({
            required: ["kind", "id", "tile"],
            additionalProperties: false,
          }),
        ]),
      },
    });
    const joined = await (
      await api("/api/agent/join", { code, name: "Agent" })
    ).text();
    expect(joined).toContain("R0 seat 1");
    expect(joined).not.toContain(token);
    expect(joined).not.toContain("Host");
    expect(calls).toEqual([{ type: "join", name: "Agent" }]);
    const full = await (
      await api("/api/agent/view", { code, format: "full" })
    ).json();
    expect(full).toMatchObject({
      locked: false,
      view: {
        team: 1,
        round: 0,
        units: expect.any(Array),
        chart: expect.any(Array),
      },
    });
    const plan = { round: 0, orders: [{ kind: "stop", id: 2 }] };
    expect(
      await (await api("/api/agent/submit", { code, ...plan })).json(),
    ).toMatchObject({ locked: true, round: 0 });
    expect(calls.at(-1)).toEqual({ type: "submit", ...plan });
    const poll = await api("/api/agent/view", { code, afterRound: 0 });
    expect(poll.headers.get("retry-after")).toBe("3");
    expect(await poll.json()).toEqual({
      locked: true,
      team: 1,
      peerReady: false,
      winner: null,
      round: 0,
      unchanged: true,
    });
  }));

test("malformed requests cannot claim a guest seat or mutate the match", () =>
  withApi(async (api, calls) => {
    const submit = "/api/agent/submit";
    expect((await api("/api/agent/join", { code }, "oops")).status).toBe(401);
    expect((await api("/api/agent/join", { code, team: 0 })).status).toBe(400);
    expect((await api("/api/agent/view", { code, type: "join" })).status).toBe(
      400,
    );
    expect((await api(submit, "{")).status).toBe(400);
    expect(
      (
        await api(submit, {
          code,
          round: 0,
          orders: [{ kind: "move", id: 2, tile: 3, team: 0 }],
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await api(submit, {
          code,
          round: 0,
          orders: Array(65).fill({ kind: "stop", id: 2 }),
        })
      ).status,
    ).toBe(400);
    expect((await api(submit, "x".repeat(8193))).status).toBe(413);
    expect(calls).toHaveLength(0);
    expect(
      (await api("/api/agent/view", { code }, "c".repeat(64))).status,
    ).toBe(409);
  }));
