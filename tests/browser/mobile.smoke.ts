import assert from "node:assert/strict";
import { chromium, devices, type Page } from "playwright";

const origin = process.argv[2] ?? "https://tidefront.localhost";
const browser = await chromium.launch({ channel: "chrome" });

async function checkGestures(page: Page) {
  // Drive real multi-pointer input and verify the tutorial observes the
  // camera changes. A pinch must never select the ship underneath it.
  await page.goto(origin);
  await page.getByText("Tutorial", { exact: true }).tap();
  const step = (title: string) =>
    page.locator("#training h2", { hasText: title }).waitFor();
  await step("Look around");
  const session = await page.context().newCDPSession(page);
  const { width, height } = page.viewportSize()!;
  const x = width / 2;
  const y = height * 0.55;
  const touch = (
    type: "touchStart" | "touchMove" | "touchEnd",
    ...offsets: number[]
  ) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: offsets.map((dx, id) => ({ id, x: x + dx, y })),
    });
  await touch("touchStart", 0);
  await touch("touchMove", -45);
  await touch("touchEnd");
  await step("Change your view");
  await touch("touchStart", -20, 20);
  await touch("touchMove", -45, 45);
  await touch("touchEnd");
  await step("Find your ship again");
  assert(await page.locator("#unitWindow").isHidden());
  await session.detach();
}

try {
  for (const [device, width, height] of [
    ["iPhone 13", 390, 844],
    ["Pixel 7", 844, 390],
    ["iPhone SE", 320, 568],
    ["iPad Pro 11 landscape", 1194, 834],
  ] as const) {
    const p = await browser.newPage({
      ...devices[device],
      viewport: { width, height },
    });
    p.setDefaultTimeout(10000);
    const errors: string[] = [];
    const sockets: string[] = [];
    p.on("pageerror", (error) => errors.push(error.message));
    p.on("websocket", (ws) => sockets.push(ws.url()));
    const fits = async (selector: string) => {
      const item = p.locator(selector);
      const rect = await item.boundingBox();
      assert(
        rect &&
          rect.x >= 0 &&
          rect.y >= 0 &&
          rect.x + rect.width <= width + 1 &&
          rect.y + rect.height <= height + 1,
        selector + " outside screen",
      );
      assert(
        await item.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        selector + " overflows horizontally",
      );
    };
    await p.goto(origin);
    await p.getByRole("button", { name: "How to play" }).tap();
    await p.getByRole("button", { name: /Browse the glossary/ }).tap();
    await p.locator("#glossary summary").first().tap();
    await p.getByText("Opening orders", { exact: true }).waitFor();
    assert(
      await p.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    );
    await p.getByRole("button", { name: "Back to menu" }).tap();
    await p.goto(new URL("/#" + "a".repeat(32), origin).href);
    await p.getByRole("heading", { name: "You’ve been invited" }).waitFor();
    await p.getByRole("button", { name: "Join private match" }).waitFor();
    assert.deepEqual(sockets, []);
    await p.goto(origin);
    await p.getByText("Play solo", { exact: true }).tap();
    await p.getByRole("button", { name: "Start game" }).tap();
    await p.locator("#briefing:popover-open").waitFor();
    await fits("#briefing");
    await p.getByText("Start planning", { exact: true }).tap();
    await fits("#root > header");
    await fits("#go");
    await p.locator(".pin.city.blue").first().tap();
    await fits("#unitWindow");
    await p
      .locator(".productionItems button", { hasText: "Destroyer" })
      .first()
      .tap();
    await p.locator(".productionJob").first().waitFor();
    await p.locator("#sheetDismiss").tap();
    await p.locator("#unitWindow").waitFor({ state: "hidden" });
    await p.locator("#go").tap();
    await p.locator("#selection .unitOverview").waitFor();
    await fits("#unitWindow");
    await p.locator("#sheetToggle").tap();
    assert(await p.locator("#selection").isHidden());
    await p.locator("#sheetToggle").tap();
    assert(await p.locator("#selection").isVisible());
    await p.locator("#logo").tap();
    await fits("#gameMenu");
    for (const [id, value] of [
      ["renderLimit", "1080"],
      ["battleCamera", "follow"],
      ["battleSpeed", "slow"],
    ]) {
      const select = p.locator("#" + id);
      await select.scrollIntoViewIfNeeded();
      await fits("#" + id);
      await select.selectOption(value);
      assert.equal(await select.inputValue(), value);
    }
    await p.locator("#gameMenu").getByText("Full rules").tap();
    await fits("#rules");
    await p.locator("#rules button").first().tap();
    await p.locator("#endEarly").tap();
    await p.locator("#phase", { hasText: "Resolving" }).waitFor();
    await checkGestures(p);
    assert.deepEqual(errors, []);
    assert.deepEqual(sockets, []);
    await p.close();
    console.log("PASS", device, width, height);
  }
} finally {
  await browser.close();
}
