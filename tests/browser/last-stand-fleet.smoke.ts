import { chromium, devices } from "playwright";
import assert from "node:assert/strict";

const url = new URL(
  "/?mission=domination&format=survival&starts=varied&size=compact&ports=13&seed=42&trials=1&rail=standard",
  process.env.TIDEFRONT_URL ?? "https://tidefront.localhost",
);
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--mute-audio"],
});
try {
  await Promise.all(
    [{ viewport: { width: 1440, height: 900 } }, devices["iPhone 13"]].map(
      async (config) => {
        const page = await browser.newPage(config);
        page.setDefaultTimeout(12000);
        const errors: string[] = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.route("**/api/playtest**", (route) =>
          route.fulfill({ status: 204 }),
        );
        page.on("pageerror", console.error);
        await page.goto(url.href);
        await page.locator("#briefing:popover-open").waitFor();
        await page.getByText("Start planning", { exact: true }).click();
        const select = async (kind: string) =>
          page
            .locator('.unit.blue[data-name^="' + kind + '"]')
            .first()
            .click();
        const action = (name: string) =>
          page.locator("#hangar button").filter({ hasText: name }).first();
        const objective = page.locator("#objective");
        await objective.getByText("0:00", { exact: true }).waitFor();
        await select("Mobile AA");
        await page.locator("[data-sam-cover]").waitFor({ state: "attached" });
        const phone = config.viewport.width < 600;
        const deck = page.locator("#hangar");
        async function openDeck() {
          if (phone && !(await deck.isVisible()))
            await page.locator("#planesButton").click();
          await deck.waitFor();
        }
        await page.locator(".city.blue").first().click();
        await page
          .locator(".productionTabs")
          .getByRole("button", { name: "Air", exact: true })
          .click();
        const buy = page
          .locator(".productionItems button")
          .filter({ hasText: "ASW drone" });
        assert.match(await buy.innerText(), /8/);
        const gold = async () =>
          Number(
            (await page.locator("#cash").textContent())?.match(/\d+/)?.[0],
          );
        const balance = await gold();
        const cancel = page
          .locator(".productionItems button")
          .filter({ hasText: "Cancel drone" });
        await buy.click();
        await cancel.waitFor();
        assert.equal(await gold(), balance - 8);
        await cancel.click();
        await buy.waitFor();
        assert.equal(await gold(), balance);
        await buy.click();
        await openDeck();
        assert.equal(await gold(), balance - 8);
        await action("Cancel purchase").click();
        assert.equal(await gold(), balance);
        if (phone) await page.locator("#sheetBack").click();
        await buy.click();
        await cancel.waitFor();
        assert.equal(await gold(), balance - 8);
        await select("Cruiser");
        await openDeck();
        assert.doesNotMatch(await deck.innerText(), /Buy|Refit/i);
        assert.equal(
          await page
            .locator("#actions button")
            .filter({ hasText: "ASW" })
            .count(),
          0,
        );
        if (process.env.SHOTS)
          await page.screenshot({
            path: "/tmp/deck-" + config.viewport.width + ".jpg",
          });
        await action("Buoy").click();
        await page.locator("[data-drone-range]").waitFor({ state: "attached" });
        await select("Cruiser");
        await page.keyboard.press("Shift+Enter");
        await page
          .locator("[data-buoy-fix]")
          .waitFor({ state: "attached", timeout: 30000 });
        await objective
          .getByText("0:10", { exact: true })
          .waitFor({ timeout: 30000 });
        if (phone && (await page.locator("#sheetDismiss").isVisible()))
          await page.locator("#sheetDismiss").tap();
        const point = await (
          await page.waitForFunction(() => {
            const circle = document.querySelector("[data-drone] circle");
            if (!circle) return null;
            const box = circle.getBoundingClientRect();
            const x = box.x + box.width / 2,
              y = box.y + box.height / 2;
            return document.elementFromPoint(x, y)?.closest("[data-drone]")
              ? { x, y }
              : null;
          })
        ).jsonValue();
        assert(point);
        const { x, y } = point;
        if (phone) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
        await page
          .locator("#selection")
          .getByText("ASW drone 1", { exact: false })
          .first()
          .waitFor({ state: "attached" });
        await action("Recall").waitFor();

        await action("Attack").click();
        await page.locator("[data-drone-range]").waitFor({ state: "attached" });
        await page.keyboard.press("Escape");
        await page.locator(".city.blue").first().click();
        await openDeck();
        assert.match(await deck.innerText(), /1\s*\/\s*4/);
        await deck
          .locator(".droneRow button")
          .filter({ hasText: "Transfer" })
          .first()
          .click();
        await deck
          .getByRole("button", { name: /Cruiser/ })
          .first()
          .click();
        assert.match(await deck.innerText(), /transfer/i);
        assert.deepEqual(errors, []);
        console.log(
          "PASS Last Stand launch, buoy, hover and attack overlay",
          config.viewport.width,
        );
        await page.close();
      },
    ),
  );
} finally {
  await browser.close();
}
