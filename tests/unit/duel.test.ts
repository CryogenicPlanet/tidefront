import { test, expect } from "bun:test";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import WebSocket from "ws";
import {
  world,
  match,
  decodeDuel,
  type Reply,
  type Command,
} from "../../src/multiplayer/duel";
import { acceptsOrigin, openDuel } from "../../src/multiplayer/duel-server";
import { intel } from "../../src/game/missions";
import { create, income, tick, type Team } from "../../src/game/isles";
import { nearLane } from "../../src/game/supply";

test("idle humans receive only income, no purchases, movement, scouts or patrols", () => {
  const g = world(178, 37),
    m = match(g);
  const start = g.units.map((u) => [u.x, u.z]);
  for (let round = 0; round < 3; round++) {
    const cash = g.cash.map((n, t) => n + income(g, t ? 1 : 0));
    expect(m.submitPlan(1, round, [])).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(0, round, [])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
    expect([...g.cash]).toEqual(cash);
    expect(g.units.map((u) => [u.x, u.z])).toEqual(start);
    expect(
      g.units.every((u) => !u.path.length && !u.sonar && !u.blockading),
    ).toBe(true);
    expect(g.cities.every((c) => !c.jobs.length)).toBe(true);
    expect(g.air.fighters.every((f) => !f.scout)).toBe(true);
  }
});
test("seat views omit unexplored land and private state even with a visible enemy", () => {
  const g = world(178, 37),
    m = match(g);
  for (const t of [0, 1] as const) {
    const own = g.units.find((u) => u.team === t)!;
    const enemy = g.units.find((u) => u.team !== t && u.kind === "destroyer")!;
    const before = m.view(t);
    const i = 1 - t;
    g.cash[i] = 987654;
    enemy.path = [2381, 2382];
    enemy.waypoint = 2382;
    enemy.xp = 485;
    g.air.events.push({
      blocked: 1,
      attacker: enemy.id,
      defender: own.id,
      x: enemy.x,
      z: enemy.z,
    });
    expect(m.view(t)).toEqual(before);
    const pos = { x: enemy.x, z: enemy.z };
    enemy.x = own.x + 2;
    enemy.z = own.z;
    intel(g);
    const v = m.view(t);
    expect(v.units.find((u) => u.team !== t)?.own).toBeNull();
    expect(v.chart).toEqual([...g.op.seats[t].intel.chart]);
    expect(v.land).toEqual(v.chart.filter((id) => g.grid.tiles[id].land));
    expect(v.lanes.every((l) => v.chart.includes(l))).toBe(true);
    for (const route of v.routes) {
      expect(v.cities.some((c) => c.own && c.tile === route.port)).toBe(true);
      expect(route.path.every((id) => v.chart.includes(id))).toBe(true);
    }
    expect(JSON.stringify({ ...v, routes: undefined })).not.toMatch(
      /"events"|"routes"|"seed"|"options"|"grid"|"path"|987654/,
    );
    g.cash[i] = 32;
    Object.assign(enemy, pos);
    intel(g);
    expect(m.view(t).units.some((u) => u.team !== t)).toBe(false);
  }
});
test("eastern submarines need their own chart to blockade", () => {
  const g = world(178, 1),
    sub = g.units.find((u) => u.team === 1 && u.kind === "submarine")!;
  const tile = g.grid.nearest(sub.x, sub.z).id;
  g.op!.contest!.network.routes.push({
    port: 0,
    source: 1,
    team: 0,
    path: [tile],
    blockedAt: null,
  });
  g.op.seats[0].intel.chart.add(tile);
  g.op.seats[1].intel.chart.delete(tile);
  expect(nearLane(g, sub)).toBe(false);
  g.op.seats[1].intel.chart.add(tile);
  expect(nearLane(g, sub)).toBe(true);
});
test("atomic ownership, duplicate and stale checks; arrival-independent plans and scouting", () => {
  function run(first: Team) {
    const g = world(178, 2),
      m = match(g);
    const plans = ([0, 1] as const).map((t) => {
      const v = m.view(t),
        home = v.cities.find((c) => c.own)!;
      const tile = t ? 5185 : 3647;
      const plan: Command[] = [
        { kind: "move", id: 2, tile },
        { kind: "buy", id: home.tile, job: "destroyer" },
        { kind: "scout", id: 1, tile },
        { kind: "sonar", id: 3, on: true },
      ];
      expect(
        m.submitPlan(t, 0, [...plan, { kind: "move", id: 2, tile }]),
      ).toEqual({
        _tag: "Rejected",
        message: expect.stringContaining("Invalid"),
      });
      expect(
        m.submitPlan(t, 0, [
          ...plan,
          {
            kind: "buy",
            id: g.cities[t ? 0 : g.cities.length - 1].tile,
            job: "armor",
          },
        ]),
      ).toEqual({
        _tag: "Rejected",
        message: expect.stringContaining("Invalid"),
      });
      expect(m.submitPlan(t, 0, [{ kind: "move", id: 99, tile }])).toEqual({
        _tag: "Rejected",
        message: expect.stringContaining("Invalid"),
      });
      expect(m.submitPlan(t, 0, [{ kind: "move", id: 2, tile: -1 }])).toEqual({
        _tag: "Rejected",
        message: expect.stringContaining("Invalid"),
      });
      expect(
        m.submitPlan(t, 0, [{ kind: "attack", id: 2, target: 99 }]),
      ).toEqual({
        _tag: "Rejected",
        message: expect.stringContaining("Invalid"),
      });
      return plan;
    });
    expect(m.submitPlan(first, 0, plans[first])).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(first, 0, [])).toEqual({
      _tag: "Rejected",
      message: "Turn unavailable",
    });
    expect(g.time).toBe(0);
    expect(g.cash).toEqual([32, 32]);
    const other = first ? 0 : 1;
    expect(m.submitPlan(other, 0, plans[other])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
    expect(m.submitPlan(other, 0, [])).toEqual({
      _tag: "Rejected",
      message: "Turn unavailable",
    });
    expect(g.cash).toEqual([12, 12]);
    expect(g.units[2].sonar && g.units[8].sonar).toBe(true);
    expect(g.units[1].x).toBeCloseTo(-g.units[7].x);
    return [m.view(0), m.view(1)];
  }
  expect(run(0)).toEqual(run(1));
});
test("human submarines start and commission on hold for either seat, solo AI stays automatic", () => {
  const g = world(178, 37),
    m = match(g);
  for (const team of [0, 1] as const) {
    const view = m.view(team);
    const home = view.cities.find((c) => c.own && c.capital)!;
    expect(
      view.units.find((u) => u.own && u.kind === "submarine")?.own?.hold,
    ).toBeTrue();
    const result = m.submitPlan(team, 0, [
      { kind: "buy", id: home.tile, job: "submarine" },
    ]);
    expect(result).toEqual(
      team === 0 ? { _tag: "Waiting" } : { _tag: "Resolved", failed: [[], []] },
    );
  }
  for (let round = 1; round < 3; round++) {
    expect(m.submitPlan(0, round, [])).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(1, round, [])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
  }
  for (const team of [0, 1] as const) {
    const subs = m
      .view(team)
      .units.filter((u) => u.own && u.kind === "submarine");
    expect(subs.map((u) => u.own?.hold)).toEqual([true, true]);
  }
  expect(
    create("domination").units.find(
      (u) => u.team === 1 && u.kind === "submarine",
    )?.stance,
  ).toBe("auto");
});
test("impossible attacks reject the whole plan without spending or locking either seat", () => {
  for (const team of [0, 1] as const) {
    const g = world(178, 37),
      m = match(g);
    const sub = g.units.find((u) => u.team !== team && u.kind === "submarine")!;
    sub.revealedUntil = 2;
    intel(g);
    const view = m.view(team);
    const buy: Command = {
      kind: "buy",
      id: view.cities.find((c) => c.own)!.tile,
      job: "destroyer",
    };
    const target = view.units.find((u) => !u.own && u.kind === "submarine")!.id;
    for (const kind of ["carrier", "cruiser"]) {
      const id = view.units.find((u) => u.own && u.kind === kind)!.id;
      expect(
        m.submitPlan(team, 0, [buy, { kind: "attack", id, target }]),
      ).toEqual({
        _tag: "Rejected",
        message: expect.stringContaining("Invalid"),
      });
      expect(m.view(team)).toEqual(view);
    }
    expect(m.submitPlan(team, 0, [buy])).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(team === 0 ? 1 : 0, 0, [])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
  }
});
test("collision priority alternates for mirrored human ships at a shared destination", () => {
  for (const reversed of [false, true])
    for (const round of [0, 1, 2, 3]) {
      const g = world(178, 1);
      const [a, b] = g.units.filter(
        (u) => u.kind === "destroyer" && (u.id === 1 || u.id === 7),
      );
      const goal = g.grid.id(40, 2);
      g.units = reversed ? [b, a] : [a, b];
      g.time = round * 10;
      g.op!.contest!.round = round;
      for (const u of g.units) {
        const p = g.grid.tiles[goal + (u.team ? 1 : -1)];
        u.x = p.x + (u.team ? 1 : -1) * 0.62;
        u.z = p.z;
        u.path = [goal];
        u.stance = "hold";
      }
      tick(g, 0.05, "turn");
      expect(a.blocked).toBe(round % 2 === 1);
      expect(b.blocked).toBe(round % 2 === 0);
    }
});
test("final volley settles beyond tick 200, guest can engage and win, terminal plans rejected", () => {
  const g = world(178, 77),
    m = match(g);
  const ship = g.units.find((u) => u.team === 1 && u.kind === "cruiser")!,
    target = g.units[1];
  g.units = [ship, target];
  target.x = ship.x + 4;
  target.z = ship.z;
  target.stance = "hold";
  ship.reloadAt = 10;
  g.air.roll = () => 0.99;
  intel(g);
  const v = m.view(1);
  expect(
    m.submitPlan(1, 0, [
      {
        kind: "attack",
        id: v.units.find((u) => u.own)!.id,
        target: v.units.find((u) => !u.own)!.id,
      },
    ]),
  ).toEqual({ _tag: "Waiting" });
  expect(m.submitPlan(0, 0, [])).toEqual({
    _tag: "Resolved",
    failed: [[], []],
  });
  expect(target.hp).toBeLessThan(target.max);
  expect(g.time).toBe(10);
  expect(g.air.rounds).toHaveLength(0);
  expect(g.settling).toBeNull();
  g.op!.contest!.capitals[0].team = 1;
  g.op!.contest!.occupation[1] = 29.95;
  m.submitPlan(0, 1, []);
  m.submitPlan(1, 1, []);
  expect(m.view(1).winner).toBe(1);
  expect(m.view(0).winner).toBe(1);
  expect(m.submitPlan(1, 1, [])).toEqual({
    _tag: "Rejected",
    message: "Turn unavailable",
  });
});
test("strict wire schema rejects malformed, forged and fractional fields", () => {
  for (const raw of [
    "{",
    "null",
    '{"type":"host","team":1}',
    ...[
      { kind: "move", id: 1, tile: 1.1 },
      { kind: "boost", id: 1, team: 1 },
      { kind: "buy", id: 1, job: "free" },
      { kind: "dive", on: "yes", id: 1 },
    ].map((o) => JSON.stringify({ type: "submit", round: 0, orders: [o] })),
  ])
    expect(decodeDuel(raw)).toBeUndefined();
});
test("real sockets isolate rooms, reject replay, close peers and expire abandoned rooms", async () => {
  let clock = 0;
  const app = openDuel({
    create: () => world(178, 1),
    now: () => clock,
    ttl: 100,
  });
  try {
    app.http.listen(0, "127.0.0.1");
    await once(app.http, "listening");
    const a = app.http.address();
    if (!a || typeof a === "string") throw Error("Missing port");
    const host = "127.0.0.1:" + a.port;
    async function peer() {
      const p = new WebSocket("ws://" + host + "/domination", {
        origin: "http://" + host,
      });
      const queue: Reply[] = [];
      let wake: (() => void) | undefined;
      p.on("message", (raw) => {
        const text = Buffer.isBuffer(raw)
          ? raw.toString("utf8")
          : Array.isArray(raw)
            ? Buffer.concat(raw).toString("utf8")
            : new TextDecoder().decode(raw);
        queue.push(JSON.parse(text));
        wake?.();
      });
      await once(p, "open");
      return {
        p,
        send: (m: unknown) => p.send(JSON.stringify(m)),
        next: async () => {
          if (!queue.length) await new Promise<void>((r) => (wake = r));
          return queue.shift()!;
        },
        queue,
      };
    }
    async function room() {
      const a = await peer(),
        b = await peer();
      a.send({ type: "host" });
      const r = await a.next();
      if (r.type !== "invite") throw Error("Missing invite");
      b.send({ type: "join", code: r.code });
      expect((await a.next()).type).toBe("state");
      expect((await b.next()).type).toBe("state");
      return { a, b, code: r.code };
    }
    const x = await room(),
      y = await room(),
      stray = await peer();
    stray.send({ type: "join", code: x.code });
    expect((await stray.next()).type).toBe("error");
    x.a.p.send("bad json");
    expect((await x.a.next()).type).toBe("error");
    const submit = { type: "submit", orders: [], round: 0 };
    x.a.send(submit);
    expect((await x.a.next()).type).toBe("ready");
    expect((await x.b.next()).type).toBe("ready");
    x.a.send(submit);
    expect((await x.a.next()).type).toBe("error");
    x.b.send(submit);
    for (const p of [x.a, x.b]) {
      const r = await p.next();
      expect(r.type === "state" && r.view.round).toBe(1);
    }
    x.b.send(submit);
    expect((await x.b.next()).type).toBe("error");
    expect(y.a.queue).toEqual([]);
    expect(y.b.queue).toEqual([]);
    const closed = once(x.a.p, "close");
    x.b.send({ type: "leave" });
    expect((await x.a.next()).type).toBe("away");
    expect(app.count()).toBe(2);
    x.a.send({ type: "leave" });
    await closed;
    expect(app.count()).toBe(1);
    stray.send({ type: "join", code: x.code });
    expect((await stray.next()).type).toBe("error");
    stray.send({ type: "host" });
    expect((await stray.next()).type).toBe("invite");
    clock = 101;
    app.sweep();
    expect(app.count()).toBe(0);
    expect((await y.a.next()).type).toBe("closed");
    expect((await stray.next()).type).toBe("closed");
  } finally {
    app.close();
  }
});

