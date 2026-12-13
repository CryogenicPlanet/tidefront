import { chromium } from "playwright";
import assert from "node:assert/strict";
import { resolve } from "node:path";

const browser = await chromium.launch({ channel: "chrome" });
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
        "service/dist",
        "." + (url.pathname === "/" ? "/index.html" : url.pathname),
      );
      if (!path.startsWith(resolve("service/dist") + "/")) return route.abort();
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
  await shot("setup");
  await start.click();
  await page.locator("#briefing:popover-open").waitFor();
  assert(page.url().includes("guided=1"));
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
