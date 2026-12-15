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
  await page.getByRole("button", { name: "Advanced settings" }).click();
  assert.equal(
    await page
      .getByRole("checkbox", { name: "Fleet trials" })
      .getAttribute("aria-checked"),
    "true",
  );
  const rail = page.getByRole("combobox", { name: "Railgun effect" });
  await rail.waitFor();
  assert.equal(await rail.innerText(), "Enemies only");
  await page.locator("#mapSeed").fill("13");
  await page.getByText("Start game", { exact: true }).click();
  await page.locator("#briefing:popover-open").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(new URL(page.url()).searchParams.get("seed"), "13");
  assert(page.url().includes("rail=standard"));
  await page.screenshot({ path: "/tmp/tidefront-portraits/play.png" });
  const fleet = page.locator("#markers .unit.blue");
  await fleet.nth(5).waitFor({ state: "attached" });
  assert.deepEqual(
    await fleet.evaluateAll((pins) =>
      pins
        .map((pin) => pin.getAttribute("data-name")?.split(" ")[0] ?? "")
        .sort((a, b) => a.localeCompare(b)),
    ),
    ["Carrier", "Cruiser", "Destroyer", "Frigate", "Mobile", "Submarine"],
  );
  await page.locator(".city.blue").first().click();
  const items = page.locator(".productionItems");
  const tabs = page.locator(".productionTabs");
  for (const [tab, include, exclude] of [
    ["Air", /Multirole fighter/, /Mobile AA|Destroyer/],
    ["Land", /Mobile AA/, /AWACS|Destroyer/],
    ["Naval", /Frigate/, /Mobile AA|AWACS/],
  ] as const) {
    await tabs.getByRole("button", { name: tab, exact: true }).click();
    assert.match(await items.innerText(), include);
    assert.doesNotMatch(await items.innerText(), exclude);
    if (process.env.SHOTS) await page.screenshot({ path: "/tmp/tf-branch-" + tab + ".jpg" });
  }
  await page.locator('.unit.blue[data-name^="Carrier"]').click();
  const key = page.locator("#rangeKey");
  await key.getByRole("button", { name: "Air strike, 13 hexes" }).waitFor();
  assert.deepEqual(
    await key
      .locator("button")
      .evaluateAll((rows) => rows.map((row) => row.getAttribute("aria-label"))),
    [
      "Fleet cover, 3 hexes",
      "Vision, 5 hexes",
      "Enemy detects you, 6 hexes",
      "Air strike, 13 hexes",
    ],
  );
  await key.getByRole("button", { name: "Vision, 5 hexes" }).hover();
  await page.locator("#routes [data-sight].litRange").waitFor();
  assert.equal(
    await page.locator("#routes [data-cover][data-fleet-radius]").count(),
    1,
  );
  const deck = await page.locator("#hangar").boundingBox(),
    map = await page.locator("#overview").boundingBox();
  assert(deck && map && deck.y + deck.height <= map.y);
  if (process.env.SHOTS) await page.screenshot({ path: "/tmp/rings.png" });
  await page.locator('.unit.blue[data-name^="Cruiser"]').click();
  assert.equal(await page.getByRole("button", { name: /^Railgun/ }).count(), 0);
  await key.getByRole("button", { name: /^Attack,/ }).waitFor();
  assert.doesNotMatch(await key.innerText(), /Air strike/);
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
