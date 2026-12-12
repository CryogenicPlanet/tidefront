import { chromium } from "playwright";
import type { Reply } from "../../src/multiplayer/duel";
import assert from "node:assert/strict";

const url = process.argv[2];
assert(
  url && new URL(url).protocol === "https:",
  "Pass an HTTPS deployment URL",
);
const browser = await chromium.launch({ channel: "chrome" });
try {
  const host = await browser.newPage(),
    guest = await browser.newPage();
  const pages = [host, guest];
  const capitals = new Map<typeof host, string>();
  const errors: string[] = [];
  for (const page of pages) {
    page.setDefaultTimeout(15000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("websocket", (ws) => {
      ws.on("framereceived", (frame) => {
        const message: Reply = JSON.parse(String(frame.payload));
        if (message.type === "state") {
          const capital = message.view.cities.find((c) => c.own && c.capital);
          if (capital) capitals.set(page, capital.name);
        }
      });
      if (!ws.url().startsWith("wss://")) errors.push("Insecure socket");
    });
  }
  await host.goto(url);
  await host.getByText("Host private match").click();
  const invite = await host.locator("#invite").inputValue();
  assert.equal(new URL(invite).origin, new URL(url).origin);
  assert.match(new URL(invite).hash, /^#[a-f0-9]{32}$/);
  await host.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await host.getByText("Copy invite").click();
  await host.getByText(/Link copied/).waitFor();
  assert.equal(
    await host.evaluate(() => navigator.clipboard.readText()),
    invite,
  );
  await guest.goto(invite);
  await guest.getByText("Join private match").click();
  await host.getByText("WEST / BLUE").waitFor();
  await guest.getByText("EAST / CORAL").waitFor();
  for (const page of pages) {
    const name = capitals.get(page);
    assert(name);
    await page.locator("#fleet").getByText(name, { exact: true }).click();
    await page
      .locator("#details button")
      .filter({ hasText: "Build destroyer" })
      .click();
  }
  for (const page of pages) {
    await page
      .locator("#fleet")
      .getByText("carrier 1", { exact: true })
      .click();
    await page.getByText("Form fleet", { exact: true }).click();
    await page.locator("#orders").getByText(/link/).first().waitFor();
  }
  for (let round = 1; round <= 3; round++) {
    if (round === 2) {
      for (const page of pages)
        await page.getByText("Fleet radar off", { exact: true }).click();
    }
    if (round === 3) {
      for (const page of pages) {
        await page.getByText("Fleet radar on", { exact: true }).waitFor();
        await page
          .locator("#details")
          .getByText(/Ship contact 3 hexes/)
          .waitFor();
      }
    }
    await pages[round % 2].locator("#submit button").click();
    await pages[1 - (round % 2)].getByText("Opponent ready").waitFor();
    await pages[1 - (round % 2)].locator("#submit button").click();
    for (const page of pages)
      await page
        .locator("#turn")
        .filter({ hasText: "Turn " + (round + 1) })
        .waitFor();
  }
  await guest.close();
  await host.getByText("Opponent disconnected").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS HTTPS invite copy, two independent seats, purchases, fleet link, EMCON, three simultaneous turns and disconnect",
  );
} finally {
  await browser.close();
}
