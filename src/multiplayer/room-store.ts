import { Database } from "bun:sqlite";
import { serialize, deserialize } from "node:v8";
import { gzipSync, gunzipSync } from "node:zlib";
import { checkpoint, restore, type SavedRoom } from "./checkpoint";
export type { SavedRoom } from "./checkpoint";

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
        gzipSync(serialize(checkpoint(room)), { level: 1 }),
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
      return restore(deserialize(gunzipSync(row.snapshot)));
    },
    remove(code: string) {
      db.query("DELETE FROM rooms WHERE code=?").run(code);
    },
    expire(before: number) {
      db.query("DELETE FROM rooms WHERE active<=?").run(before);
    },
    count() {
      return (
        db
          .query<{ n: number }, []>(
            "SELECT count(*) n FROM rooms WHERE complete=0",
          )
          .get()?.n ?? 0
      );
    },
    close() {
      db.close();
    },
  };
}