test("mirrored expansion captures two ports, pays income and hides opposing routes", () => {
  const g = world(178, 17),
    m = match(g);
  for (let r = 0; r < 4; r++)
    for (const t of [0, 1] as const) {
      const v = m.view(t);
      m.submitPlan(
        t,
        r,
        r
          ? []
          : [
              {
                kind: "move",
                id: 3,
                tile: v.cities.find((c) => c.name === (t ? "Sable" : "Reef"))!
                  .tile,
              },
            ],
      );
    }
  for (const t of [0, 1] as const) {
    const v = m.view(t);
    expect(v.cities.filter((c) => c.own?.supplied)).toHaveLength(2);
    expect(v.cash).toBeGreaterThan(48);
    expect(v.lanes.length).toBeGreaterThan(0);
    const routes = g.op!.contest!.network.routes.filter((r) => r.team === t);
    expect(
      v.lanes.every(
        (i) => v.chart.includes(i) && routes.some((r) => r.path.includes(i)),
      ),
    ).toBe(true);
  }
});

test("both seats can win from a fresh map with purchases and movement alone", () => {
  // Mirrored destinations on seed 178. No world edits, forced captures or staged VP.
  for (const team of [0, 1] as const) {
    const other = team === 0 ? 1 : 0;
    const m = match(world(178, 37));
    const goals = team ? [7563, 1269, 5660] : [1269, 7563, 3172];
    const assigned = new Set<number>();
    for (let round = 0; round < 40; round++) {
      const view = m.view(team);
      if (view.winner !== null) break;
      const orders: Command[] = [];
      if (!round) {
        const home = view.cities.find((c) => c.own && c.capital)!;
        orders.push({ kind: "buy", id: home.tile, job: "destroyer" });
      }
      for (const unit of view.units) {
        if (!unit.own || unit.kind !== "destroyer" || assigned.has(unit.id))
          continue;
        orders.push({ kind: "move", id: unit.id, tile: goals[assigned.size] });
        assigned.add(unit.id);
      }
      expect(m.submitPlan(team, round, orders)).toEqual({ _tag: "Waiting" });
      expect(m.submitPlan(other, round, [])).toEqual({
        _tag: "Resolved",
        failed: [[], []],
      });
      const a = m.view(team),
        b = m.view(other);
      expect(a.round).toBe(round + 1);
      expect(b.round).toBe(a.round);
      expect(b.points).toEqual(a.points);
      expect(b.winner).toBe(a.winner);
    }
    const end = m.view(team);
    expect(end.controlled).toBe(3);
    expect(end.points[team]).toBe(100);
    expect(end.winner).toBe(team);
    expect(m.submitPlan(other, end.round, [])).toEqual({
      _tag: "Rejected",
      message: "Turn unavailable",
    });
  }
});

