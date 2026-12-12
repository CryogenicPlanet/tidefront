import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  const action = (text: string) =>
    page.locator("#actions button").filter({ hasText: text }).first();
  for (const width of [1440, 1280, 1024, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(
      "https://tidefront.localhost/islands.html?mission=domination",
    );
    const layout = async (state: string) => {
      const boxes = await page.evaluate(() => {
        const box = (q: string) => {
          const el = document.querySelector(q)!;
          const { x, y, width, height } = el.getBoundingClientRect();
          return { x, y, width, height };
        };
        return {
          // The turn card and the action bar's bottom edge never move.
          fixed: ["#phase", "#go"].map(box),
          barBottom: Math.round(
            document.querySelector("#actionBar")!.getBoundingClientRect()
              .bottom,
          ),
          buttons: Array.from(
            document.querySelectorAll(
              "#actions > button,.productionItems button",
            ),
            (el) => {
              const { y, height } = el.getBoundingClientRect();
              return { y, height };
            },
          ),
          overflow: Array.from(
            document.querySelectorAll(
              ".unitOverview,#actions,.unitReadout",
            ),
            (el) => el.scrollHeight - el.clientHeight,
          ),
        };
      });
      assert.ok(
        boxes.overflow.every((n) => n === 0),
        state + JSON.stringify(boxes),
      );
      // Every action shares one baseline, at unit (44) or build (56) height.
      assert.ok(
        new Set(boxes.buttons.map((b) => Math.round(b.y + b.height))).size <=
          1 && boxes.buttons.every((b) => [44, 56].includes(b.height)),
        state + JSON.stringify(boxes.buttons),
      );
      await page.screenshot({
        clip: { x: 0, y: 600, width, height: 200 },
        path: `/tmp/tf-dock-${width}-${state}.png`,
      });
      return [boxes.fixed, boxes.barBottom];
    };
    await page.locator(".city.blue").first().click();
    const anchor = await layout("city");
    await page.keyboard.press("Escape");
    // Idle hides the action bar; the turn card must still hold still.
    assert.deepEqual((await layout("idle"))[0], anchor[0]);
    for (const name of [
      "Destroyer",
      "Submarine",
      "Carrier",
      "Tank",
      "Cruiser",
    ]) {
      await page.keyboard.press("Escape");
      await page
        .locator('.unit.blue[data-name="' + name + '"]')
        .first()
        .click();
      assert.deepEqual(await layout(name), anchor);
    }
    await page.locator(".city").filter({ hasText: "Reef" }).first().click();
    await action("Edit order").waitFor();
    assert.deepEqual(await layout("queued"), anchor);
    await action("Edit order").click();
    assert.deepEqual(await layout("editing"), anchor);
    await page.locator(".city.blue").first().click();
    let dock: { width: number; height: number } | undefined;
    for (const tab of [
      "Units",
      "Buildings",
      "Defense",
      "Industry",
      "Factory",
      "Buildings",
    ]) {
      await action(tab).click();
      const size = await page.locator("#actionBar").evaluate((e) => ({
        width: e.clientWidth,
        height: e.getBoundingClientRect().height,
        tabHeights: Array.from(
          e.querySelectorAll(".productionTabs button"),
          (el) => el.getBoundingClientRect().height,
        ),
        actionHeights: Array.from(
          e.querySelectorAll(".productionItems button"),
          (el) => el.getBoundingClientRect().height,
        ),
        overflow: Array.from(
          e.querySelectorAll(".productionTabs,.productionItems"),
          (el) => el.scrollHeight - el.clientHeight,
        ),
      }));
      // The build dock fills the centre column and keeps one height per tab.
      dock ??= { width: size.width, height: size.height };
      assert.ok(size.width > width * 0.4, JSON.stringify(size));
      assert.deepEqual(
        { width: size.width, height: size.height },
        dock,
        tab + JSON.stringify(size),
      );
      assert.deepEqual([...new Set(size.tabHeights)], [33]);
      assert.deepEqual([...new Set(size.actionHeights)], [56]);
      assert.deepEqual(size.overflow, [0, 0]);
      assert.deepEqual(await layout(tab), anchor);
    }
    await action("Cancel").click();
  }
  console.log(
    "Verified city tabs, queue controls and build heights at four widths.",
  );
} finally {
  await browser.close();
}
