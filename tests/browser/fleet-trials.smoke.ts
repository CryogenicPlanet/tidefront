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
  assert.equal(
    await page
      .getByRole("checkbox", { name: "Fleet trials" })
      .getAttribute("aria-checked"),
    "true",
  );
  await page.getByRole("combobox", { name: "Railgun effect" }).waitFor();
  await page.locator("#mapSeed").fill("13");
  await page.getByText("Start game", { exact: true }).click();
  await page.locator("#briefing:popover-open").waitFor();
  await page.keyboard.press("Escape");
  assert(page.url().includes("rail=friendly"));
  await page.screenshot({ path: "/tmp/tidefront-portraits/play.png" });
  const bb = page.locator('[data-name^="Battleship"]').first();
  await bb.click();
  await page.getByRole("button", { name: /^Railgun/ }).click();
  const ring = page.locator("[data-rail-range]");
  const xy = async () =>
    ring.evaluate((el) =>
      ["cx", "cy", "rx"].map((key) => Number(el.getAttribute(key))),
    );
  const [x, y] = await xy();
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, -650);
  await page.waitForTimeout(550);
  const [cx, cy, r] = await xy();
  console.log(cx, cy, r);
  const point = { x: cx + r * 0.25, y: cy - r * 0.115 };
  await page.mouse.move(point.x, point.y);
  await page.locator("[data-rail-preview]").waitFor();
  await page.screenshot({ path: "/tmp/tidefront-portraits/aim.png" });
  await page.mouse.click(point.x, point.y);
  await page.getByRole("button", { name: "Cancel shot" }).first().click();
  await page.getByRole("button", { name: /^Railgun/ }).click();
  await page.mouse.click(point.x, point.y);
  await page.getByRole("button", { name: "Cancel shot" }).first().waitFor();
  await page.mouse.move(55, 300);
  await page.keyboard.press("Shift+Enter");
  if (process.env.SHOTS) {
    for (let i = 0; i < 48; i++)
      await page.screenshot({
        path: "/tmp/tidefront-portraits/f" + i + ".jpg",
        quality: 91,
      });
  }
  await page
    .getByText("Turn 2", { exact: true })
    .first()
    .waitFor({ timeout: 20000 });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
