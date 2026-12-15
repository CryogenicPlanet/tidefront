import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { WebSocket } from "ws";
import {
  decodeDuel,
  jobs,
  match,
  world,
  type View,
  type Reply,
  type Command,
} from "../../src/multiplayer/duel";
import { brief, rules } from "../../src/multiplayer/agent-brief";
export { brief };
import { Effect } from "effect";

const id = z.number().int().nonnegative();
const order = z.union([
  z.strictObject({ kind: z.literal("link"), id, base: id }),
  z.strictObject({ kind: z.literal("rebase"), id, base: z.number().int() }),
  z.strictObject({
    kind: z.enum(["move", "scout", "patrol"]),
    id,
    tile: z.union([id, z.strictObject({ col: id, row: id })]),
  }),
  z.strictObject({
    kind: z.enum(["attack", "air", "battery"]),
    id,
    target: id,
  }),
  z.strictObject({
    kind: z.enum([
      "guard",
      "dive",
      "hold",
      "sonar",
      "emcon",
      "blockade",
      "area",
    ]),
    id,
    on: z.boolean(),
  }),
  z.strictObject({ kind: z.enum(["boost", "stand", "unlink"]), id }),
  z.strictObject({ kind: z.literal("buy"), id, job: z.enum(jobs) }),
  z.strictObject({ kind: z.literal("cancel"), id, index: id }),
]);
type StateReply = Extract<Reply, { type: "state" }>;
type Solo = ReturnType<typeof match>;
// Only this session owns the seat and its socket. The agent never receives the game world.
export function arenaServer(port = Number(process.env.TIDE_PORT ?? 4185)) {
  const server = new McpServer({ name: "tidefront", version: "1.0.0" });
  let ws: WebSocket | undefined,
    solo: Solo | undefined,
    state: StateReply | undefined,
    previous: View | undefined,
    invite: string | undefined,
    closed: string | undefined,
    error: string | undefined,
    pending = false,
    committed = false;
  const listeners = new Set<() => void>();
  const signal = () => {
    for (const cb of [...listeners]) cb();
  };
  function waitFor(test: () => boolean, ms: number) {
    return new Promise<void>((resolve) => {
      const done = () => {
        listeners.delete(check);
        clearTimeout(timer);
        resolve();
      };
      const check = () => {
        if (test() || error || closed) done();
      };
      const timer = setTimeout(done, ms);
      listeners.add(check);
      check();
    });
  }
  function receive(reply: Reply) {
    switch (reply.type) {
      case "invite":
        invite = reply.code;
        break;
      case "state":
        previous = state?.view;
        state = reply;
        pending = committed = false;
        break;
      case "closed":
        closed = reply.message;
        break;
      case "ready":
        if (reply.team === state?.view.team) {
          pending = false;
          committed = true;
        }
        break;
      case "error":
        error = reply.message;
        pending = false;
        break;
    }
    signal();
  }
  function fresh() {
    if (ws || solo)
      throw Error(
        "Seat already assigned. Start a new MCP session for another game.",
      );
  }
  async function connect(code?: string) {
    fresh();
    const host = "127.0.0.1:" + port;
    const socket = (ws = new WebSocket("ws://" + host + "/domination", {
      origin: "http://" + host,
    }));
    socket.on("open", () =>
      socket.send(
        JSON.stringify(code ? { type: "join", code } : { type: "host" }),
      ),
    );
    socket.on("message", (m) => receive(JSON.parse(m.toString())));
    socket.on("close", () => {
      closed ??= "Room closed";
      signal();
    });
    socket.on("error", () => {
      closed = "Cannot reach local duel server";
      signal();
    });
    await waitFor(() => !!invite || !!state, 5000);
    if (!invite && !state) {
      socket.close();
      throw Error(
        error ?? closed ?? "Connection timed out. Start a new session.",
      );
    }
    return code ? status() : { invite };
  }
  function status(full = false) {
    const phase =
      state?.view.winner != null
        ? "finished"
        : closed
          ? "closed"
          : !state
            ? "lobby"
            : pending
              ? "pending"
              : committed
                ? "waiting"
                : "planning";
    return {
      phase,
      round: state?.view.round,
      failed: state?.failed,
      reason: closed,
      ...(state
        ? full
          ? { view: state.view }
          : { brief: brief(state.view, previous) }
        : {}),
    };
  }
  async function submit(round: number, orders: Command[]) {
    if (
      !state ||
      closed ||
      committed ||
      pending ||
      round !== state.view.round ||
      state.view.winner !== null
    )
      throw Error("Round unavailable. Read turn before submitting again.");
    const raw = JSON.stringify({ type: "submit", round, orders });
    if (!decodeDuel(raw) || Buffer.byteLength(raw) > 8192)
      throw Error("Invalid orders or message over 8 KiB.");
    if (solo) {
      const res = solo.submitPlan(0, round, orders);
      if (res._tag !== "Waiting")
        throw Error(res._tag === "Rejected" ? res.message : res._tag);
      const done = solo.submitPlan(1, round, []);
      if (done._tag !== "Resolved")
        throw Error(done._tag === "Rejected" ? done.message : done._tag);
      receive({
        type: "state",
        names: ["Player", "Computer"],
        view: solo.view(0),
        failed: done.failed[0],
      });
    } else {
      error = undefined;
      pending = true;
      ws!.send(raw);
      await waitFor(() => !pending, 15000);
      if (
        error ||
        (closed && state.view.winner === null && state.view.round === round)
      )
        throw Error(error ?? closed);
    }
    return {
      round,
      receipt: pending ? "pending" : committed ? "locked" : "resolved",
      next: state.view.round,
    };
  }
  const text = (data: unknown) => ({
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
  });
  server.registerTool(
    "rules",
    { description: "Game goals, available actions and ID conventions" },
    () => text(rules + " The local MCP also accepts {col,row} destinations."),
  );
  server.registerTool(
    "host",
    {
      description:
        "Host a local private two-player duel. Share the returned invite only with the other player.",
    },
    async () => text(await connect()),
  );
  server.registerTool(
    "join",
    {
      description: "Take the guest seat in a local duel",
      inputSchema: { invite: z.string().regex(/^[0-9a-f]{32}$/) },
    },
    async (a) => text(await connect(a.invite)),
  );
  server.registerTool(
    "practice",
    {
      description: "Start a solo Domination game against the built-in AI.",
      inputSchema: { seed: id.min(1).max(2147483646).default(178) },
    },
    (a) => {
      fresh();
      const g = world(a.seed, 37, "computer");
      solo = match(g);
      receive({
        type: "state",
        names: ["Player", "Computer"],
        view: solo.view(0),
        failed: [],
      });
      return text(status());
    },
  );
  server.registerTool(
    "turn",
    {
      description:
        "Read private brief, result and failed orders. Optionally wait for planning, or get full structured seat view.",
      inputSchema: {
        full: z.boolean().default(false),
        waitMs: id.max(30000).default(0),
      },
    },
    async (a) => {
      if (a.waitMs && (!state || committed || pending))
        await waitFor(() => !!state && !committed && !pending, a.waitMs);
      return text(status(a.full));
    },
  );
  server.registerTool(
    "map",
    {
      description:
        "Inspect a local patch of your chart. ? unknown, ~ ocean, : littoral, ^ mountain, # land, C city, * star.",
      inputSchema: { tile: id, radius: id.max(16).default(6) },
    },
    ({ tile, radius }) => {
      const v = state?.view;
      if (!v || tile >= v.width * v.height)
        throw Error("Read turn and use an in-bounds tile.");
      const chart = new Set(v.chart),
        land = new Set(v.land),
        mountains = new Set(v.mountains),
        shelf = new Set(v.littoral),
        ports = new Map(v.cities.map((c) => [c.tile, c.star ? "*" : "C"]));
      const row = Math.floor(tile / v.width),
        x = tile % v.width,
        firstCol = Math.max(0, x - radius),
        rows = [];
      for (
        let y = Math.max(0, row - radius);
        y <= Math.min(row + radius, v.height - 1);
        y++
      ) {
        let line = "";
        for (
          let col = firstCol;
          col <= Math.min(x + radius, v.width - 1);
          col++
        ) {
          const t = y * v.width + col;
          line +=
            ports.get(t) ??
            (!chart.has(t)
              ? "?"
              : mountains.has(t)
                ? "^"
                : shelf.has(t)
                  ? ":"
                  : land.has(t)
                    ? "#"
                    : "~");
        }
        rows.push({ y, line });
      }
      return text({ firstCol, rows });
    },
  );
  server.registerTool(
    "submit",
    {
      description:
        "Lock this round's simultaneous plan. [] passes. Check turn for receipt before retrying.",
      inputSchema: { round: id, orders: z.array(order).max(64) },
    },
    async (a) => {
      const v = state?.view;
      if (!v) throw Error("Read turn first.");
      const commands = a.orders.map((o): Command => {
        if (!("tile" in o)) return o;
        const pos = o.tile;
        if (typeof pos === "number") return { ...o, tile: pos };
        if (pos.col >= v.width || pos.row >= v.height)
          throw Error("Coordinates outside the chart.");
        return { ...o, tile: pos.row * v.width + pos.col };
      });
      return text(await submit(a.round, commands));
    },
  );
  const close = () => ws?.close();
  server.server.onclose = close;
  return { server, close };
}
if (import.meta.main) {
  const { server, close } = arenaServer();
  process.stdin.once("end", close);
  await Effect.runPromise(
    Effect.tryPromise(() => server.connect(new StdioServerTransport())),
  );
}
