import { expect, test } from "bun:test";
import { defaults } from "../../src/game/archipelago-map";
import {
  checkpoint,
  pendingDroppedNotice,
  restore,
  restoreCheckpoint,
  type Checkpoint,
  type SavedRoom,
} from "../../src/multiplayer/checkpoint";
import { match, world, type Reply } from "../../src/multiplayer/duel";
import {
  createSession,
  type SessionSocket,
} from "../../src/multiplayer/session";

class FakeSocket implements SessionSocket {
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  readyState = FakeSocket.OPEN;
  onopen: SessionSocket["onopen"] = null;
  onclose: SessionSocket["onclose"] = null;
  onerror: SessionSocket["onerror"] = null;
  onmessage: SessionSocket["onmessage"] = null;
  sent: string[] = [];

  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = FakeSocket.CLOSED;
  }
  emitMessage(payload: Reply) {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent);
  }
  emitClose() {
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.({} as CloseEvent);
  }
}

function makeSnapshot(
  view: ReturnType<ReturnType<typeof match>["view"]>,
  extra: Partial<Extract<Reply, { type: "state" }>> = {},
): Extract<Reply, { type: "state" }> {
  return {
    type: "state",
    names: ["Blue", "Red"],
    failed: [],
    view,
    ...extra,
  };
}

test("SessionState: socket close on final winning turn does not cut off replay", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const m = match(g, true);
  const first = makeSnapshot(m.view(0));
  const sock = new FakeSocket();
  const session = createSession(sock, first, {
    type: "resume",
    code: "0".repeat(32),
    token: "a".repeat(64),
  });

  const ship = first.view.units.find((u) => u.own)!;
  const winView = { ...m.view(0), round: 1, winner: 0 as const };
  const winning = makeSnapshot(winView, {
    tracks: [
      {
        id: ship.id,
        samples: [
          [ship.x, ship.z, ship.hp],
          [ship.x + 1, ship.z, ship.hp],
        ],
      },
    ],
  });

  sock.emitMessage(winning);
  expect(session.replaying).toBeTrue();
  // Server closes socket immediately after sending final winning state.
  sock.emitClose();
  expect(session.replaying).toBeTrue();
  expect(session.closed).toBeFalse();

  // Replay completes cleanly to Finished without reconnecting.
  session.frame(performance.now() + 10_000, () => {});
  expect(session.replaying).toBeFalse();
  expect(session.view.winner).toBe(0);
  expect(session.status).not.toContain("Reconnecting");
  session.disconnect();
});

test("SessionState: opponent disconnect (away) is visible in Waiting and survives replay finish", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const m = match(g, true);
  const first = makeSnapshot(m.view(0));
  const sock = new FakeSocket();
  const session = createSession(sock, first, {
    type: "resume",
    code: "0".repeat(32),
    token: "a".repeat(64),
  });

  session.submit();
  expect(session.status).toBe("Waiting for opponent");
  sock.emitMessage({ type: "away" });
  expect(session.status).toBe("Opponent disconnected · Waiting for return");

  const ship = first.view.units.find((u) => u.own)!;
  const next = makeSnapshot(
    { ...m.view(0), round: 1 },
    {
      tracks: [
        {
          id: ship.id,
          samples: [
            [ship.x, ship.z, ship.hp],
            [ship.x + 1, ship.z, ship.hp],
          ],
        },
      ],
    },
  );
  sock.emitMessage(next);
  expect(session.replaying).toBeTrue();
  // Away stays preserved through finish() into Planning.
  session.frame(performance.now() + 10_000, () => {});
  expect(session.replaying).toBeFalse();
  expect(session.status).toBe("Opponent disconnected · Waiting for return");

  sock.emitMessage({ type: "returned" });
  expect(session.status).toBe("Opponent reconnected");
  session.disconnect();
});

