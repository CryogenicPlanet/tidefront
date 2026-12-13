import { generateMap, defaults, startingMap } from "../../src/game/archipelago-map";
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
  for (const [mode, layout] of [
    ["Trading League", "Atolls"],
    ["Crown Island", "Fjords"],
    ["Domination", "Twin Locks canal"],
  ]) {
    await page.goto("https://lab.invalid/");
    await page.getByText("Play solo", { exact: true }).click();
  await page.getByRole("button", { name: "Custom game" }).click();
    for (const [name, value] of [
      ["Victory rules", mode],
      ["Island shape", layout],
    ]) {
      await page.getByRole("combobox", { name }).click();
      await page.getByRole("option", { name: value }).click();
    }
    const canal = layout === "Twin Locks canal";
    if (canal) {
      await page.getByRole("combobox", { name: "Map size" }).click();
      await page.getByRole("option", { name: /Grand/ }).click();
    }
    await page.locator("#mapSeed").fill("2");
    await page.getByText("Start game", { exact: true }).click();
    await page
      .locator("#objective")
      .filter({ hasText: canal ? "Twin Locks" : mode })
      .waitFor();
    assert(
      page.url().includes("layout=" + (canal ? "canal" : layout.toLowerCase())),
    );
    if (canal) assert(page.url().includes("size=grand"));
    await page.locator(".city.blue").first().waitFor();
    await page.locator("#briefing:popover-open").waitFor();
    if (mode === "Crown Island") {
      const crown = generateMap({
        ...defaults,
        ...startingMap,
        seed: 2,
        format: "crown",
        layout: "fjords",
      }).cities.find((c) => c.star)!;
      assert.equal(
        await page.locator('[data-objective="' + crown.name + '"]').count(),
        1,
      );
    }
    await page.keyboard.press("Escape");
    await page.keyboard.press("Shift+Enter");
    await page
      .getByText("Turn 2", { exact: true })
      .first()
      .waitFor({ timeout: 20000 });
    console.log(mode, layout, "turn 2");
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
