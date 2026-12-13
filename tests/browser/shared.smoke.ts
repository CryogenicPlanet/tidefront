import { chromium, type Page } from "playwright";
import type { Reply, View } from "../../src/multiplayer/duel";
import assert from "node:assert/strict";

export async function checkBoard(page: Page, opponent: string) {
  await page.locator("#red").filter({ hasText: opponent }).waitFor();
  await page.locator(".city.blue").first().waitFor();
  await page.locator('.unit.blue[data-name^="Carrier"]').first().waitFor();
  await page.locator("#overview").waitFor();
  assert.match(
    await page.locator("#briefingFog").innerText(),
    /five star ports/,
  );
  assert.equal(await page.locator(".city.red").count(), 0);
  assert.equal(await page.locator("#chart").count(), 0);
  assert(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth === innerWidth &&
        document.documentElement.scrollHeight === innerHeight,
    ),
    "Off-screen labels must not push the page beyond the board",
  );
  // A connected socket and a populated HUD alone did not catch the blank
  // multiplayer chart. Sample actual pixels from the solo WebGL board.
  await page.waitForFunction(() => {
    const board = document.querySelector<HTMLCanvasElement>(
      "body > canvas[data-chart-room]",
    );
    if (!board || !board.getContext("webgl2") || board.width < 400)
      return false;
    const sample = document.createElement("canvas");
    sample.width = 96;
    sample.height = 64;
    const context = sample.getContext("2d")!;
    context.drawImage(board, 0, 0, 96, 64);
    const pixels = context.getImageData(0, 0, 96, 64).data;
    let sea = 0,
      land = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
      if (b > r + 20) sea++;
      if (g > b + 12 && g > r) land++;
    }
    return sea > 2000 && land > 4;
  });
}

export async function buyDestroyer(page: Page, name: string) {
  await page.locator(".city.blue").filter({ hasText: name }).click();
  await page
    .locator("#actions button")
    .filter({ hasText: "Units" })
    .first()
    .click();
  await page
    .locator("#actions button")
    .filter({ hasText: "Destroyer" })
    .first()
    .click();
  await page
    .locator("#actions .productionJob")
    .filter({ hasText: "Destroyer" })
    .waitFor();
}

export async function submit(page: Page) {
  await page.locator("#endEarly").click();
}

export async function turn(page: Page, n: number) {
  await page
    .locator("#phase")
    .filter({ hasText: "Turn " + n })
    .waitFor();
  await page.locator("#go:enabled").waitFor();
}

if (import.meta.main) {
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
    const views = new Map<Page, View>();
    const errors: string[] = [];
    for (const page of pages) {
      page.setDefaultTimeout(20000);
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("websocket", (ws) => {
        ws.on("framereceived", (frame) => {
          const message: Reply = JSON.parse(String(frame.payload));
          if (message.type === "state") views.set(page, message.view);
        });
        if (!ws.url().startsWith("wss://")) errors.push("Insecure socket");
      });
    }
    await host.goto(url);
    await host.getByText("Play with a friend (beta)", { exact: true }).click();
    await host.locator("#playerName").fill("Emerald");
    await host.getByRole("button", { name: "Advanced settings" }).click();
    await host.getByRole("radio", { name: /Large/ }).check();
    await host.getByRole("combobox", { name: "Ports" }).click();
    await host.getByRole("option", { name: "27", exact: true }).click();
    await host.getByRole("button", { name: "Advanced settings" }).click();
    await host.getByText("Host private match").click();
    const invite = await host.locator("#invite").inputValue();
    assert.equal(new URL(invite).origin, new URL(url).origin);
    assert.match(new URL(invite).hash, /^#[a-f0-9]{32}$/);
    await host
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"]);
    await host.getByText("Copy invite").click();
    await host.getByText(/Link copied/).waitFor();
    assert.equal(
      await host.evaluate(() => navigator.clipboard.readText()),
      invite,
    );
    await guest.goto(invite);
    await guest.locator("#playerName").fill("Topaz");
    await guest.getByText("Join private match").click();
    await checkBoard(host, "Topaz");
    await checkBoard(guest, "Emerald");
    assert(pages.every((page) => views.get(page)?.width === 121));
    for (const p of pages) {
      await p.locator("#logo").click();
      assert(await p.locator("#gameMenu").isVisible());
      assert.equal(await p.locator("#live,#newMap").count(), 0);
      assert(await p.locator("#missions").isHidden());
      await p.keyboard.press("Escape");
    }
    const carrier = (page: Page) =>
      page.locator('.unit.blue[data-name^="Carrier"]').first();
    async function openFleet(page: Page) {
      await carrier(page).click();
      const more = page.getByRole("button", { name: "More orders" });
      if (await more.isVisible()) await more.click();
    }
    for (const page of pages) {
      const capital = views.get(page)?.cities.find((c) => c.own && c.capital);
      assert(capital);
      await buyDestroyer(page, capital.name);
      await page.keyboard.press("Escape");
      await openFleet(page);
      await page
        .locator("#actions button")
        .filter({ hasText: "Form fleet" })
        .click();
      await page
        .locator("[data-fleet-link]")
        .first()
        .waitFor({ state: "attached" });
    }
    for (let round = 1; round <= 3; round++) {
      if (round === 2) {
        for (const page of pages) {
          const v = views.get(page)!;
          assert(v.units.some((u) => u.own?.leader != null));
          assert(v.cash < 32);
          await openFleet(page);
          await page.locator("#fleetEmissionMode").click();
          await page
            .locator('#fleetEmissionModeMenu [data-value="quiet"]')
            .click();
        }
      }
      if (round === 3) {
        for (const page of pages) {
          assert.equal(
            views.get(page)!.units.find((u) => u.own && u.kind === "carrier")
              ?.own?.signal?.radar,
            0,
          );
          await openFleet(page);
          await page.getByRole("button", { name: "Stats", exact: true }).click();
          await page
            .locator(".signalReadout")
            .filter({ hasText: "Contact 3 hexes" })
            .waitFor();
        }
      }
      const first = pages[round % 2],
        second = pages[1 - (round % 2)];
      await submit(first);
      await first
        .locator("#peerStatus")
        .filter({ hasText: /waiting/i })
        .waitFor();
      assert.equal(views.get(second)!.round, round - 1);
      await submit(second);
      for (const page of pages) await turn(page, round + 1);
    }
    await guest.close();
    await host
      .locator("#peerStatus")
      .filter({ hasText: /left|disconnected/i })
      .waitFor();
    host.once("dialog", (d) => d.accept());
    await host.locator("#logo").click();
    await host.locator("#backToMenu").click();
    await host.locator("#lobbyTitle").waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "PASS HTTPS invite copy, names, two WebGL boards, purchases, fleet link, EMCON, three simultaneous turns and disconnect",
    );
  } finally {
    await browser.close();
  }
}
