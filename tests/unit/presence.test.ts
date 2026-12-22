import { expect, test } from "bun:test";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import WebSocket from "ws";
import { match, world, type Reply } from "../../src/multiplayer/duel";
import { openDuel } from "../../src/multiplayer/duel-server";
import {
  absenceLimitMs,
  bothOnline,
  endsAt,
  reconcile,
  withSeat,
} from "../../src/multiplayer/presence";
import {
  createSession,
  type SessionSocket,
} from "../../src/multiplayer/session";

test("an absence keeps its start until the player returns", () => {
  const gone = reconcile(bothOnline, [true, false], 1000);
  expect(endsAt(bothOnline)).toBe(Infinity);
  expect(endsAt(gone)).toBe(1000 + absenceLimitMs);
  expect(endsAt(reconcile(gone, [true, false], 9000))).toBe(
    1000 + absenceLimitMs,
  );
  expect(reconcile(gone, [true, true], 9000)).toEqual(bothOnline);
});

test("both players leaving ends the match at once, both dropping does not", () => {
  const west = withSeat(bothOnline, 0, { _tag: "Left", since: 5 });
  expect(endsAt(west)).toBe(5 + absenceLimitMs);
  expect(endsAt(withSeat(west, 1, { _tag: "Left", since: 6 }))).toBe(6);
  expect(endsAt(reconcile(bothOnline, [false, false], 7))).toBe(
    7 + absenceLimitMs,
  );
});

type Peer = {
  readonly socket: WebSocket;
  readonly send: (message: unknown) => void;
  readonly next: () => Promise<Reply>;
};

