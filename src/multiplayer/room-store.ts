import { Database } from "bun:sqlite";
import { serialize, deserialize } from "node:v8";
import { gzipSync, gunzipSync } from "node:zlib";
import { grid } from "../game/grid";
import { match, setDice, type Command } from "./duel";
import type { Team } from "../game/isles";

export type SavedRoom = {
  code: string;
  map?: string;
  active: number;
  names: [string, string];
  proofs: string[];
  game?: ReturnType<typeof match>;
  pending?: { team: Team; round: number; orders: readonly Command[] };
  failed: number[][];
};

function encode(room: SavedRoom) {
  const { game, code, map, active, names, proofs, pending, failed } = room;
  const meta = { code, map, active, names, proofs, pending, failed };
  if (!game) return serialize(meta);
  const { state, keys } = game.checkpoint();
  // Only these methods are closures. Keep tile references, maps, sets and
  // the RNG cursor in the same structured clone as the rest of the world.
  const { id, nearest, neighbors, islands, ...board } = state.grid;
  // Per-frame effects can reference live units (including their grid closures).
  // Recovery always opens on the planning boundary, never mid-animation.
  const { roll, saves, outcomes, ...air } = state.air;
  const units = state.units.map(({ grid, ...unit }) => unit);
  return serialize({
    ...meta,
    keys,
    state: { ...state, grid: board, air: { ...air, saves: [] }, units },
  });
}

function decode(data: Buffer): SavedRoom {
  const { state, keys, ...room } = deserialize(data);
  if (state) {
    const { width, height, tiles } = state.grid;
    const board = grid(width, height, () => false);
    // nearest closes over this exact array.
    board.tiles.splice(0, tiles.length, ...tiles);
    board.islands = board.tiles.filter((t) => t.land);
    state.grid = board;
    for (const u of state.units) u.grid = board;
    setDice(state, state.dice);
    room.game = match(state, true, keys);
    const p = room.pending;
    if (p && room.game.submit(p.team, p.round, p.orders) !== "waiting")
      throw Error("Pending plan incompatible");
  }
  return room;
}

export function roomStore(path: string) {
  const db = new Database(path, { create: true, strict: true });
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
 CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, active INTEGER NOT NULL, version INTEGER NOT NULL, complete INTEGER NOT NULL, snapshot BLOB NOT NULL)`);
  const write = db.prepare("INSERT OR REPLACE INTO rooms VALUES(?,?,1,?,?)");
  return {
    save(room: SavedRoom) {
      const complete =
        room.game && room.game.checkpoint().state.winner !== null;
      write.run(
        room.code,
        room.active,
        complete ? 1 : 0,
        gzipSync(encode(room), { level: 1 }),
      );
    },
    load(code: string) {
      const row = db
        .query<{ snapshot: Buffer; version: number }, [string]>(
          "SELECT snapshot,version FROM rooms WHERE code=?",
        )
        .get(code);
      if (!row) return;
      if (row.version !== 1) throw Error("Unsupported room version");
      return decode(gunzipSync(row.snapshot));
    },
    remove(code: string) {
      db.query("DELETE FROM rooms WHERE code=?").run(code);
    },
    expire(before: number) {
      db.query("DELETE FROM rooms WHERE active<=?").run(before);
    },
    count() {
      return db
        .query<{ n: number }, []>(
          "SELECT count(*) n FROM rooms WHERE complete=0",
        )
        .get()!.n;
    },
    close() {
      db.close();
    },
  };
}
