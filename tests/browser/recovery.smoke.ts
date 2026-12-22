import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { openDuel } from "../../src/multiplayer/duel-server";
import { checkBoard, submit, turn } from "./shared.smoke";
import type { View } from "../../src/multiplayer/duel";

const dir = mkdtempSync(resolve(tmpdir(), "tide-restart-"));
let server: ReturnType<typeof openDuel> | undefined;
let port = 0;
async function listen() {
  server = openDuel({
    database: resolve(dir, "test.sqlite"),
    root: resolve("service/dist"),
  });
  server.http.listen(port, "127.0.0.1");
  await once(server.http, "listening");
  const addr = server.http.address();
  assert(addr && typeof addr !== "string");
  port = addr.port;
  return "http://127.0.0.1:" + port;
}
async function restart() {
  if (!server) return;
  const stop = once(server.http, "close");
  server.close();
  await stop;
  await listen();
}
const browser = await chromium.launch({ channel: "chrome" });
try {
  const url = process.argv[2] || (await listen());
  const host = await browser.newPage();
  const errors: string[] = [];
  host.on("pageerror", (e) => errors.push(e.message));
  await host.goto(url);
  await host.getByText("Play with a friend (beta)", { exact: true }).click();
  await host.getByText("Host private match").click();
  const invite = await host.locator("#invite").inputValue();
  const { origin, hash } = new URL(invite);
  const token = randomBytes(32).toString("hex");
  async function agent(route: string, args = {}, key = token, status = 200) {
    const response = await fetch(origin + "/api/agent/" + route, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ code: hash.slice(1), format: "full", ...args }),
    });
    assert.equal(response.status, status, route);
    return (await response.json()) as {
      view: View;
      round: number;
      locked: boolean;
      peerReady: boolean;
    };
  }
  await restart();
  const start = await agent("join", { name: "Navigator" });
  assert.equal(start.view.team, 1);
  await checkBoard(host, "Navigator");
  await host.locator("#briefing:popover-open").waitFor();
  await host.keyboard.press("Escape");
  await agent(
    "join",
    { name: "Impostor" },
    randomBytes(32).toString("hex"),
    409,
  );
  const home = start.view.cities.find((c) => c.own && c.capital)!;
  const plan = {
    round: 0,
    orders: [{ kind: "buy", id: home.tile, job: "destroyer" }],
  };
  assert.equal((await agent("submit", plan)).locked, true);
  if (process.argv[3] === "--wait-for-deploy") {
    console.log("Guest locked. Waiting for deployment.");
    await host
      .locator("#peerStatus")
      .filter({ hasText: /reconnecting/i })
      .waitFor({ timeout: 300000 });
  } else await restart();
  await host
    .locator("#peerStatus")
    .filter({ hasText: /opponent ready/i })
    .waitFor({ timeout: 100000 });
  const restored = await agent("view");
  assert.deepEqual(restored.view, start.view);
  assert.equal(restored.locked, true);
  await agent("submit", plan, token, 409);
  await submit(host);
  await turn(host, 2);
  const after = await agent("view");
  assert.equal(after.round, 1);
  assert(after.view.cash < start.view.cash);
  await submit(host);
  await host
    .locator("#peerStatus")
    .filter({ hasText: /waiting/i })
    .waitFor();
  await restart();
  await host.reload();
  await host
    .locator("#peerStatus")
    .filter({ hasText: /waiting/i })
    .waitFor();
  assert.equal((await agent("view")).peerReady, true);
  assert.equal((await agent("submit", { round: 1, orders: [] })).round, 2);
  await turn(host, 3);
  host.once("dialog", (d) => d.accept());
  await host.locator("button[aria-label='Game menu']").click();
  await host.locator("#backToMenu").click();
  await host.locator("#lobbyTitle").waitFor();
  // The host can still come back, so one player leaving keeps the match.
  await agent("view");
  assert.deepEqual(errors, []);
  console.log(
    "PASS browser and HTTP agent, waiting room, seat protection, both locked turn orders, recovery, explicit leave",
  );
} finally {
  await browser.close();
  server?.close();
  rmSync(dir, { recursive: true, force: true });
}
