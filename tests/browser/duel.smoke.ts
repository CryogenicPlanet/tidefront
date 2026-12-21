import { checkBoard, buyDestroyer, submit, turn } from "./shared.smoke";
import { chromium, devices, type Page } from "playwright";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { once } from "node:events";
import assert from "node:assert/strict";
import { openDuel } from "../../src/multiplayer/duel-server";
import { world, type Reply } from "../../src/multiplayer/duel";
const root = await mkdtemp(tmpdir() + "/tide-duel-");
const games: ReturnType<typeof world>[] = [];
const app = openDuel({
  root,
  create: () => {
    const g = world(178, 17);
    games.push(g);
    return g;
  },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const build = Bun.spawn(["bun", "run", "vite", "build", "--outDir", root], {
    stdout: "ignore",
    stderr: "inherit",
  });
  assert.equal(await build.exited, 0);
  app.http.listen(0, "127.0.0.1");
  await once(app.http, "listening");
  const addr = app.http.address();
  assert(addr && typeof addr !== "string");
  const url =
    "http://127.0.0.1:" + addr.port + "/islands.html?mission=domination";
  const errors: string[] = [];
  const frames: Reply[][] = [[], []];
  async function page(i: number) {
    const p = await browser.newPage({ viewport: { width: 1300, height: 810 } });
    p.setDefaultTimeout(15000);
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("websocket", (ws) =>
      ws.on("framereceived", (f) =>
        frames[i].push(JSON.parse(String(f.payload))),
      ),
    );
    return p;
  }
  const a = await page(0),
    b = await page(1);
  await a.goto(new URL("/", url).href);
  const title = await a.locator("#lobbyTitle").elementHandle();
  await a.getByText("Play with a friend (beta)", { exact: true }).click();
  await a.getByText("Host private match").click();
  await a.locator("#invite").waitFor();
  await a.getByText("Back to menu").click();
  assert(await title!.evaluate((el) => el.isConnected));
  await a.getByText("Play solo", { exact: true }).click();
  await a.getByText("Start game", { exact: true }).click();
  await a.locator(".city.blue").first().waitFor();
  await a.locator("#briefing:popover-open").waitFor();
  await a.keyboard.press("Escape");
  await a.locator("#endEarly").click();
  await a.locator("#phase").filter({ hasText: "Turn 2" }).waitFor();
  assert.equal(app.count(), 0);
  async function join(guest: Page) {
    await a.goto(new URL("/", url).href);
    await a.getByText("Play with a friend (beta)", { exact: true }).click();
    await a.locator("#playerName").fill("Emerald");
    await a.getByText("Host private match").click();
    const invite = await a.locator("#invite").inputValue();
    // Visiting the real invitation on a phone must leave the seat free.
    const phone = await browser.newPage(devices["iPhone 13"]);
    const sockets: string[] = [];
    phone.on("websocket", (socket) => sockets.push(socket.url()));
    await phone.goto(invite);
    await phone
      .getByRole("heading", { name: "You’ve been invited" })
      .waitFor({ timeout: 5000 });
    assert.deepEqual(sockets, []);
    assert(await a.locator("#invite").isVisible());
    await phone.close();
    await guest.goto(invite);
    await guest.locator("#playerName").fill("Topaz");
    await guest.getByText("Join private match").click();
    await checkBoard(a, "Topaz");
    await checkBoard(guest, "Emerald");
  }
  await join(b);
  async function plan(p: Page, east: boolean) {
    const port = east ? "Caldera" : "Haven";
    await p.locator(".city.blue").filter({ hasText: port }).click();
    await p.locator("#hangar .planeRow").first().waitFor();
    await p.keyboard.press("Escape");
    await buyDestroyer(p, port);
    await p.keyboard.press("Escape");
    await p.locator('.unit.blue[data-name^="Carrier"]').first().click();
    await p.locator("#hangar .planeRow").first().waitFor();
    await p
      .locator("#hangar .planeRow")
      .filter({ hasText: "✈" })
      .first()
      .getByText("Transfer", { exact: true })
      .click();
    await p.locator("#hangar .dest").filter({ hasText: port }).click();
    await p.keyboard.press("Escape");
    await p.locator('.unit.blue[data-name^="Destroyer"]').first().click();
    // Select a legal, visible destination from the rendered move polygons.
    const destination = await p.locator("[data-movement]").evaluate((path) => {
      for (const ring of path.getAttribute("d")!.split("M").slice(1)) {
        const points = ring
          .slice(0, -1)
          .split("L")
          .map((pair) => pair.split(",").map(Number));
        const mean = (i: number) =>
          points.reduce((sum, xy) => sum + xy[i], 0) / points.length;
        const x = mean(0),
          y = mean(1);
        if (
          document.elementFromPoint(x, y) ===
          document.querySelector("body > canvas")
        )
          return { x, y };
      }
    });
    assert(destination);
    await p.mouse.click(destination.x, destination.y);
    await p.locator("#selection").filter({ hasText: "Move order" }).waitFor();
  }
  const g = games[0];
  const starts = new Map(g.units.map((u) => [u.id, [u.x, u.z]]));
  await plan(a, false);
  await plan(b, true);
  await submit(b);
  await b
    .locator("#peerStatus")
    .filter({ hasText: /waiting/i })
    .waitFor();
  assert.equal(g.time, 0);
  assert.deepEqual(g.cash, [32, 32]);
  await submit(a);
  for (const p of [a, b]) await turn(p, 2);
  assert.equal(g.time, 10);
  assert.equal(g.cash[0], g.cash[1]);
  assert(g.cash[1] < 32);
  for (const team of [0, 1])
    assert(
      g.units.some(
        (u) =>
          u.team === team &&
          u.kind === "destroyer" &&
          starts.has(u.id) &&
          (u.x !== starts.get(u.id)![0] || u.z !== starts.get(u.id)![1]),
      ),
    );
  for (const [i, list] of frames.entries()) {
    const states = list.filter((r) => r.type === "state");
    assert.equal(states.length, 2);
    assert(
      states[1].replay?.flights.some((f) => f.team === 0 && f.path.length > 1),
    );
    const last = states[1].view;
    const tracks = states[1].tracks!;
    assert(
      tracks.length > 0 &&
        tracks.every((track) =>
          states[0].view.units.some((u) => u.own && u.id === track.id),
        ),
    );
    assert(tracks.some((track) => track.samples.length === 21));
    assert.equal(
      last.planes.filter((f) => f.home < 0 && f.model === "multirole").length,
      2,
    );
    for (const r of states) {
      assert.equal(r.view.team, i);
      assert(r.view.units.every((u) => u.team === i));
      assert(
        !JSON.stringify(r).match(/"seed"|"events"|"grid"|"options"|"nextId"/),
      );
      for (const route of r.view.routes) {
        assert(r.view.cities.some((c) => c.own && c.tile === route.port));
        assert(route.path.every((tile) => r.view.chart.includes(tile)));
      }
      assert(r.view.land.every((t) => r.view.chart.includes(t)));
      assert(!r.view.cities.some((c) => c.name === (i ? "Haven" : "Caldera")));
    }
  }
  const cruiser = g.units.find((u) => !u.team && u.kind === "cruiser")!;
  const victim = g.units.find((u) => u.team && u.kind === "destroyer")!;
  g.units = [cruiser, victim];
  victim.x = cruiser.x + 5;
  victim.z = cruiser.z;
  victim.stance = "hold";
  victim.path = [];
  g.air.roll = () => 0.99;
  await submit(a);
  await submit(b);
  await Promise.all(
    [a, b].map((p) =>
      p.locator("[data-missile]").first().waitFor({ state: "attached" }),
    ),
  );
  for (const p of [a, b]) await turn(p, 3);
  await b.reload();
  await turn(b, 3);
  for (const p of [a, b]) {
    await p.locator("#recap").click();
    const hit = p.locator(".damageEntry").first();
    assert.match(await hit.innerText(), /Cruiser #.*Missile/i);
    assert.match(await hit.innerText(), /Destroyer #/i);
    const amount = await hit.locator(p === a ? ".dealt" : ".taken").innerText();
    assert.match(amount, /−[1-9]\d* HP/);
    await hit.click();
    assert(await p.locator("#events").isHidden());
  }
  await b.close();
  await a
    .locator("#peerStatus")
    .filter({ hasText: /left|disconnected/i })
    .waitFor();
  assert.equal(app.count(), 1);
  const guest = await page(1);
  await join(guest);
  // Before victory there is no way to lift the fog.
  for (const screen of [a, guest]) {
    assert.equal(await screen.locator("[data-reveal]").count(), 0);
    assert(await screen.locator("#revealBar").isHidden());
  }
  await guest.locator("#briefing:popover-open").waitFor();
  await guest.keyboard.press("Escape");
  games[1].op!.contest!.points[1] = 100;
  await submit(a);
  await submit(guest);
  await guest.locator("dialog h1").filter({ hasText: "Victory" }).waitFor();
  await a.locator("dialog h1").filter({ hasText: "Defeat" }).waitFor();
  for (const screen of [guest, a]) {
    const report = screen.locator("dialog");
    assert.equal(
      await report.locator("[data-value='0']").innerText(),
      screen === guest ? "100" : "0",
    );
    await report.locator('[data-stat="income"]').click();
    await report.getByRole("slider").press("Home");
    await report.getByText("Start", { exact: true }).first().waitFor();
    await report.getByRole("slider").press("End");
    assert.equal(await report.locator("polyline").count(), 2);
    assert.equal(await report.locator("[data-stat]").count(), 10);
  }
  // Reveal map: each seat sees the whole final board, then returns.
  for (const screen of [guest, a]) {
    const rivals = await screen.locator(".pin.unit.red").count();
    await screen.locator("dialog[open] [data-reveal]").click();
    await screen.locator("#revealBar").waitFor();
    assert.equal(await screen.locator("dialog[open]").count(), 0);
    assert(await screen.locator("#root > footer").isHidden());
    await screen.waitForFunction(
      (n) => document.querySelectorAll(".pin.unit.red").length > n,
      rivals,
    );
    await screen.keyboard.press("Escape");
    await screen.locator("dialog[open] [data-reveal]").waitFor();
    assert(await screen.locator("#revealBar").isHidden());
  }
  // Live frames never carried the final board.
  for (const r of frames.flat())
    if (r.type === "state")
      assert.equal("reveal" in r.view, r.view.winner !== null);
  assert.equal(app.count(), 1);
  assert.deepEqual(errors, []);
  console.log(
    "PASS solo turn, private invite, independent Chrome contexts, both builds and moves, fog frames, disconnect, guest victory, reveal map and cleanup",
  );
} finally {
  await browser.close();
  app.close();
  await rm(root, { recursive: true, force: true });
}
