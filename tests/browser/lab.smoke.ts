import {
  generateMap,
  defaults,
  startingMap,
} from "../../src/game/archipelago-map";
import { crownRules } from "../../src/game/experiments";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { resolve } from "node:path";

// Modes are public. Map presets and live Crown tuning stay local.
const origins = ["https://lab.localhost", "https://lab.invalid"];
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
    if (!origins.includes(url.origin)) return route.abort();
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
  const param = (name: string) => new URL(page.url()).searchParams.get(name);
  for (const origin of origins) {
    await page.goto(origin);
    await page.getByText("Play solo", { exact: true }).click();
    await page.getByRole("button", { name: "Advanced settings" }).click();
    const modes = page.getByRole("group", { name: "Try out game modes" });
    assert.equal(await modes.getByRole("radio").count(), 5);
    assert.equal(await modes.getByRole("radio", { name: /Beta/ }).count(), 4);
    assert(
      await modes
        .getByRole("radio", { name: "Archipelago Domination" })
        .isChecked(),
    );
    assert(await page.getByRole("radio", { name: "Standard" }).isChecked());
    await page.getByText("Start game", { exact: true }).click();
    await page.locator("#briefing:popover-open").waitFor();
    assert.equal(param("format"), "domination");
    assert.equal(param("ai"), null);
  }
  for (const mode of ["Expedition", "Annihilation"]) {
    await page.goto("https://lab.invalid/");
    await page.getByText("Play solo", { exact: true }).click();
    await page.getByRole("button", { name: "Advanced settings" }).click();
    await page.getByRole("radio", { name: mode }).check();
    await page.getByRole("radio", { name: "Veteran" }).check();
    await page.getByText("Start game", { exact: true }).click();
    const briefing = page.locator("#briefing:popover-open");
    await briefing.filter({ hasText: mode }).waitFor();
    assert.equal(param("format"), mode.toLowerCase());
    assert.equal(param("ai"), "veteran");
    console.log(mode, "public");
  }
  for (const [mode, layout] of [
    ["Trading League", "Atolls"],
    ["Crown Island", "Fjords"],
    ["Domination", "Twin Locks canal"],
  ]) {
    await page.goto("https://lab.localhost/");
    await page.getByText("Play solo", { exact: true }).click();
    await page.getByRole("button", { name: "Advanced settings" }).click();
    await page.getByRole("radio", { name: mode }).check();
    await page.getByRole("combobox", { name: "Island shape" }).click();
    await page.getByRole("option", { name: layout }).click();
    const canal = layout === "Twin Locks canal";
    if (canal) {
      await page.getByRole("radio", { name: /Grand/ }).check();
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
      assert.match(
        await page.locator("#objective").innerText(),
        new RegExp(crownRules.target + " VP"),
      );
      const target = crownRules.target + 10;
      await page.route("**/assets/crown.json", (route) =>
        route.fulfill({ json: { ...crownRules, target } }),
      );
      await page
        .locator("#objective")
        .filter({ hasText: target + " VP" })
        .waitFor();
      assert.equal(
        await page
          .locator("#briefing:popover-open [data-vp-target]")
          .innerText(),
        String(target),
      );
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
