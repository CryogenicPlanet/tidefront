import assert from "node:assert/strict";
import { chromium, devices, type Page } from "playwright";

const origin = process.argv[2] ?? "https://tidefront.localhost";
// Optional folder for example phone screenshots of each sheet detent.
const shots = process.env.TIDEFRONT_SHOTS;
const browser = await chromium.launch({ channel: "chrome" });

async function swipeSheet(page: Page, dy: number) {
  // A real touch drag on the grab handle, in small steps like a finger.
  const handle = await page.locator("#sheetToggle").boundingBox();
  assert(handle, "sheet handle missing");
  const session = await page.context().newCDPSession(page);
  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;
  const point = (offset: number) => [{ id: 0, x, y: y + offset }];
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(0) });
  for (let i = 1; i <= 8; i++)
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point((dy * i) / 8) });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await session.detach();
  await page.waitForTimeout(320);
}

const detent = (page: Page) =>
  page.locator("#unitWindow").getAttribute("data-sheet");

async function checkSheet(page: Page, name: string, height: number) {
  // Selections open at peek: one row of orders and most of the board clear.
  const sheet = page.locator("#unitWindow");
  assert.equal(await detent(page), "peek");
  const peek = await sheet.boundingBox();
  assert(peek && peek.height <= Math.max(190, height * 0.3), "peek sheet too tall: " + peek?.height);
  assert(await page.locator("#actions button").first().isVisible());
  const expand = page.locator("#sheetExpand");
  assert.equal(await expand.getAttribute("aria-label"), "Show all orders");
  if (shots) await page.screenshot({ path: `${shots}/${name}-peek.png` });
  const stats = page.locator("#unitWindow .cmd-details");
  await stats.tap();
  assert.equal(await detent(page), "full");
  assert.equal(await stats.getAttribute("aria-expanded"), "true");
  await stats.tap();
  await expand.tap();
  await page.waitForTimeout(300);
  // Tap alternative to the swipe.
  await expand.tap();
  assert.equal(await detent(page), "full");
  assert.equal(await expand.getAttribute("aria-expanded"), "true");
  await page.waitForTimeout(300);
  if (shots) await page.screenshot({ path: `${shots}/${name}-full.png` });
  await swipeSheet(page, 140);
  assert.equal(await detent(page), "peek");
  await swipeSheet(page, -140);
  assert.equal(await detent(page), "full");
  await swipeSheet(page, 140);
  await swipeSheet(page, 120);
  assert.equal(await detent(page), "folded");
  assert(await page.locator("#actionBar").isHidden());
  assert.equal(await page.locator("#sheetToggle").getAttribute("aria-expanded"), "false");
  if (shots) await page.screenshot({ path: `${shots}/${name}-folded.png` });
  // Keyboard: arrows on the handle move between detents.
  await page.locator("#sheetToggle").focus();
  await page.keyboard.press("ArrowUp");
  assert.equal(await detent(page), "peek");
}

async function checkHud(page: Page, width: number) {
  // Score: one row of equal-height parts, with the real win target.
  const parts = await Promise.all(
    ["#logo", ".goal", "#blue", "#objective", "#red", "#cash"].map((q) =>
      page.locator("#root > header " + q).first().boundingBox(),
    ),
  );
  for (const box of parts) {
    assert(box, "score part missing");
    assert(box.height <= 46, "score row wraps: " + box.height);
    assert(Math.abs(box.y + box.height / 2 - (parts[0]!.y + parts[0]!.height / 2)) < 3, "score row uneven");
  }
  const [blue, red] = [parts[2]!, parts[4]!];
  assert(blue.x + blue.width <= parts[3]!.x + 1 && parts[3]!.x + parts[3]!.width <= red.x + 1, "score sides overlap the target");
  assert.match((await page.locator("#objective").getAttribute("data-short")) ?? "", /^100 VP$/);
  // No standing coaching strip on phones while a unit waits for orders.
  assert.equal(await page.locator("#message").textContent(), "");
  // Ship tags hug their names and stay on screen.
  const tags = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("#markers .pin.unit.named")]
      .filter((pin) => !pin.hidden)
      .map((pin) => {
        const style = getComputedStyle(pin, "::before");
        const ctx = document.createElement("canvas").getContext("2d")!;
        ctx.font = style.font;
        const rect = pin.getBoundingClientRect();
        return {
          name: pin.dataset.name ?? "",
          slack: rect.width - ctx.measureText(pin.dataset.name ?? "").width,
          left: rect.left,
          right: rect.right,
        };
      }),
  );
  assert(tags.length > 0, "no ship tags");
  for (const tag of tags) {
    assert(tag.slack > 10 && tag.slack < 22, tag.name + " tag is not centred: " + tag.slack);
    if (tag.right > 0 && tag.left < width)
      assert(tag.left >= 0 && tag.right <= width, tag.name + " tag clipped at the edge");
  }
  // Turn bar: one line, everything centred on the same axis.
  const bar = await Promise.all(
    ["#phase", "#go", "#endEarly"].map((q) => page.locator(q).boundingBox()),
  );
  for (const box of bar) {
    assert(box, "turn bar part missing");
    assert(Math.abs(box.y + box.height / 2 - (bar[1]!.y + bar[1]!.height / 2)) < 3, "turn bar uneven");
  }
  assert(bar[2]!.height <= 44, "End turn wraps");
  assert.match((await page.locator("#go .goMain").textContent()) ?? "", /\S/);
}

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
    if (shots) await p.screenshot({ path: `${shots}/${device.replaceAll(" ", "-")}-port.png` });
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
    await fits("#root > header");
    await fits("#root > footer");
    await checkHud(p, width);
    await checkSheet(p, device.replaceAll(" ", "-"), height);
    await fits("#unitWindow");
    await p.locator("#sheetToggle").tap();
    assert(await p.locator("#actionBar").isHidden());
    assert(await p.locator("#selection").isVisible());
    await p.locator("#sheetToggle").tap();
    assert(await p.locator("#actionBar").isVisible());
    // A swipe down from folded clears the selection.
    await p.locator("#sheetToggle").tap();
    await swipeSheet(p, 90);
    await p.locator("#unitWindow").waitFor({ state: "hidden" });
    await p.locator("#go").tap();
    await p.locator("#selection .unitOverview").waitFor();
    assert.equal(await detent(p), "peek");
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
    await p.locator('#unitWindow[data-sheet="folded"]').waitFor({state:"attached"});
    await p.locator('#unitWindow[data-sheet="peek"]').waitFor({state:"attached"});
    await checkGestures(p);
    assert.deepEqual(errors, []);
    assert.deepEqual(sockets, []);
    await p.close();
    console.log("PASS", device, width, height);
  }
} finally {
  await browser.close();
}
