import assert from "node:assert/strict";
import WebSocket from "ws";

// Run against an isolated local Wrangler session with fresh counters only.
const origin = process.argv[2] ?? "http://127.0.0.1:8787";
assert.match(origin, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);

function connect(protocol: string, source = origin) {
  return new Promise<number>((resolve, reject) => {
    const socket = new WebSocket(
      origin.replace(/^http/, "ws") + "/domination",
      protocol,
      { origin: source },
    );
    socket.on("error", reject);
    socket.once("open", () => {
      socket.close();
      resolve(101);
    });
    socket.once("unexpected-response", (_request, response) => {
      response.resume();
      if (response.statusCode === 429)
        assert.equal(response.headers["retry-after"], "60");
      resolve(response.statusCode!);
    });
  });
}
assert.equal(await connect("tidefront.v1", "https://unrelated.example"), 403);
for (let i = 0; i < 24; i++) assert.equal(await connect("tidefront.v1"), 101);
assert.equal(await connect("tidefront.v1"), 429);
const auth = () => fetch(origin + "/api/agent/view", { method: "POST" });
for (let i = 0; i < 240; i++) {
  const response = await auth();
  await response.text();
  assert.equal(response.status, 401);
}
const limited = await auth();
assert.equal(limited.status, 429);
assert.equal(limited.headers.get("Retry-After"), "60");
assert.equal(await connect("tidefront.v1." + "b".repeat(64)), 101);
assert.equal((await fetch(origin + "/llms.txt")).status, 200);
console.log(
  "PASS same-origin enforcement, host and HTTP limits, isolated reconnect budget",
);
