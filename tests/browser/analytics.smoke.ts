// Plays the built client as the production origin. Chrome resolves Tidefront to a
// local server and no other name, so nothing reaches PostHog or the live game.
//   bun tests/browser/analytics.smoke.ts
import { chromium, type BrowserContext, type Page } from "playwright";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { WebSocket } from "ws";
import { openDuel } from "../../src/multiplayer/duel-server";
import { generate } from "../../src/multiplayer/room-core";

const site = "https://tidefront.slop.cryo.wtf";
// A watching dev server holds Vite's project lock. In that case build a copy of
// the checkout and pass its output folder here.
const prebuilt = process.env.TIDEFRONT_DIST;
const root = prebuilt
  ? resolve(prebuilt)
  : await mkdtemp(resolve(tmpdir(), "tide-analytics-"));
if (!prebuilt) {
  const build = Bun.spawnSync(
    ["bun", "run", "vite", "build", "--mode", "duel", "--outDir", root],
    {
      stdout: "ignore",
      stderr: "inherit",
    },
  );
  assert(build.success);
}

type Sent = {
  event: string;
  distinct_id: string;
  properties: Record<string, unknown>;
};
// The host starts at the winning score, so the first resolved turn decides it.
const rooms = openDuel({
  root,
  create: (map) => {
    const g = generate(map);
    g.op.contest.points[0] = 100;
    return g;
  },
});
await new Promise<void>((done) => rooms.http.listen(0, "127.0.0.1", done));
const address = rooms.http.address();
assert(address && typeof address !== "string");
const roomHost = "127.0.0.1:" + address.port;

// Playwright cannot intercept requests sent while a page unloads, and those
// carry every exit. Receive them over a real connection instead.
const keys = await mkdtemp(resolve(tmpdir(), "tide-analytics-key-"));
const made = Bun.spawnSync(
  [
    "openssl req -x509 -newkey rsa:2048 -nodes -days 1",
    `-subj /CN=${new URL(site).hostname} -keyout key.pem -out cert.pem`,
  ]
    .join(" ")
    .split(" "),
  { cwd: keys, stdout: "ignore", stderr: "ignore" },
);
assert(made.success);
const sent: Sent[] = [];
const raw: string[] = [];
const receiver = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  tls: {
    key: Bun.file(resolve(keys, "key.pem")),
    cert: Bun.file(resolve(keys, "cert.pem")),
  },
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "GET") {
      const path = resolve(
        root,
        "." + (url.pathname === "/" ? "/index.html" : url.pathname),
      );
      if (!path.startsWith(root + "/"))
        return new Response(null, { status: 403 });
      const file = Bun.file(path);
      return (await file.exists())
        ? new Response(file)
        : new Response(null, { status: 404 });
    }
    assert.equal(url.pathname + url.search, "/api/analytics");
    assert.equal(request.headers.get("origin"), site);
    assert.equal(request.headers.get("referer"), null);
    assert.equal(request.headers.get("cookie"), null);
    assert.match(request.headers.get("content-type") ?? "", /^text\/plain/i);
    const body = await request.text();
    assert.equal(request.method, "POST", "Reports must not need a preflight");
    raw.push(JSON.stringify([...request.headers]) + body);
    const report = JSON.parse(body);
    assert.deepEqual(Object.keys(report).sort(), [
      "distinct_id",
      "input",
      "payload",
      "uuid",
      "visit_id",
    ]);
    sent.push({ ...report.payload, distinct_id: report.distinct_id });
    // An outage must not matter to the game, so fail every report.
    return new Response(null, { status: 503 });
  },
});
async function wait(
  event: string,
  count = 1,
  where: (sent: Sent) => boolean = () => true,
) {
  const deadline = Date.now() + 15_000;
  const matching = () => sent.filter((e) => e.event === event && where(e));
  while (matching().length < count) {
    assert(
      Date.now() < deadline,
      `No ${event} #${count}. Saw ${sent.map((e) => e.event).join(", ")}`,
    );
    await Bun.sleep(50);
  }
  return matching()[count - 1].properties;
}

const browser = await chromium.launch({
  channel: "chrome",
  args: [
    // Automated browsers are never counted. Look like an ordinary one here.
    "--disable-blink-features=AutomationControlled",
    // A public page may not call a loopback address unless this check is off.
    "--disable-features=LocalNetworkAccessChecks",
    `--host-resolver-rules=MAP ${new URL(site).host}:443 127.0.0.1:${receiver.port}, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`,
  ],
});

