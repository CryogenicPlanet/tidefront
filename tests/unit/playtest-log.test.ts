import { expect, test } from "bun:test";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { playtestSnapshot } from "../../src/client/playtest-log";
import { defaults } from "../../src/game/archipelago-map";
import { create, tick } from "../../src/game/isles";
import { openDuel } from "../../src/multiplayer/duel-server";

test("solo match snapshots retain both sides and the balance used for the turn", () => {
  const options = {
    ...defaults,
    layout: "fjords",
    format: "crown",
    trials: true,
  } as const;
  expect(
    playtestSnapshot(create("domination", 13, options, "human"), "start"),
  ).toBeUndefined();
  const g = create("domination", 13, options);
  const start = playtestSnapshot(g, "start")!;
  expect(start.options).toEqual(options);
  expect(start.turn).toBe(0);
  expect(start.crown?.target).toBeGreaterThan(0);
  expect(start.fleet.map((u) => u.team)).toContain(1);
  g.units[1].waypoint = g.cities[2].tile;
  expect(playtestSnapshot(g, "orders")!.fleet[1].to).toBe(g.cities[2].tile);
  tick(g, 0.05, "turn");
  const opening = playtestSnapshot(g, "opening")!;
  expect(opening.turn).toBe(1);
  expect(opening.fleet.some((u) => u.team && u.to !== undefined)).toBeTrue();
  for (let i = 1; i < 200; i++) tick(g, 0.05, "turn");
  const outcome = playtestSnapshot(g, "resolved")!;
  expect(outcome.turn).toBe(1);
  expect(outcome.totals?.map((s) => s.gold)).toEqual(g.cash);
  expect(playtestSnapshot(g, "orders")!.turn).toBe(2);
});

test("local playtest receiver appends only same-origin valid records and never serves the logs", async () => {
  const dir = await mkdtemp(resolve(tmpdir(), "tf-log-"));
  const id = crypto.randomUUID();
  const record = {
    match: id,
    elapsedMs: 0,
    ...playtestSnapshot(create("domination"), "start"),
  };
  try {
    for (const publicOrigin of [undefined, "https://example.com"]) {
      const app = openDuel({
        playtests: dir,
        ...(publicOrigin ? { publicOrigin } : {}),
      });
      try {
        app.http.listen(0, "127.0.0.1");
        await once(app.http, "listening");
        const a = app.http.address();
        if (!a || typeof a === "string") throw Error("No port");
        const port = a.port;
        function post(body: unknown, origin = "https://tidefront.localhost") {
          return new Promise<number | undefined>((done, fail) => {
            request(
              {
                host: "127.0.0.1",
                port,
                method: "POST",
                path: "/api/playtest",
                headers: {
                  host: "tidefront.localhost",
                  origin,
                  "content-type": "application/json",
                },
              },
              (r) => {
                r.resume();
                done(r.statusCode);
              },
            )
              .on("error", fail)
              .end(JSON.stringify(body));
          });
        }
        if (publicOrigin) {
          expect(await post(record)).toBe(405);
        } else {
          expect(await post(record, "https://example.com")).toBe(403);
          expect(await post({ ...record, match: "../bad" })).toBe(400);
          expect(await readdir(dir)).toEqual([]);
          expect(await post(record)).toBe(204);
          expect(await post({ ...record, phase: "orders" })).toBe(204);
          expect(
            (
              await fetch(
                "http://127.0.0.1:" +
                  a.port +
                  "/replays/playtests/" +
                  id +
                  ".jsonl",
              )
            ).status,
          ).toBe(404);
        }
      } finally {
        app.close();
      }
    }
    const lines = (await readFile(resolve(dir, id + ".jsonl"), "utf8"))
      .trim()
      .split("\n");
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0])).toEqual(JSON.parse(JSON.stringify(record)));
    expect(JSON.parse(lines[1]).phase).toBe("orders");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
