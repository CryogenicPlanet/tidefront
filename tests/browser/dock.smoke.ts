import { chromium } from "playwright";
import assert from "node:assert/strict";
// The command window lists every order and every build option on two
// shared edges: labels start at one inset from the left, values end at one
// inset from the right, and rows keep fixed heights. The turn panel and the
// window's bottom edge never move while the selection changes.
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
    // The briefing opens on the first visit only.
    await page.locator("#go").waitFor();
    const start = page.getByRole("button", {
      name: "Start planning",
      exact: true,
    });
    if (await start.isVisible()) await start.click();
    const layout = async (state: string) => {
      const m = await page.evaluate(() => {
        const box = (q: string) => {
          const { x, y, width, height } = document
            .querySelector(q)!
            .getBoundingClientRect();
          return { x, y, width, height };
        };
        const win = document.querySelector("#unitWindow")!;
        const frame = win.getBoundingClientRect();
        const text = (el: Element) => {
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          const boxes: DOMRect[] = [];
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (!n.textContent?.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(n);
            boxes.push(range.getBoundingClientRect());
          }
          return boxes;
        };
        const rows = Array.from(
          document.querySelectorAll(
            "#actions button:not(.production, .category, [role=combobox], .productionJob button), #actions .productionJob",
          ),
          (row) => {
            const t = text(row);
            // Rows with a value (cost, timer, queue controls) end on the
            // window's right inset; plain orders have no right column.
            const valued =
              row.matches(".productionJob") ||
              !!row.querySelector(":scope > [data-command-detail]");
            return {
              label: row.textContent,
              height: Math.round(row.getBoundingClientRect().height),
              left: Math.round(Math.min(...t.map((r) => r.left)) - frame.left),
              right: valued
                ? Math.round(frame.right - Math.max(...t.map((r) => r.right)))
                : null,
            };
          },
        );
        return {
          fixed: ["#phase", "#go"].map(box),
          bottom: Math.round(frame.bottom),
          overflow: win.scrollHeight - win.clientHeight,
          rows,
        };
      });
      assert.equal(m.overflow, 0, state + " overflows");
      assert.ok(
        new Set(m.rows.map((r) => r.left)).size <= 1,
        state + " labels share one left edge " + JSON.stringify(m.rows),
      );
      assert.ok(
        new Set(m.rows.flatMap((r) => (r.right === null ? [] : [r.right])))
          .size <= 1,
        state + " values share one right edge " + JSON.stringify(m.rows),
      );
      assert.ok(
        m.rows.every((r) => [36, 48].includes(r.height)),
        state + " row heights " + JSON.stringify(m.rows),
      );
      await page.screenshot({ path: `/tmp/tf-dock-${width}-${state}.png` });
      return { fixed: m.fixed, bottom: m.bottom };
    };
    await page.locator(".city.blue").first().click();
    const anchor = await layout("city");
    await page.keyboard.press("Escape");
    for (const name of [
      "Destroyer",
      "Submarine",
      "Carrier",
      "Mobile AA",
      "Cruiser",
    ]) {
      await page.keyboard.press("Escape");
      await page
        .locator('.unit.blue[data-name="' + name + '"]')
        .first()
        .click();
      assert.deepEqual(await layout(name), anchor);
    }
    await page.keyboard.press("Escape");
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
      assert.deepEqual(await layout(tab), anchor);
    }
    await page.locator(".productionJob").waitFor();
    await action("Cancel").click();
    assert.equal(await page.locator(".productionJob").count(), 0);
  }
  console.log(
    "Verified aligned command rows, port tabs and queue controls at four widths.",
  );
} finally {
  await browser.close();
}