test("a closed route does not disclose the hidden raider's position to its owner", () => {
  const g = world(178, 13),
    m = match(g);
  const sub = g.units.find((u) => u.team === 1 && u.kind === "submarine")!;
  g.units = [sub];
  sub.blockading = "covert";
  const ids = [12, 13, 14, 15, 16, 17].map((x) => g.grid.id(x, 36));
  const route = {
    team: 0 as const,
    port: g.cities[1].tile,
    source: g.cities[0].tile,
    path: ids,
    blockedAt: ids[1],
  };
  g.op!.contest!.network.routes.push(route);
  for (const i of ids) g.op.seats[0].intel.chart.add(i);
  const seat = (i: number) => {
    const p = g.grid.tiles[i];
    sub.x = p.x;
    sub.z = p.z;
    route.blockedAt = i;
    intel(g);
    return m.view(0);
  };
  const west = seat(ids[1]);
  expect(west.blockades[0]?.path).toEqual(ids);
  expect(west.units).toHaveLength(0);
  expect(seat(ids[4])).toEqual(west);
});
test("both seats see their shallow depth and cannot commit an illegal dive", () => {
  for (const team of [0, 1] as const) {
    const g = world(178, 37),
      m = match(g);
    const sub = g.units.find((u) => u.team === team && u.kind === "submarine")!;
    g.grid.nearest(sub.x, sub.z).littoral = true;
    const own = m
      .view(team)
      .units.find((u) => u.own && u.kind === "submarine")!;
    expect(own.depth).toBe("shallow");
    expect(
      m.submitPlan(team, 0, [{ kind: "dive", id: own.id, on: true }]),
    ).toEqual({
      _tag: "Rejected",
      message: expect.stringContaining("Invalid order"),
    });
  }
});