async function player(setup?: (context: BrowserContext) => Promise<unknown>) {
  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    ignoreHTTPSErrors: true,
  });
  await setup?.(context);
  await context.routeWebSocket(/\/domination$/, (client) => {
    const server = new WebSocket("ws://" + roomHost + "/domination", {
      origin: "http://" + roomHost,
    });
    const queue: string[] = [];
    client.onMessage((message) => {
      if (server.readyState === WebSocket.OPEN) server.send(message);
      else queue.push(String(message));
    });
    client.onClose(() => server.close());
    server.on("open", () => queue.forEach((message) => server.send(message)));
    server.on("message", (data) =>
      client.send(Buffer.isBuffer(data) ? data.toString("utf8") : ""),
    );
    server.on("close", () => void client.close());
    server.on("error", () => {});
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return { context, page, errors };
}
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function startSolo(page: Page) {
  await page.getByText("Play solo", { exact: true }).click();
  await button(page, "Start game").click();
  await page.locator("#briefing:popover-open").waitFor();
  await button(page, "Start planning").click();
}
async function endTurn(page: Page) {
  await page.locator("#endEarly").click();
}

try {
  {
    const { page, context, errors } = await player();
    await page.goto(site + "/");
    assert.equal((await wait("visit_started")).returning, false);

    await page.getByText("Tutorial", { exact: true }).click();
    assert.deepEqual(
      (({ lesson, entry }) => ({ lesson, entry }))(
        await wait("tutorial_lesson_started"),
      ),
      { lesson: 1, entry: "lobby" },
    );
    assert.equal((await wait("tutorial_step_reached")).step, "look_around");
    await page.locator("#go").click();
    assert.equal((await wait("tutorial_step_completed")).step, "look_around");
    assert.equal((await wait("tutorial_step_reached", 2)).step, "zoom");
    await page.locator("#training footer").getByText("Restart").click();
    const restarted = await wait("tutorial_lesson_left");
    assert.equal(restarted.exit, "restart");
    assert.equal(restarted.step, "zoom");
    assert.equal((await wait("tutorial_lesson_started", 2)).entry, "restart");
    await page.locator("#training").getByText("Skip →").click();
    assert.equal((await wait("tutorial_lesson_left", 2)).exit, "skip");
    const second = await wait("tutorial_lesson_started", 3);
    assert.equal(second.entry, "skip");
    assert.equal(second.lesson, 2);
    await page.locator("#training").getByText("Exit").click();
    assert.equal((await wait("tutorial_lesson_left", 3)).exit, "menu");

    await startSolo(page);
    const started = await wait("match_started");
    assert.equal(started.entry, "lobby");
    assert.equal(started.mode, "domination");
    assert.equal(started.difficulty, "standard");
    assert.equal(started.map_size, "compact");
    // Reports fail throughout, and the turn still plays out.
    await endTurn(page);
    assert.equal((await wait("match_progressed")).turn, 1);
    await page.locator("#logo").click();
    await page.locator("#reset").click();
    const left = await wait("match_left");
    assert.equal(left.exit, "restart");
    assert.equal(left.turns, 1);
    assert.equal(left.match_id, started.match_id);
    const retried = await wait("match_started", 2);
    assert.equal(retried.entry, "restart");
    assert.notEqual(retried.match_id, started.match_id);
    if (process.env.SHOTS) {
      await page.locator("#logo").click();
      await page.locator("#shareStats").scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(process.env.SHOTS, "menu.png") });
      await page.keyboard.press("Escape");
    }

    assert.equal(sent.filter((e) => e.event === "visit_started").length, 1);
    assert.equal(new Set(sent.map((e) => e.distinct_id)).size, 1);
    for (const leak of ["tidefront.slop.cryo.wtf/", "mission=", "seed="])
      assert(!raw.some((text) => text.includes(leak)), leak);

    // Opting out takes effect at once and forgets the player.
    await page.locator("#logo").click();
    await page.locator("#shareStats").uncheck();
    const before = sent.length;
    await page.goto(site + "/");
    await page.getByText("Play solo", { exact: true }).waitFor();
    await Bun.sleep(300);
    assert.equal(sent.length, before);
    assert.deepEqual(
      await page.evaluate(() =>
        Object.keys(localStorage).filter((k) => k.includes("analytics")),
      ),
      ["tidefront.analytics"],
    );
    assert.deepEqual(errors, []);
    await context.close();
    console.log("solo, tutorial and opt-out", before, "events");
  }

  {
    const before = sent.length;
    const { page, context } = await player((context) =>
      context.addInitScript(() =>
        Object.defineProperty(navigator, "globalPrivacyControl", {
          value: true,
        }),
      ),
    );
    await page.goto(site + "/");
    await startSolo(page);
    await endTurn(page);
    await Bun.sleep(300);
    assert.equal(sent.length, before);
    await context.close();
    console.log("Global Privacy Control sends nothing");
  }

  {
    const host = await player();
    const guest = await player();
    await host.page.goto(site + "/");
    await host.page.getByText("Play with a friend (beta)").click();
    await host.page.locator("#playerName").fill("SecretHost");
    await button(host.page, "Host private match").click();
    const invite = await host.page.locator("#invite").inputValue();
    const code = new URL(invite).hash.slice(1);
    assert.match(code, /^[0-9a-f]{32}$/);
    await guest.page.goto(invite);
    await guest.page.locator("#playerName").fill("SecretGuest");
    await button(guest.page, "Join private match").click();
    const from = (seat: string) => (e: Sent) => e.properties.seat === seat;
    const west = await wait("match_started", 1, from("host"));
    const east = await wait("match_started", 1, from("guest"));
    assert.equal(west.match_id, east.match_id);
    assert.deepEqual([west.seat, east.seat], ["host", "guest"]);
    assert.equal(west.difficulty, "human");

    await host.page.reload();
    assert.equal((await wait("match_resumed")).match_id, west.match_id);
    for (const { page } of [host, guest]) {
      const ready = button(page, "Start planning");
      await ready.click({ timeout: 2000 }).catch(() => {});
      await endTurn(page);
    }
    assert.equal(
      (await wait("match_finished", 1, from("host"))).outcome,
      "win",
    );
    assert.equal(
      (await wait("match_finished", 1, from("guest"))).outcome,
      "loss",
    );
    assert.equal(
      sent.filter(
        (e) =>
          e.event === "match_started" &&
          e.properties.match_id === west.match_id,
      ).length,
      2,
    );
    const token = await host.page.evaluate(
      (key) => localStorage.getItem(key),
      "tidefront.seat." + code,
    );
    assert(token);
    for (const secret of [code, token, "SecretHost", "SecretGuest"])
      assert(!raw.some((text) => text.includes(secret)));
    assert.deepEqual([...host.errors, ...guest.errors], []);
    console.log("private match counted once from two seats");
  }
} finally {
  await browser.close();
  rooms.close();
  await receiver.stop(true);
  await rm(keys, { recursive: true, force: true });
  if (!prebuilt) await rm(root, { recursive: true, force: true });
}
