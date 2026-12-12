// A thin local CLI for agents whose host cannot attach an MCP stdio server mid-session.
import { createServer, request } from "node:http";
import { chmodSync, mkdirSync } from "node:fs";
import { game, call, matchesFrame } from "./arena-client";
import { decodeDuel, type Command } from "../../src/multiplayer/duel";
import { replayHtml, type Replay } from "../replays/replay-view";
import { once } from "node:events";
const dir = process.env.TIDE_ARENA_DIR ?? import.meta.dir + "/../../.arena";
const [name, arg, line] = process.argv.slice(2);
const path = (side: string) => dir + "/" + side + ".sock";
function tile(value: string, width: number, height: number) {
  if (!value.includes(",")) return Number(value);
  const [col, row, ...other] = value.split(",").map(Number);
  if (
    other.length ||
    !Number.isInteger(col) ||
    !Number.isInteger(row) ||
    col < 0 ||
    row < 0 ||
    col >= width ||
    row >= height
  )
    throw Error("Use col,row within map bounds");
  return row * width + col;
}
function orders(line: string, width: number, height: number) {
  return line === "pass"
    ? []
    : line.split(";").map((o) => {
        const [kind, n, value, extra] = o.trim().split(/\s+/);
        if (
          extra ||
          (kind === "boost" || kind === "stand" || kind === "unlink"
            ? value !== undefined
            : value === undefined)
        )
          throw Error("Invalid argument count");
        const id = Number(n);
        if (kind === "boost" || kind === "stand" || kind === "unlink")
          return { kind, id };
        if (kind === "rebase" || kind === "link")
          return { kind, id, base: Number(value) };
        if (kind === "buy") return { kind, id, job: value };
        if (["on", "off"].includes(value))
          return { kind, id, on: value === "on" };
        const key =
          kind === "cancel"
            ? "index"
            : ["attack", "battery", "air"].includes(kind)
              ? "target"
              : "tile";
        return {
          kind,
          id,
          [key]: key === "tile" ? tile(value, width, height) : Number(value),
        };
      });
}
if (name === "referee") {
  mkdirSync(dir, { mode: 0o700, recursive: true });
  const sides = ["west", "east"];
  const cap = Number(arg ?? 70);
  const match = await game(Number(line ?? 2026), [
    process.env.TIDE_WEST ?? "West",
    process.env.TIDE_EAST ?? "East",
  ]);
  const { seats, replay } = match;
  const { width, height } = replay.frames[0][0];
  if (process.env.TIDE_OPENING) {
    const initial: Replay = await Bun.file(process.env.TIDE_OPENING).json();
    if (initial.seed !== replay.seed || initial.orders.length >= cap)
      throw Error("Wrong seed or cap");
    for (const [round, pair] of initial.orders.entries()) {
      for (const t of [0, 1]) await seats[t].submit(round, pair[t]);
      const views = await match.frame();
      if (!matchesFrame(initial.frames[round + 1], views))
        throw Error("Opening mismatch at " + round);
      replay.orders.push(pair);
    }
  }
  const plans: [Command[] | null, Command[] | null] = [null, null];
  const sending = new Set<number>();
  let resolving = false;
  const servers = sides.map((side, i) =>
    createServer(async (req, res) => {
      try {
        let input = "";
        for await (const chunk of req) input += chunk;
        const { round, plan } = JSON.parse(input);
        const client = seats[i].client;
        const read = async () => {
          const s = await call<{ brief: string; failed: number[] }>(
            client,
            "turn",
          );
          return (
            s.brief + "\nFailed last turn: " + (s.failed.join(",") || "none")
          );
        };
        if (round === "rules")
          return res.end(
            (await call<string>(client, "rules")) +
              " CLI accepts col,row or tile number for move, scout and patrol destinations.",
          );
        if (round === "map")
          return res.end(
            JSON.stringify(
              await call(client, "map", { tile: tile(plan, width, height) }),
            ),
          );
        if (round === undefined && !plans[i] && !resolving && !sending.has(i))
          return res.end(await read());
        if (round !== undefined) {
          if (
            ending ||
            replay.orders.length >= cap ||
            resolving ||
            sending.has(i) ||
            plans[i] ||
            Number(round) !== replay.orders.length
          )
            throw Error("Stale or committed. Read turn.");
          const m = decodeDuel(
            JSON.stringify({
              type: "submit",
              round: Number(round),
              orders: orders(plan, width, height),
            }),
          );
          if (!m || m.type !== "submit")
            throw Error("Invalid syntax. Read rules.");
          sending.add(i);
          try {
            const commands = [...m.orders];
            await seats[i].submit(m.round, commands);
            plans[i] = commands;
          } finally {
            sending.delete(i);
          }
        }
        if (plans[0] && plans[1] && !resolving) {
          resolving = true;
          const submitted = [...plans] as [Command[], Command[]];
          try {
            await match.frame();
            replay.orders.push(submitted);
            plans.fill(null);
          } finally {
            resolving = false;
            for (const cb of [...waiters]) cb();
          }
        }
        if (plans[i] || sending.has(i) || resolving) {
          await new Promise<void>((resolve) => {
            const timeout = setTimeout(done, 90000);
            function done() {
              clearTimeout(timeout);
              waiters.delete(done);
              resolve();
            }
            waiters.add(done);
          });
        }
        if (plans[i] || sending.has(i) || resolving)
          return res.end("Locked. Read turn again for your next brief.");
        res.end(
          (replay.orders.length >= cap ? "SESSION COMPLETE\n" : "") +
            (await read()),
        );
        if (
          replay.orders.length >= cap ||
          replay.frames.at(-1)![0].winner !== null
        )
          finish();
      } catch (e) {
        res.end(String(e));
      }
    }),
  );
  const waiters = new Set<() => void>();
  let ending = false;
  function finish() {
    if (ending) return;
    ending = true;
    setTimeout(async () => {
      const archive = dir + "/match-" + replay.seed + "-" + Date.now();
      await Bun.write(
        archive + ".json.gz",
        Bun.gzipSync(JSON.stringify(replay)),
      );
      await Bun.write(dir + "/live.json", JSON.stringify(replay));
      await Bun.write(dir + "/live.html", replayHtml(replay));
      for (const s of servers) s.close();
      await match.close();
    }, 1000);
  }
  for (const [i, s] of servers.entries()) {
    const sock = path(sides[i]);
    s.listen(sock);
    await once(s, "listening");
    chmodSync(sock, 0o600);
  }
  console.log("Both seats ready");
} else if (name === "west" || name === "east") {
  const req = request({ socketPath: path(name), method: "POST" }, (r) =>
    r.pipe(process.stdout),
  );
  req.on("error", () => {
    console.error("No active seat");
    process.exitCode = 1;
  });
  req.end(JSON.stringify({ round: arg, plan: line }));
} else
  console.error(
    "Use bun tools/arena/play.ts referee [turn cap] [seed], or bun tools/arena/play.ts west|east [round 'orders']",
  );