test("shared rooms require the configured HTTPS origin and host", () => {
  const host = "tidefront.example",
    origin = "https://" + host;
  expect(acceptsOrigin(host, origin, origin)).toBeTrue();
  expect(acceptsOrigin(host, origin)).toBeFalse();
  expect(acceptsOrigin(host, "http://" + host, origin)).toBeFalse();
  expect(acceptsOrigin(host, undefined, origin)).toBeFalse();
  expect(acceptsOrigin(host, "https://other.example", origin)).toBeFalse();
  expect(acceptsOrigin("other.example", origin, origin)).toBeFalse();
  expect(
    acceptsOrigin("localhost:4185", "http://localhost:4185", origin),
  ).toBeFalse();
  expect(acceptsOrigin("localhost:4185", "http://localhost:4185")).toBeTrue();
});

test("both production domains accept only their own browser origin", () => {
  const custom = "tidefront.slop.cryo.wtf";
  const railway = "tidefront-production.up.railway.app";
  for (const host of [custom, railway]) {
    const other = host === custom ? railway : custom;
    expect(
      acceptsOrigin(host, "https://" + host, "https://" + other),
    ).toBeTrue();
    expect(
      acceptsOrigin(host, "https://" + other, "https://" + other),
    ).toBeFalse();
    expect(
      acceptsOrigin(host, "https://" + host, "https://preview.example"),
    ).toBeFalse();
  }
});

