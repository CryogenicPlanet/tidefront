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
import { buildQuote } from "../../src/game/isles";
import { grid } from "../../src/game/grid";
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
const rules = `Simultaneous Domination. Own 2/3/4/5 supplied stars for 2/5/8/11 VP each turn. Win at 100 VP or hold enemy capital 3 turns. Destroyers and tanks capture after 2 turns (3 with walls). Moving to a city tile routes ships to its coast. Routes persist. Littoral subs cannot dive and are surface targets when spotted. Adjacent destroyers can spot deep subs and deal half damage. Ships spend 0.8 moves per ocean hex and 1.5 per littoral hex. blockade covers 1 hex covertly. area broadcasts your sub and closes routes within 3 unless an enemy surface ship contests. Echoes are approximate and cannot be targeted. Destroyers and subs can see a blockading sub within 2 hexes. Ridges block surface sight and cut cruiser and city missile range by 40%. Aircraft see across ridges. Unknown terrain is navigable by destination, units auto-fire. Only visible enemies are addressable.
rebase PLANE BASE uses a signed ID from bases and takes one turn. stand UNIT stops a destroyer or tank in place with auto fire and no pursuit. move UNIT TILE, attack UNIT ENEMY, hold|boost|guard|sonar|emcon|dive|blockade|area UNIT (toggles require on except boost), buy CITY_TILE JOB, cancel CITY_TILE INDEX, air|battery CITY_TILE ENEMY, scout FIGHTER TILE, patrol AWACS TILE (also deploys). Plan at most one move or attack per unit, one purchase per city; use offered jobs and total cash. link UNIT CARRIER assigns an escort, unlink UNIT leaves. An emitting group closes opposing routes within 3 + escort count (within 3 of carrier). Choose one sensor order per ship. emcon UNIT on goes quiet (3 vision, no active sonar or boost), emcon UNIT off restores radar only. sonar UNIT on leaves quiet mode and also enables radar on a destroyer. Newly active sensors lock for a turn. Ship contact radius is 3 plus radar 3, active sonar 4, boost 2. City vision is 3 + level, plus 4 with a tower. Patrol within 14 of current position and 28 of home, scout within 14 of base, AWACS vision 13. Straight-line distance with odd rows offset right by half, rows spaced 0.866. Coordinates are (col,row). Tanks embark automatically on move across water. Capture needs 2 full turns on site, partial arrivals count. Only supplied ★ cities score, connected via open routes to the capital or using reserves. Offers show affordable items only. Prices and turns at first eligible level without buildings: ${jobs
  .filter((k) => k !== "upgrade")
  .map((k) => {
    const q = buildQuote({ level: 2, buildings: [] }, k);
    return k + " " + q.paid + "/" + Math.ceil(q.duration / 10) + "t";
  })
  .join(
    ", ",
  )}. Upgrades cost 12/24/40 for L2/3/4. Each level adds a building slot. For 2 turns after capture, unit orders cost 1 extra turn and carriers are locked. L2 enables submarines, cruisers, an airfield and supply forwarding. L3 unlocks carriers and 5% off units. L3 adds a second production slot, veteran ships at shipyards and 60 HP idle aircraft repair at aviation buildings. L4 gives 10% off units and ships take 1 turn less (minimum 1). L4 shipyards train nearby idle ships to veteran and aviation repairs fully. One new purchase per city per round. Shipyard cuts ship time by 1 turn. Aviation lowers fighter cost from 15 to 10. Scout explores, attack with a carrier or air from a city to strike. boostReady means available. hold, dive and guard mean active. Cities use tile IDs. Unit and plane IDs are separate. Home below 0 means city tile = -1-home. Destinations accept an integer tile or {col,row}. Read turn after submitting. Failed indices are 1-based.`;
