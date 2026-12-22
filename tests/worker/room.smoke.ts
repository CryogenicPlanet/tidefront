import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { once } from "node:events";
import WebSocket from "ws";
import type { Reply, View } from "../../src/multiplayer/duel";

const origin = process.argv[2] ?? "http://127.0.0.1:8787";
const url = origin.replace(/^http/, "ws") + "/domination";
const token = () => randomBytes(32).toString("hex");
const peers = new Set<WebSocket>();
const timeout = setTimeout(() => {
  throw Error("Timed out waiting for room");
}, 30000);
async function peer(code?: string, legacy = false) {
  const route = code
    ? "." + createHash("sha256").update(code).digest("hex")
    : "";
  const ws = new WebSocket(url, legacy ? [] : ["tidefront.v1" + route], {
    origin,
  });
  peers.add(ws);
  const replies: Reply[] = [];
  ws.on("message", (raw) => {
    const text = Buffer.isBuffer(raw)
      ? raw.toString("utf8")
      : Array.isArray(raw)
        ? Buffer.concat(raw).toString("utf8")
        : new TextDecoder().decode(raw);
    replies.push(JSON.parse(text));
  });
  await once(ws, "open");
  return {
    ws,
    send(data: unknown) {
      ws.send(JSON.stringify(data));
    },
    async read<K extends Reply["type"]>(type: K) {
      if (!replies.length) await once(ws, "message");
      const next = replies.shift();
      assert.equal(
        next?.type,
        type,
        JSON.stringify([
          next?.type,
          type,
          next?.type === "error" && next.message,
        ]),
      );
      return next as Extract<Reply, { type: K }>;
    },
  };
}
const hostKey = token(),
  guestKey = token();
try {
  const host = await peer();
  host.send({ type: "host", token: hostKey, name: "West" });
  const { code } = await host.read("invite");
  assert.match(code, /^[0-9a-f]{32}$/);
  const agent = async (
    route: string,
    body = {},
    key = guestKey,
    expected = 200,
  ) => {
    const res = await fetch(origin + "/api/agent/" + route, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ code, format: "full", ...body }),
    });
    assert.equal(res.status, expected, route);
    return (await res.json()) as {
      view: View;
      locked: boolean;
      unchanged?: boolean;
    };
  };
  await agent("join", {}, hostKey, 409);
  const initial = await agent("join", { name: "Guest" });
  assert.equal(initial.view.team, 1);
  assert.equal((await host.read("state")).view.team, 0);
  await agent("view", {}, token(), 409);
  const city = initial.view.cities.find((c) => c.own && c.capital)!;
  const orders = [{ kind: "buy", id: city.tile, job: "destroyer" }];
  assert((await agent("submit", { round: 0, orders })).locked);
  assert((await agent("view", { afterRound: 0 })).unchanged);
  await host.read("ready");
  await agent("submit", { round: 0, orders }, guestKey, 409);
  const resumed = await peer(code);
  resumed.send({ type: "resume", token: hostKey, code });
  await host.read("closed");
  assert((await resumed.read("state")).peerReady);
  const guest = await peer(code);
  guest.send({ type: "resume", token: guestKey, code });
  assert((await guest.read("state")).locked);
  await resumed.read("returned");
  await resumed.read("ready");
  resumed.send({ type: "submit", round: 0, orders: [] });
  for (const [team, player] of [resumed, guest].entries()) {
    const state = await player.read("state");
    assert.equal(state.view.team, team);
    assert.equal(state.view.round, 1);
    assert(state.replay && state.tracks);
    assert.equal(
      !!state.view.cities.find((c) => c.tile === city.tile)?.own,
      team === 1,
    );
  }
  const legacyHost = await peer(undefined, true);
  legacyHost.send({ type: "host", token: token() });
  const second = await legacyHost.read("invite");
  assert.notEqual(code, second.code);
  const legacyGuest = await peer(undefined, true);
  legacyGuest.send({ type: "join", code: second.code, token: token() });
  await legacyHost.read("state");
  await legacyGuest.read("state");
  legacyGuest.send({ type: "leave" });
  await legacyHost.read("away");
  legacyHost.send({ type: "leave" });
  await legacyHost.read("closed");
  assert.equal((await agent("view")).view.round, 1);
  resumed.send({ type: "leave" });
  await guest.read("away");
  const back = await peer(code);
  back.send({ type: "resume", token: hostKey, code });
  assert(!(await back.read("state")).peerAway);
  await guest.read("returned");
  back.send({ type: "leave" });
  await guest.read("away");
  guest.send({ type: "leave" });
  await guest.read("closed");
  await agent("view", {}, guestKey, 409);
  console.log(
    "PASS isolated rooms, agent join and pending production, seat replacement, filtered replay, legacy clients, leave",
  );
} finally {
  clearTimeout(timeout);
  for (const socket of peers) socket.terminate();
}
