import { chromium } from "playwright";
import assert from "node:assert/strict";
import { resolve } from "node:path";

const browser = await chromium.launch({
  channel: "chrome",
  ignoreDefaultArgs: ["--hide-scrollbars"],
  args: ["--disable-features=OverlayScrollbar"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 768 },
  });
  page.setDefaultTimeout(8000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  if (!process.env.TIDEFRONT_URL)
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "https://lab.invalid") return route.abort();
      const path = resolve(
        process.env.TIDEFRONT_DIST ?? "service/dist",
        "." + (url.pathname === "/" ? "/index.html" : url.pathname),
      );
      if (
        !path.startsWith(
          resolve(process.env.TIDEFRONT_DIST ?? "service/dist") + "/",
        )
      )
        return route.abort();
      return route.fulfill({ path });
    });
  page.on("pageerror", console.error);
  await page.goto(process.env.TIDEFRONT_URL ?? "https://lab.invalid/");
  await page.getByText("Play solo", { exact: true }).click();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const shot = async (name: string) => {
    if (process.env.SHOTS)
      await page.screenshot({ path: "/tmp/first-" + name + ".jpg" });
  };
  const start = button("Start game");
  const box = await start.boundingBox();
  assert(box && box.y + box.height <= 768);
  if (process.env.SHOTS)
    await page
      .locator("#lobby img")
      .first()
      .evaluate((img) => (img as HTMLImageElement).decode());
  await shot("setup");
  assert(await page.locator("#mapSeed").isHidden());
  const advanced = button("Advanced settings");
  const panel = page.locator('section[aria-label="Play"]').locator("..");
  const bounds = async () => {
    const rect = await panel.boundingBox();
    assert(rect);
    return [rect.x, rect.x + rect.width];
  };
  const closed = await bounds();
  await advanced.click();
  assert.deepEqual(await bounds(), closed);
  assert(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth));
  assert.equal(
    await panel.evaluate(
      (el) => getComputedStyle(el, "::-webkit-scrollbar").width,
    ),
    "9px",
  );
  const expanded = await start.boundingBox();
  assert(expanded && expanded.y + expanded.height <= 768);
  const seed = page.locator("#mapSeed");
  await shot("advanced");
  assert.equal(await seed.inputValue(), "");
  await button("Roll").click();
  assert(Number(await seed.inputValue()) > 0);
  await button("Clear").click();
  assert.equal(await seed.inputValue(), "");
  await start.scrollIntoViewIfNeeded();
  const expandedStart = await start.boundingBox();
  assert(expandedStart && expandedStart.y + expandedStart.height <= 768);
  await advanced.click();
  assert.deepEqual(await bounds(), closed);
  assert.equal(await page.getByText("First game", { exact: true }).count(), 0);
  assert.equal(await page.locator('[name="format"]').count(), 6);
  assert(await page.getByRole("radio", { name: /Small/ }).isChecked());
  await page.getByRole("radio", { name: /Large/ }).check();
  await start.click();
  await page.locator("#briefing:popover-open").waitFor();
  const settings = new URL(page.url()).searchParams;
  assert(Number(settings.get("seed")) > 0);
  assert.equal(settings.get("starts"), "varied");
  assert.equal(settings.get("trials"), "1");
  assert.equal(settings.get("rail"), "standard");
  assert(!page.url().includes("guided=1"));
  assert(page.url().includes("ports=35"));
  assert(page.url().includes("size=vast"));
  await page.goto(
    new URL(
      "/?mission=domination&guided=1&size=compact&ports=13&markers=1&format=domination",
      page.url(),
    ).href,
  );
  await page.locator("#briefing:popover-open").waitFor();
  if (!process.env.TIDEFRONT_URL)
    assert.match(
      await page.locator("#briefing").innerText(),
      /Archipelago Domination/i,
    );
  assert(page.url().includes("ports=13"));
  assert(page.url().includes("size=compact"));
  assert(!page.url().includes("trials=1"));
  await button("Start planning").click();
  const go = page.locator("#go");
  assert.match(await go.innerText(), /Select destroyer/i);
  await page.locator(".unit.blue[data-suggested]").waitFor();
  await shot("open");
  await go.click();
  await page.locator("[data-move-dots]").waitFor({ state: "attached" });
  assert(await page.locator("#rangeKey").isHidden());
  assert(await page.locator("#emissionMode").isHidden());
  await shot("move");
  await page.locator('.unit.blue[data-name^="Carrier"]').first().click();
  await button("More orders").waitFor();
  assert(await page.locator("#hangar").isHidden());
  await shot("deck");
  await button("More orders").click();
  await page.locator("#hangar .planeRow").first().waitFor();
  await page.locator("#rangeKey").waitFor();
  await button("Fewer orders").click();
  await page.locator("#hangar").waitFor({ state: "hidden" });
  await page.locator(".city.blue").first().click();
  await shot("city");
  await page
    .locator("#actions button")
    .filter({ hasText: "Destroyer" })
    .first()
    .click();
  await page.locator(".productionJob").first().waitFor();
  await page.locator("#logo").click();
  await page.locator("#simpleControls").click();
  await page.locator("#hangar").waitFor();
  assert(await page.locator("#orderDetails").isHidden());
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