async function withServer(
  run: (tools: {
    readonly peer: () => Promise<Peer>;
    readonly pair: () => Promise<{ a: Peer; b: Peer; code: string }>;
    readonly agent: (
      route: string,
      code: string,
      body?: object,
    ) => Promise<number>;
    readonly pass: (ms: number) => void;
    readonly count: () => number;
    readonly restart: () => Promise<void>;
  }) => Promise<void>,
) {
  let clock = 0;
  const dir = mkdtempSync(resolve(tmpdir(), "tide-presence-"));
  const start = async () => {
    const server = openDuel({
      create: () => world(178, 1),
      now: () => clock,
      database: resolve(dir, "test.sqlite"),
    });
    server.http.listen(0, "127.0.0.1");
    await once(server.http, "listening");
    const address = server.http.address();
    if (!address || typeof address === "string") throw Error("Missing port");
    return { server, host: "127.0.0.1:" + address.port };
  };
  let app = await start();
  const peers: WebSocket[] = [];
  try {
    const peer = async (): Promise<Peer> => {
      const socket = new WebSocket(`ws://${app.host}/domination`, {
        origin: "http://" + app.host,
      });
      peers.push(socket);
      const queue: Reply[] = [];
      let wake = () => {};
      socket.onmessage = ({ data }) => {
        if (typeof data === "string") queue.push(JSON.parse(data));
        wake();
      };
      await once(socket, "open");
      return {
        socket,
        send: (message) => socket.send(JSON.stringify(message)),
        next: async () => {
          if (!queue.length)
            await new Promise<void>((done) => {
              wake = done;
            });
          const reply = queue.shift();
          if (!reply) throw Error("Missing reply");
          return reply;
        },
      };
    };
    const pair = async () => {
      const [a, b] = [await peer(), await peer()];
      a.send({ type: "host", token: west });
      const invite = await a.next();
      if (invite.type !== "invite") throw Error("Missing invite");
      b.send({ type: "join", code: invite.code, token: east });
      expect((await a.next()).type).toBe("state");
      expect((await b.next()).type).toBe("state");
      return { a, b, code: invite.code };
    };
    const agent = async (route: string, code: string, body = {}) => {
      const reply = await fetch(`http://${app.host}/api/agent/${route}`, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + east,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ code, ...body }),
      });
      await reply.text();
      return reply.status;
    };
    await run({
      peer,
      pair,
      agent,
      pass: (ms) => {
        clock += ms;
        app.server.sweep();
      },
      count: () => app.server.count(),
      restart: async () => {
        app.server.close();
        app = await start();
      },
    });
  } finally {
    for (const socket of peers) socket.terminate();
    app.server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
const west = "a".repeat(64);
const east = "b".repeat(64);

test("a match survives a short absence and ends after five minutes alone", () =>
  withServer(async ({ peer, pair, pass, count }) => {
    const { a, b, code } = await pair();
    b.socket.close();
    expect((await a.next()).type).toBe("away");
    pass(absenceLimitMs - 1);
    expect(count()).toBe(1);
    const back = await peer();
    back.send({ type: "resume", code, token: east });
    expect((await back.next()).type).toBe("state");
    expect((await a.next()).type).toBe("returned");
    pass(absenceLimitMs * 3);
    expect(count()).toBe(1);

    back.send({ type: "leave" });
    expect((await a.next()).type).toBe("away");
    pass(absenceLimitMs);
    expect(await a.next()).toEqual({
      type: "closed",
      message: "Opponent left the match",
    });
    expect(count()).toBe(0);
  }));

test("a match with nobody connected ends after five minutes, an open invite does not", () =>
  withServer(async ({ peer, pair, pass, count }) => {
    const { a, b } = await pair();
    const host = await peer();
    host.send({ type: "host" });
    expect((await host.next()).type).toBe("invite");
    a.socket.close();
    expect((await b.next()).type).toBe("away");
    const closed = once(b.socket, "close");
    b.socket.close();
    await closed;
    await Bun.sleep(20);
    expect(count()).toBe(2);
    pass(absenceLimitMs);
    expect(count()).toBe(1);
  }));

test("an HTTP guest is present while it keeps making requests", () =>
  withServer(async ({ peer, agent, pass, count }) => {
    const host = await peer();
    host.send({ type: "host", token: west });
    const invite = await host.next();
    if (invite.type !== "invite") throw Error("Missing invite");
    expect(await agent("join", invite.code)).toBe(200);
    const first = await host.next();
    expect(first.type === "state" && first.peerAway).toBeUndefined();
    for (let i = 0; i < 4; i++) {
      pass(absenceLimitMs - 1);
      expect(await agent("view", invite.code)).toBe(200);
    }
    const again = await peer();
    again.send({ type: "resume", code: invite.code, token: west });
    const resumed = await again.next();
    expect(resumed.type === "state" && resumed.peerAway).toBeUndefined();
    pass(absenceLimitMs);
    expect((await again.next()).type).toBe("closed");
    expect(count()).toBe(0);
    expect(await agent("view", invite.code)).toBe(409);
  }));

test("a restart does not report a quiet HTTP guest as gone, but still limits it", () =>
  withServer(async ({ peer, agent, pass, count, restart }) => {
    const host = await peer();
    host.send({ type: "host", token: west });
    const invite = await host.next();
    if (invite.type !== "invite") throw Error("Missing invite");
    const { code } = invite;
    await agent("join", code);
    expect(await agent("submit", code, { round: 0, orders: [] })).toBe(200);
    await restart();
    const back = await peer();
    back.send({ type: "resume", code, token: west });
    const state = await back.next();
    expect(state).toMatchObject({ type: "state", peerReady: true });
    expect(state.type === "state" && state.peerAway).toBeUndefined();
    pass(absenceLimitMs);
    expect((await back.next()).type).toBe("closed");
    expect(count()).toBe(0);
  }));

test("resuming reports an absent opponent, and a returning one is still ready", () =>
  withServer(async ({ peer, pair }) => {
    const { a, b, code } = await pair();
    b.send({ type: "submit", round: 0, orders: [] });
    expect((await a.next()).type).toBe("ready");
    b.socket.close();
    expect((await a.next()).type).toBe("away");
    a.socket.close();
    const host = await peer();
    host.send({ type: "resume", code, token: west });
    const state = await host.next();
    expect(state).toMatchObject({
      type: "state",
      peerAway: true,
      peerReady: true,
    });
    const guest = await peer();
    guest.send({ type: "resume", code, token: east });
    expect((await host.next()).type).toBe("returned");
    expect(await host.next()).toEqual({ type: "ready", team: 1 });
  }));

function sessionFrom(extra: { peerAway?: boolean } = {}) {
  const socket: SessionSocket = {
    readyState: 1,
    onopen: null,
    onclose: null,
    onerror: null,
    onmessage: null,
    send: () => {},
    close: () => {},
  };
  const session = createSession(
    socket,
    {
      type: "state",
      names: ["Blue", "Red"],
      failed: [],
      view: match(world(178, 37)).view(0),
      ...extra,
    },
    { type: "resume", code: "0".repeat(32), token: west },
  );
  const receive = (reply: Reply) =>
    socket.onmessage?.(
      new MessageEvent("message", { data: JSON.stringify(reply) }),
    );
  return { session, receive };
}

test("the receipt for your own plan does not bring back an absent opponent", () => {
  const { session, receive } = sessionFrom();
  receive({ type: "away" });
  session.submit();
  receive({ type: "ready", team: 0 });
  expect(session.status).toBe("Opponent disconnected · Waiting for return");
  session.disconnect();
});

test("opening a match shows that the opponent is already away", () => {
  const { session } = sessionFrom({ peerAway: true });
  expect(session.status).toBe("Opponent disconnected · Waiting for return");
  session.disconnect();
});
