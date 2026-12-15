// Offline WebSocket fixtures exercise browser handshake and retry failures.
// Run with the Portless build on https://tidefront.localhost.
import { chromium, type WebSocketRoute } from "playwright";
import assert from "node:assert/strict";
import { match, world } from "../../src/multiplayer/duel";

const origin = process.argv[2] ?? "https://tidefront.localhost";
const browser = await chromium.launch({ channel: "chrome" });
const code = "a".repeat(32);
const errors: string[] = [];
async function open() {
  const p = await browser.newPage();
  p.setDefaultTimeout(10000);
  p.on("pageerror", (e) => errors.push(e.message));
  return p;
}
try {
  const blocked = await open();
  await blocked.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("tidefront.seat.")) throw new Error("Quota exceeded");
      return set.call(this, key, value);
    };
  });
  await blocked.routeWebSocket("**/domination", () =>
    errors.push("Joined without persisting seat"),
  );
  await blocked.goto(origin + "#" + code);
  await blocked.getByText("Join private match").click();
  await blocked
    .getByRole("alert")
    .filter({ hasText: "Allow site storage" })
    .waitFor();
  await blocked.close();

  const invalid = await open();
  await invalid.routeWebSocket("**/domination", (ws) =>
    ws.onMessage(() => ws.send("{")),
  );
  await invalid.goto(origin + "#" + code);
  await invalid.getByText("Join private match").click();
  await invalid
    .getByRole("alert")
    .filter({ hasText: "Invalid room reply" })
    .waitFor();
  await invalid.close();

  const p = await open();
  const sockets: WebSocketRoute[] = [];
  const state = JSON.stringify({
    type: "state",
    view: match(world(234, 51)).view(1),
    failed: [],
    names: ["East", "West"],
  });
  await p.routeWebSocket("**/domination", (ws) => {
    sockets.push(ws);
    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw));
      if (
        msg.code !== code ||
        msg.token !== "b".repeat(64) ||
        msg.type !== "resume"
      )
        errors.push("Switched seat");
      ws.send(state);
    });
  });
  await p.addInitScript((code) => {
    localStorage.setItem("tidefront.seat." + code, "b".repeat(64));
    // Simulate a different tab replacing the persisted key during the handshake.
    const read = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      const value = read.call(this, key);
      if (key === "tidefront.seat." + code) this.setItem(key, "c".repeat(64));
      return value;
    };
  }, code);
  await p.goto(origin + "#" + code);
  await p.locator(".city.blue").first().waitFor();
  await p.evaluate(() => {
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    crypto.subtle.digest = async () => {
      crypto.subtle.digest = digest;
      throw new Error("temporary digest failure");
    };
  });
  await sockets[0].close();
  await p
    .locator("#peerStatus")
    .filter({ hasText: "Reconnected" })
    .waitFor({ state: "attached" });
  assert.equal(sockets.length, 2);
  sockets[1].send('{"type":"state","view":{}}');
  await p
    .locator("#peerStatus")
    .filter({ hasText: "Invalid room reply" })
    .waitFor({ state: "attached" });
  assert.deepEqual(errors, []);
  console.log(
    "PASS room storage failures, malformed frames, reconnect after digest rejection, seat isolation",
  );
} finally {
  await browser.close();
}
