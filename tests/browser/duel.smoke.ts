import { chromium, type Page } from "playwright";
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
    p.setDefaultTimeout(7000);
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
  await a.goto(url);
  await a.locator(".city.blue").first().waitFor();
  await a.locator("#endEarly").click();
  await a.locator("#phase").filter({ hasText: "Turn 2" }).waitFor();
  assert.equal(app.count(), 0);
  async function join() {
    await a.goto(url + "&duel");
    await a.getByText("Host private match").click();
    const invite = await a.locator("#invite").inputValue();
    await b.goto(invite);
    await b.getByText("Join private match").click();
    await a.getByText("WEST / BLUE").waitFor();
    await b.getByText("EAST / CORAL").waitFor();
  }
  await join();
  async function plan(p: Page, east: boolean) {
    const port = east ? "Caldera" : "Haven";
    await p.locator("#fleet").getByText(port).click();
    await p
      .locator("#details button")
      .filter({ hasText: "Build destroyer" })
      .click();
    await p.locator("#fleet").getByText("carrier 1").click();
    await p.locator("#details select").first().selectOption({ label: port });
    await p
      .locator("#orders")
      .getByText(/rebase/)
      .waitFor();
    await p.locator("#fleet").getByText("destroyer 2").click();
    const bounds = await p.locator("canvas").boundingBox();
    assert(bounds);
    await p.mouse.click(
      bounds.width / 2 + (east ? -1 : 1) * Math.sqrt(3) * 19 * 2,
      bounds.height / 2,
    );
    await p.locator("#orders").getByText(/move/).waitFor();
  }
  await plan(a, false);
  await plan(b, true);
  const submit = async (p: Page) => p.locator("#submit button").click();
  await submit(b);
  await a.getByText("Opponent ready").waitFor();
  assert.equal(games[0].time, 0);
  assert.deepEqual(games[0].cash, [32, 32]);
  await submit(a);
  for (const p of [a, b])
    await p.locator("#turn").filter({ hasText: "Turn 2" }).waitFor();
  const g = games[0];
  assert.equal(g.time, 10);
  assert.equal(g.cash[0], g.cash[1]);
  assert(g.cash[1] < 36);
  assert.equal(g.grid.nearest(g.units[1].x, g.units[1].z).id, 3647);
  assert.equal(g.grid.nearest(g.units[7].x, g.units[7].z).id, 5185);
  for (const [i, list] of frames.entries()) {
    const states = list.filter((r) => r.type === "state");
    assert.equal(states.length, 2);
    const last = states[1].view;
    assert.equal(
      last.planes.filter((f) => f.home < 0 && f.model === "multirole").length,
      2,
    );
    for (const r of states) {
      assert.equal(r.view.team, i);
      assert(r.view.units.every((u) => u.team === i));
      assert(
        !JSON.stringify(r).match(
          /"seed"|"events"|"routes"|"path"|"grid"|"options"|"nextId"/,
        ),
      );
      assert(r.view.land.every((t) => r.view.chart.includes(t)));
      assert(!r.view.cities.some((c) => c.name === (i ? "Haven" : "Caldera")));
    }
  }
  await b.close();
  await a.getByText("Opponent disconnected").waitFor();
  assert.equal(app.count(), 0);
  const guest = await page(1);
  await a.goto(url + "&duel");
  await a.getByText("Host private match").click();
  await guest.goto(await a.locator("#invite").inputValue());
  await guest.getByText("Join private match").click();
  await guest.getByText("EAST / CORAL").waitFor();
  games[1].op!.contest!.points[1] = 100;
  await submit(a);
  await submit(guest);
  await guest.getByText("Victory", { exact: true }).waitFor();
  await a.getByText("Defeat", { exact: true }).waitFor();
  assert.equal(app.count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "PASS solo turn, private invite, independent Chrome contexts, both builds and moves, fog frames, disconnect, guest victory and cleanup",
  );
} finally {
  await browser.close();
  app.close();
  await rm(root, { recursive: true, force: true });
}
