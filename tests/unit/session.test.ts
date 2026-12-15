import { expect, test } from "bun:test";
import { defaults } from "../../src/game/archipelago-map";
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
