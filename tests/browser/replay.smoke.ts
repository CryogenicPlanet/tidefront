import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 810 },
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(8000);
  await page.goto(
    pathToFileURL(import.meta.dir + "/../../public/assets/replays.html").href,
  );
  const links = await page
    .locator("main a")
    .evaluateAll((nodes) => nodes.map((a) => (a as HTMLAnchorElement).href));
  assert.ok(links.length);
  for (const href of links) {
    await page.goto(href);
    await page.getByText("Opening", { exact: true }).waitFor();
    await page.locator("#next").click();
    assert.equal(await page.locator("#turn").innerText(), "Turn 1");
    await page.locator("#seat0").click();
    await page.locator("#seat1").click();
    await page.locator("#seatnull").click();
    await page.locator("input").press("End");
    assert.equal(
      await page.locator("#turn").innerText(),
      "Turn " + (await page.locator("input").getAttribute("max")),
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    links.length +
      " offline replays opened, stepped, switched perspectives and scrubbed to the last frame",
  );
} finally {
  await browser.close();
}
