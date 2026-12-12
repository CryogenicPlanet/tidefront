import { chromium } from "playwright";
import { strict as assert } from "node:assert";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message.slice(0, 200));
  });
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 200));
  });
  await page.goto("file://" + import.meta.dir + "/play.html");
  await page.locator("canvas[data-chart-room]").waitFor({ timeout: 5000 });
  await page.waitForTimeout(600);
  if (await page.locator("#briefing:popover-open").count())
    await page.keyboard.press("Escape");
  console.log("HUD", (await page.locator("body").innerText()).slice(0, 340));
  console.log("button", await page.locator("#go").innerText());
  await page.screenshot({ path: import.meta.dir + "/images/play.png" });
  await page.locator("#go").click({ timeout: 2500 });
  await page.waitForTimeout(920);
  console.log("after", await page.locator("#go").innerText());
  await page.mouse.move(530, 420);
  await page.mouse.wheel(0, -420);
  await page.waitForTimeout(320);
  await page.goto("file://" + import.meta.dir + "/ports.html");
  await page.waitForTimeout(500);
  console.log(
    "ports",
    await page.locator("button[aria-pressed=true]").allTextContents(),
  );
  await page.getByText("Clear").click();
  await page.getByText("Lv 1").click();
  assert(await page.getByText("Airfield works").isDisabled());
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