async function withMockedReconnect(
  onResume: (ws: FakeSocket, payload: unknown, attempt: number) => void,
  run: (attempts: () => number) => Promise<void>,
) {
  const prevLocation = (globalThis as { location?: unknown }).location;
  const prevWS = globalThis.WebSocket;
  let attempts = 0;

  class MockWebSocket extends FakeSocket {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;
    private readonly attempt: number;
    constructor(_url: string | URL, _protocols?: string | string[]) {
      super();
      this.attempt = ++attempts;
    }
    override send(data: string) {
      super.send(data);
      const parsed: unknown = JSON.parse(data);
      queueMicrotask(() => onResume(this, parsed, this.attempt));
    }
  }

  Object.defineProperty(globalThis, "location", {
    configurable: true,
    value: { href: "http://127.0.0.1:4173/", protocol: "http:" },
  });
  Object.defineProperty(globalThis, "WebSocket", {
    configurable: true,
    value: MockWebSocket,
  });
  try {
    await run(() => attempts);
  } finally {
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: prevLocation,
    });
    Object.defineProperty(globalThis, "WebSocket", {
      configurable: true,
      value: prevWS,
    });
  }
}

test("Bug 1 + 2: reconnect attempts resume and handles state, closed, and error replies", async () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const m = match(g, true);
  const first = makeSnapshot(m.view(0));
  const seat = {
    type: "resume" as const,
    code: "0".repeat(32),
    token: "a".repeat(64),
  };

  // Case A: resume replies with valid state -> reconnects cleanly in 1 attempt.
  await withMockedReconnect(
    (ws, payload) => {
      expect(payload).toEqual(seat);
      ws.emitMessage(makeSnapshot(m.view(0)));
    },
    async (attempts) => {
      const sock = new FakeSocket();
      const session = createSession(sock, first, seat);
      sock.emitClose();
      expect(session.status).toBe("Reconnecting…");
      await Bun.sleep(700);
      expect(attempts()).toBe(1);
      expect(session.locked).toBeFalse();
      expect(session.closed).toBeFalse();
      expect(session.status).toBe("Reconnected");
      session.disconnect();
    },
  );

  // Case B: resume replies with closed -> stops retrying and closes with reason.
  await withMockedReconnect(
    (ws) => ws.emitMessage({ type: "closed", message: "Room expired" }),
    async (attempts) => {
      const sock = new FakeSocket();
      const session = createSession(sock, first, seat);
      sock.emitClose();
      await Bun.sleep(700);
      expect(attempts()).toBe(1);
      expect(session.closed).toBeTrue();
      expect(session.status).toBe("Room expired");
      session.disconnect();
    },
  );

  // Case C: resume replies with error (expired/finished room) -> stops retrying and closes.
  await withMockedReconnect(
    (ws) => ws.emitMessage({ type: "error", message: "Room unavailable" }),
    async (attempts) => {
      const sock = new FakeSocket();
      const session = createSession(sock, first, seat);
      sock.emitClose();
      await Bun.sleep(1700);
      expect(attempts()).toBe(1);
      expect(session.closed).toBeTrue();
      expect(session.status).toBe("Room unavailable");
      session.disconnect();
    },
  );
});

test("after reconnecting, the opponent's status shows ahead of Reconnected", async () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const first = makeSnapshot(match(g, true).view(0));
  const seat = {
    type: "resume" as const,
    code: "0".repeat(32),
    token: "a".repeat(64),
  };
  for (const [extra, status] of [
    [{ peerReady: true }, "Opponent ready"],
    [{ peerAway: true }, "Opponent disconnected · Waiting for return"],
  ] as const)
    await withMockedReconnect(
      (ws) => ws.emitMessage({ ...first, ...extra }),
      async () => {
        const sock = new FakeSocket();
        const session = createSession(sock, first, seat);
        sock.emitClose();
        await Bun.sleep(700);
        expect(session.locked).toBeFalse();
        expect(session.status).toBe(status);
        session.disconnect();
      },
    );
});

