import assert from "node:assert/strict";
import { chromium, devices, type Page } from "playwright";

const origin = process.argv[2] ?? "https://tidefront.localhost";
// Optional folder for example phone screenshots of each sheet detent.
const shots = process.env.TIDEFRONT_SHOTS;
const browser = await chromium.launch({ channel: "chrome" });

async function swipeSheet(page: Page, dy: number) {
  // A real touch drag on the grab handle, in small steps like a finger.
  // Sample the settled grip, not its location during the folding animation.
  await page.locator("#unitWindow").evaluate(async (sheet) => {
    await Promise.all(sheet.getAnimations().map((a) => a.finished.catch(() => {})));
  });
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

/** Spread of a list of numbers: 0 when they all agree. */
const spread = (values: number[]) => Math.max(...values) - Math.min(...values);

async function checkRail(page: Page) {
  // Quick orders: every button shows an icon over a caption, all on the same
  // two centre lines, icons centred over their captions, nothing cut short.
  const rail = await page.locator("#actionBar").evaluate((bar) => {
    const mid = (box: DOMRect) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
    const buttons = [...bar.querySelectorAll<HTMLButtonElement>("button")].filter((b) => b.offsetWidth);
    return {
      overflow: bar.scrollWidth - bar.clientWidth,
      buttons: buttons.map((button) => {
        const icon = button.querySelector("svg")?.getBoundingClientRect();
        const text = [...button.querySelectorAll("span")].filter(
          (span) => span.offsetWidth && !span.querySelector("span") && span.textContent?.trim(),
        );
        const caption = text.at(-1);
        return {
          label: button.textContent ?? "",
          box: mid(button.getBoundingClientRect()),
          icon: icon && mid(icon),
          caption: caption && mid(caption.getBoundingClientRect()),
          clipped: text.some((span) => span.scrollWidth > span.clientWidth + 1),
        };
      }),
    };
  });
  assert(rail.overflow <= 1, "quick orders clipped");
  assert(rail.buttons.length >= 4, "quick order rail missing");
  for (const b of rail.buttons) {
    assert(b.icon && b.caption, b.label + " lacks an icon or caption");
    assert(!b.clipped, b.label + " caption cut short");
    assert(Math.abs(b.icon.x - b.box.x) < 1 && Math.abs(b.caption.x - b.box.x) < 1, b.label + " off centre");
  }
  assert(spread(rail.buttons.map((b) => b.icon!.y)) < 1, "quick order icons uneven: " + JSON.stringify(rail.buttons.map((b) => [b.label, b.icon!.y, b.box.y])));
  assert(spread(rail.buttons.map((b) => b.caption!.y)) < 1, "quick order captions uneven");
}

async function checkSheetHeader(page: Page) {
  // The name, the chevron and the close X share one centre line, each icon
  // centred in its 44px target.
  const header = await page.evaluate(() => {
    const mid = (box: DOMRect) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
    const named = document.querySelector("#selection .unitOverview > :first-child") ?? document.querySelector("#selection");
    const text = [...named!.childNodes].find((n) => n.nodeType === 3 && n.textContent!.trim())!;
    const range = document.createRange();
    range.selectNodeContents(text);
    return {
      title: mid(range.getBoundingClientRect()).y,
      buttons: ["#sheetExpand", "#sheetDismiss"].map((q) => {
        const button = document.querySelector(q)!;
        return { box: mid(button.getBoundingClientRect()), icon: mid(button.querySelector("svg")!.getBoundingClientRect()) };
      }),
    };
  });
  for (const { box, icon } of header.buttons) {
    assert(Math.abs(box.x - icon.x) < 1 && Math.abs(box.y - icon.y) < 1, "sheet icon off centre in its button");
    assert(Math.abs(icon.y - header.title) < 1.5, `sheet icons not level with the name: ${icon.y} vs ${header.title}`);
  }
}

async function checkIcons(page: Page) {
  // Menu, home and minimap icons sit in the middle of their buttons.
  const offsets = await page.evaluate(() =>
    ["#logo", "#home", "#minimap > button"].map((q) => {
      const button = document.querySelector(q)!.getBoundingClientRect();
      const icon = document.querySelector(q + " svg")!.getBoundingClientRect();
      return [q, Math.abs(button.x + button.width / 2 - icon.x - icon.width / 2), Math.abs(button.y + button.height / 2 - icon.y - icon.height / 2)] as const;
    }),
  );
  for (const [q, dx, dy] of offsets) assert(dx < 1 && dy < 1, q + " icon off centre");
  // No map tag hides under the home and minimap rail.
  const hidden = await page.evaluate(() => {
    const rail = ["#home", "#minimap > button"].map((q) => document.querySelector(q)!.getBoundingClientRect());
    return [...document.querySelectorAll<HTMLElement>("#markers .pin")]
      .filter((pin) => !pin.hidden && pin.offsetWidth)
      .filter((pin) => {
        const tag = pin.getBoundingClientRect();
        return rail.some((r) => tag.right > r.left + 2 && tag.left < r.right - 2 && tag.bottom > r.top + 2 && tag.top < r.bottom - 2);
      })
      .map((pin) => pin.dataset.name ?? pin.textContent);
  });
  assert.deepEqual(hidden, [], "map tags under the rail");
}

async function checkPort(page: Page) {
  // Build options show their full name and cost.
  const cut = await page.locator(".productionItems").evaluate((row) =>
    [...row.querySelectorAll<HTMLElement>("button, button span")]
      .filter((node) => node.offsetWidth && node.scrollWidth > node.clientWidth + 1)
      .map((node) => node.textContent),
  );
  assert.deepEqual(cut, [], "build options cut short");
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
  await checkRail(page);
  await checkSheetHeader(page);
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
  assert(await page.locator("#objective").evaluate(el => el.scrollWidth <= el.clientWidth + 1), "target clipped");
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
  await checkIcons(page);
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
    ["Pixel 5", 360, 740],
    ["iPhone 14 Pro Max", 430, 932],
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
    // Phones get a gentle nudge toward a larger screen; tablets do not.
    const phone = width < 760 || height <= 500;
    assert.equal(await p.locator("#desktopNudge").isVisible(), phone, "desktop nudge");
    if (phone) {
      await p.locator("#desktopNudge").scrollIntoViewIfNeeded();
      await fits("#desktopNudge");
    }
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
    await checkPort(p);
    await checkSheetHeader(p);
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
    // Pressed orders keep the rail level and unclipped.
    await p.locator("#unitAlert").tap();
    assert.equal(await p.locator("#unitAlert").getAttribute("aria-pressed"), "true");
    if ((await detent(p)) === "peek") await checkRail(p);
    await p.locator("#unitAlert").tap();
    await fits("#unitWindow");
    await p.locator("#sheetToggle").tap();
    assert(await p.locator("#actionBar").isHidden());
    assert(await p.locator("#selection").isVisible());
    await p.locator("#sheetToggle").tap();
    assert(await p.locator("#actionBar").isVisible());
    // A swipe down from folded clears the selection.
    await p.locator("#sheetToggle").tap();
    await swipeSheet(p, 48);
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
