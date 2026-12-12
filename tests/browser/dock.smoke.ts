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
          fixed: ["footer", "#message", "#phase", "#go"].map(box),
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
              "footer,.unitOverview,#actions,.unitReadout",
            ),
            (el) => el.scrollHeight - el.clientHeight,
          ),
        };
      });
      assert.ok(
        boxes.overflow.every((n) => n === 0),
        state + JSON.stringify(boxes),
      );
      for (const button of boxes.buttons)
        assert.deepEqual(button, { y: 732, height: 56 });
      await page.screenshot({
        clip: { x: 0, y: 635, width, height: 165 },
        path: `/tmp/tf-dock-${width}-${state}.png`,
      });
      return boxes.fixed;
    };
    await page.locator(".city.blue").first().click();
    const anchor = await layout("city");
    await page.keyboard.press("Escape");
    assert.deepEqual(await layout("idle"), anchor);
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
    for (const tab of [
      "Units",
      "Buildings",
      "Defense",
      "Industry",
      "Factory",
      "Buildings",
    ]) {
      await action(tab).click();
      const size = await page.locator("footer").evaluate((e) => ({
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
      assert.equal(size.width, width);
      assert.equal(size.height, 118);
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
