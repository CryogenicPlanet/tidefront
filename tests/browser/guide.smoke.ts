import assert from "node:assert/strict";
import { chromium } from "playwright";
const origin = process.argv[2] ?? "https://tidefront.localhost";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  page.setDefaultTimeout(8000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const guide = page.locator("#field-guide");
  const how = page.getByRole("button", { name: "How to play" });
  const menu = page.getByText("Play with a friend (beta)", { exact: true });
  for (const [width, height] of [
    [1440, 900],
    [1024, 640],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(origin);
    await menu.waitFor();
    await page.evaluate(() => document.fonts.ready);
    const rect = await menu.boundingBox();
    assert(rect && rect.y + rect.height <= height);
    const url = page.url();
    await how.click();
    assert.equal(page.url(), url);
    assert((await guide.boundingBox())!.y < height * 0.5);
    assert.equal(
      await guide.locator("table").last().locator("tbody tr").count(),
      13,
    );
    assert.match(await guide.innerText(), /AWACS/);
    await guide.getByRole("button", { name: /Browse the glossary/ }).click();
    const glossary = page.locator("#glossary");
    assert(await glossary.evaluate((node) => document.activeElement === node));
    assert.equal(await glossary.locator("details[open]").count(), 0);
    await glossary.locator("summary").filter({ hasText: "Fleet bonuses & sensors" }).click();
    await glossary.getByText("Carrier formation", { exact: true }).waitFor();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (!process.argv[2])
      await page.screenshot({ path: "/tmp/tfg-" + width + ".png" });
    await guide.getByRole("button", { name: /Back to menu/ }).click();
    assert.equal(await page.evaluate(() => scrollY), 0);
    await menu.click();
    assert.equal(await guide.count(), 0);
    await page.getByText("Back to menu", { exact: true }).click();
  }
  assert.deepEqual(errors, []);
  console.log(
    "PASS desktop guide, thirteen unit rows, navigation, setup isolation",
  );
} finally {
  await browser.close();
}