let cached: ReturnType<typeof grid> | undefined;
function coordinates(v: View) {
  if (!cached || cached.width !== v.width || cached.height !== v.height)
    cached = grid(v.width, v.height, () => false);
  return cached;
}
export function brief(v: View, previous?: View) {
  const lost = [
    ...(previous?.units ?? [])
      .filter((u) => u.own && !v.units.some((n) => n.own && n.id === u.id))
      .map((u) => "u" + u.id + " " + u.kind),
    ...(previous?.planes ?? [])
      .filter((p) => !v.planes.some((n) => n.id === p.id))
      .map((p) => "p" + p.id + " " + p.model),
  ];
  const stars = v.cities.filter((c) => c.star);

  const g = coordinates(v);
  const loc = (p: { x: number; z: number }) => g.nearest(p.x, p.z).id;
  const xy = (t: number) =>
    t + "(" + (t % v.width) + "," + Math.floor(t / v.width) + ")";
  const enemies = v.units.filter((u) => !u.own);
  const cityTargets = (c: View["cities"][number], range: number) =>
    enemies
      .filter(
        (u) =>
          (u.kind !== "submarine" || u.depth === "shallow") &&
          Math.hypot(u.x - g.tiles[c.tile].x, u.z - g.tiles[c.tile].z) <=
            Math.sqrt(3) * range + 1e-6,
      )
      .map((u) => u.id)
      .join(",");
  return [
    `R${v.round} seat ${v.team} VP ${v.points.join("/")} stars ${v.controlled} cash ${v.cash} (+${v.income}/turn) winner ${v.winner ?? "-"} · tile=row*${v.width}+col (${v.width}×${v.height}, odd rows right)`,
    ...v.echoes.map(
      (e) => e.strength + " noise near " + xy(e.tile) + " ±" + e.radius,
    ),
    ...v.blockades.map((r) => "Blocked route " + r.source + " ↔ " + r.port),
    "★ " +
      stars
        .map(
          (c) =>
            c.name +
            " " +
            (c.own
              ? c.own.supplied
                ? "ours"
                : "cut"
              : c.team < 0
                ? "neutral"
                : "enemy") +
            (c.live ? "" : " (last seen)"),
        )
        .concat(Array(Math.max(0, 5 - stars.length)).fill("?"))
        .join(" · "),
    ...(lost.length ? ["Lost last turn: " + lost.join(", ")] : []),
    ...v.cities.map(
      (c) =>
        `${c.star ? "★" : c.capital ? "♛" : ""}${c.name} ${xy(c.tile)} L${c.level} ${c.own ? (c.own.supplied ? "own" : "cut") + " vision " + c.own.vision + (c.own.recovery ? " recovering " + c.own.recovery + "t" : "") + " " + c.own.buildings.join(",") + " " + c.own.jobs.map((j) => j.kind + "~" + Math.ceil(j.remaining / 10)).join(",") + " buy " + c.own.offers.map((o) => o.job + o.paid + "~" + o.duration / 10 + "t").join(",") + (c.own.air ? " air:" + cityTargets(c, 13) : "") + (c.own.battery ? " battery:" + c.own.batteryTargets.join(",") : "") : (c.team < 0 ? "neutral" : "enemy") + (c.live ? "" : " last seen")}${c.progress ? " capture " + (c.claimant === v.team ? "ours " : c.claimant == null ? "" : "enemy ") + Math.round(c.progress * 100) + "%" : ""}`,
    ),
    ...v.units.map(
      (u) =>
        `${u.own ? "u" : "enemy"}${u.id} ${u.kind}${u.depth ? " " + u.depth : ""} ${xy(loc(u))} hp${Math.ceil(u.hp)}${u.area ? " PUBLIC BLOCKADE" : ""}${u.own?.signature ? " noise " + u.own.signature.lastNoise + " stealth " + u.own.signature.stealth : ""}${
          u.own
            ? [
                u.own.leader !== null ? "fleet" + u.own.leader : "",
                u.own.carriers.length ? "join:" + u.own.carriers.join(",") : "",
                u.own.signal?.zone ? "blockadeRange" + u.own.signal.zone : "",
                u.own.signal
                  ? `vision${u.own.vision} radar${u.own.signal.radar ? "On" : "Off"}${u.own.signal.locked ? "Locked" : ""} signalRange${u.own.signal.range}`
                  : "",
                u.own.waypoint != null ? "→" + u.own.waypoint : "",
                ...Object.entries(u.own)
                  .filter(
                    ([k, x]) =>
                      x === true &&
                      (k !== "canPing" ||
                        u.kind === "destroyer" ||
                        u.kind === "submarine"),
                  )
                  .map(([k]) => (k === "boost" ? "boostReady" : k)),
              ].join(" ")
            : ""
        }`,
    ),
    ...v.planes.map(
      (f) =>
        `p${f.id} ${f.model} hp${f.hp} ${f.home < 0 ? "city" + (-1 - f.home) : "u" + f.home} ${f.ready ? "ready" : "busy"} ${f.destination != null ? "transferring to " + f.destination : f.position ? xy(loc(f.position)) : "aboard"} bases [${f.bases.join(",")}]`,
    ),
  ].join("\n");
}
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
      const res = solo.submit(0, round, orders);
      if (res !== "waiting") throw Error(String(res));
      const done = solo.submit(1, round, []);
      if (typeof done === "string") throw Error(done);
      receive({
        type: "state",
        names: ["Player", "Computer"],
        view: solo.view(0),
        failed: done[0],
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
    () => text(rules),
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