test("Bug 3: error replies only return Waiting/Planning to Planning, never disrupting Resolving, Finished, or Closed", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const m = match(g, true);
  const first = makeSnapshot(m.view(0));
  const seat = {
    type: "resume" as const,
    code: "0".repeat(32),
    token: "a".repeat(64),
  };

  // Waiting -> error returns to Planning with message.
  {
    const sock = new FakeSocket();
    const session = createSession(sock, first, seat);
    session.submit();
    expect(session.locked).toBeTrue();
    sock.emitMessage({ type: "error", message: "Invalid order 1" });
    expect(session.locked).toBeFalse();
    expect(session.status).toBe("Invalid order 1");
    session.disconnect();
  }

  // Resolving -> error keeps active replay and next snapshot.
  {
    const sock = new FakeSocket();
    const session = createSession(sock, first, seat);
    const ship = first.view.units.find((u) => u.own)!;
    const nextView = { ...m.view(0), round: 1 };
    sock.emitMessage(
      makeSnapshot(nextView, {
        tracks: [
          {
            id: ship.id,
            samples: [
              [ship.x, ship.z, ship.hp],
              [ship.x + 1, ship.z, ship.hp],
            ],
          },
        ],
      }),
    );
    expect(session.replaying).toBeTrue();
    sock.emitMessage({ type: "error", message: "Stale error" });
    expect(session.replaying).toBeTrue();
    expect(session.locked).toBeTrue();
    session.frame(performance.now() + 10_000, () => {});
    expect(session.view.round).toBe(1);
    session.disconnect();
  }

  // Finished -> error leaves board locked and finished.
  {
    const sock = new FakeSocket();
    const finished = makeSnapshot({ ...m.view(0), round: 2, winner: 0 });
    const session = createSession(sock, finished, seat);
    expect(session.locked).toBeTrue();
    sock.emitMessage({ type: "error", message: "Late error" });
    expect(session.locked).toBeTrue();
    expect(session.view.winner).toBe(0);
    session.disconnect();
  }

  // Closed -> error keeps session closed.
  {
    const sock = new FakeSocket();
    const session = createSession(sock, first, seat);
    sock.emitMessage({ type: "closed", message: "Opponent left" });
    expect(session.closed).toBeTrue();
    sock.emitMessage({ type: "error", message: "Late error" });
    expect(session.closed).toBeTrue();
    expect(session.locked).toBeTrue();
    session.disconnect();
  }
});

test("Bug 4: opponent returned status is superseded by away and ready", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const m = match(g, true);
  const first = makeSnapshot(m.view(0));
  const sock = new FakeSocket();
  const session = createSession(sock, first, {
    type: "resume",
    code: "0".repeat(32),
    token: "a".repeat(64),
  });

  sock.emitMessage({ type: "returned" });
  expect(session.status).toBe("Opponent reconnected");

  sock.emitMessage({ type: "away" });
  expect(session.status).toBe("Opponent disconnected · Waiting for return");

  sock.emitMessage({ type: "returned" });
  expect(session.status).toBe("Opponent reconnected");

  sock.emitMessage({ type: "ready", team: 1 });
  expect(session.status).toBe("Opponent ready");
  session.disconnect();
});

test("Bug 5: restore drops legacy pre-40bd029 heli orders without throwing and unlocks surviving seat", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const m = match(g, true);
  const saved: SavedRoom = {
    code: "0".repeat(32),
    active: Date.now(),
    names: ["Blue", "Red"],
    proofs: ["p0", "p1"],
    failed: [[], []],
    game: m,
  };
  const ck: Checkpoint = {
    ...checkpoint(saved),
    pending: {
      team: 0,
      round: 0,
      orders: [{ kind: "heli", id: 1, slot: 0, order: { kind: "return" } }],
    },
  };
  const { room: restored, droppedPendingTeam } = restoreCheckpoint(ck);
  expect(droppedPendingTeam).toBe(0);
  expect(restored.pending).toBeUndefined();
  expect(restore(ck).pending).toBeUndefined();

  // Surviving client socket in Waiting receives pendingDroppedNotice and can re-submit.
  const sock = new FakeSocket();
  const session = createSession(sock, makeSnapshot(m.view(0)), {
    type: "resume",
    code: "0".repeat(32),
    token: "a".repeat(64),
  });
  session.submit();
  expect(session.locked).toBeTrue();
  sock.emitMessage(pendingDroppedNotice);
  expect(session.locked).toBeFalse();
  expect(session.status).toBe(pendingDroppedNotice.message);
  expect(restored.game?.submitPlan(0, 0, [])._tag).toBe("Waiting");
  session.disconnect();
});