test("Portless accepts only the exact local Tidefront origin outside Railway", () => {
  const host = "tidefront.localhost",
    local = "https://" + host;
  expect(acceptsOrigin(host, local)).toBe(true);
  expect(acceptsOrigin(host, "https://other.localhost")).toBe(false);
  expect(acceptsOrigin(host, local, "https://host.example")).toBe(false);
});

test("serves build assets one folder deep and refuses paths outside the build", async () => {
  const root = mkdtempSync(resolve(tmpdir(), "tide-assets-"));
  mkdirSync(resolve(root, "assets/game"), { recursive: true });
  writeFileSync(resolve(root, "assets/game/shot.webp"), "webp");
  writeFileSync(resolve(root, "assets/flat.png"), "png");
  mkdirSync(resolve(root, "assets/sfx"));
  writeFileSync(resolve(root, "assets/sfx/wave.mp3"), "mp3");
  writeFileSync(resolve(root, "assets/sfx/click.wav"), "wav");
  const app = openDuel({ root, create: () => world(178, 1) });
  try {
    app.http.listen(0, "127.0.0.1");
    await once(app.http, "listening");
    const a = app.http.address();
    if (!a || typeof a === "string") throw Error("Missing port");
    const get = (path: string) => fetch("http://127.0.0.1:" + a.port + path);
    const nested = await get("/assets/game/shot.webp");
    expect(nested.status).toBe(200);
    expect(nested.headers.get("content-type")).toBe("image/webp");
    const wave = await get("/assets/sfx/wave.mp3");
    const click = await get("/assets/sfx/click.wav");
    expect(wave.headers.get("content-type")).toBe("audio/mpeg");
    expect(click.headers.get("content-type")).toBe("audio/wav");
    expect((await get("/assets/flat.png")).status).toBe(200);
    // Raw request paths: fetch would normalise the dot segments away.
    const raw = (path: string) =>
      new Promise<number | undefined>((done) =>
        request({ host: "127.0.0.1", port: a.port, path }, (r) => {
          r.resume();
          done(r.statusCode);
        }).end(),
      );
    for (const path of [
      "/assets/../../package.json",
      "/assets/game/../../../package.json",
      "/assets/a/b/c.png",
    ])
      expect(await raw(path)).toBe(404);
  } finally {
    app.close();
    rmSync(root, { recursive: true, force: true });
  }
});
