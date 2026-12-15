import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const logs: Array<{ phase: string; difficulty?: string; gold: number[] }> =
    [];
  await page.route("**/api/playtest", (route) => {
    logs.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });
  await page.goto("https://tidefront.localhost");
  await page.getByText("Play solo", { exact: true }).click();
  await page.getByRole("button", { name: "Advanced settings" }).click();
  const admiral = page.getByRole("radio", { name: /Admiral/ });
  await admiral.check();
  await page.getByRole("radio", { name: /Crown Island/ }).check();
  assert.equal(await admiral.count(), 0);
  assert(await page.getByRole("radio", { name: /Standard/ }).isChecked());
  await page.getByRole("radio", { name: /Archipelago Domination/ }).check();
  await admiral.check();
  await page.locator("#mapSeed").fill("425");
  await page.getByText("Start game", { exact: true }).click();
  await page
    .locator("#briefing:popover-open")
    .filter({ hasText: "Admiral" })
    .waitFor({ timeout: 10000 });
  assert.equal(new URL(page.url()).searchParams.get("ai"), "admiral");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+Enter");
  await page
    .getByText("Turn 2", { exact: true })
    .first()
    .waitFor({ timeout: 30000 });
  assert.equal(logs.find((l) => l.phase === "start")?.difficulty, "admiral");
  assert(logs.some((l) => l.phase === "opening" && l.gold[1] < 32));
  assert.deepEqual(errors, []);
  console.log(
    "PASS Admiral solo launch, mode guard, computer spending and playback",
  );
} finally {
  await browser.close();
}
