import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(5000);
  await page.goto("https://tidefront.localhost/islands.html?mission=hunt");
  const ui = (name: string) => page.locator(name);
  const ship = (name: string) => ui(".unit.blue").filter({ hasText: name });
  assert.equal(await ui(".city").count(), 1);
  await ui("#logo").click();
  await ui("#damageToggle").click();
  assert.match(await ui("#damageGuide").innerText(), /Sub · close/);
  await page.keyboard.press("Escape");
  await ui("#damageGuide").waitFor({ state: "hidden" });
  const chart = await ui("#explored").getAttribute("d");
  await ship("Carrier").click();
  assert.equal(await ui(".unit.red").count(), 0);
  assert.equal(await ui("[data-fog]").count(), 1);
  await ui("#hangar .scout").first().click();
  await ui("[data-scout]").waitFor();
  await page.mouse.click(508, 312);
  await page.waitForSelector("#routes ellipse[stroke='#ffda66']");
  await ship("Carrier").click();
  assert.match(await ui("#hangar").innerText(), /Scouting/);
  await ui("#go").click();
  await page.waitForFunction(
    () => !document.querySelector<HTMLButtonElement>("#go")!.disabled,
    undefined,
    { timeout: 19000 },
  );
  assert.notEqual(await ui("#explored").getAttribute("d"), chart);
  assert.doesNotMatch(await ui("#hangar").innerText(), /Scouting/);
  await page.getByText("Air defense", { exact: true }).click();
  assert.match(((await ui("#selection").textContent()) ?? ""), /9 hex cover/);
  await ship("Destroyer").first().click();
  await ui("#actions button").filter({ hasText: "Passive sonar" }).click();
  await ui("[data-sonar]").waitFor();
  await ship("Cruiser").click();
  assert.match(((await ui("#selection").textContent()) ?? ""), /18 hex missiles/);
  await page.getByText("Missile strike", { exact: true }).click();
  await ui("#logo").click();
  await ui("#missions").selectOption("blockade");
  await ui("[data-objective]").waitFor();
  assert.equal(await ui(".city.red").count(), 1);
  await ship("Submarine").click();
  assert.match(await ui("#message").innerText(), /Raid/);
  await ui('[data-sonar="passive"]').waitFor();
  await ui("#actions button").filter({ hasText: "Passive sonar" }).click();
  await ui('[data-sonar="active"]').waitFor();
  assert.ok(
    await ui("#actions button")
      .filter({ hasText: "Active sonar" })
      .isDisabled(),
  );
  await page.screenshot({ path: "/tmp/straits-blockade.jpg" });
  await ui("#logo").click();
  await ui("#missions").selectOption("invasion");
  await ship("Mobile AA").waitFor({ state: "attached" });
  await ui(".city.blue").first().click();
  await ui("#actions button").filter({ hasText: "Buildings" }).click();
  assert.match(await ui("#actions").innerText(), /Factory/);
  await ui("#actions button").filter({ hasText: "Shipyard" }).click();
  assert.match(((await ui("#selection").textContent()) ?? ""), /Shipyard/);
  await ui("#actions button").filter({ hasText: "Cancel" }).click();
  await ui("#actions .production.active")
    .filter({ hasText: "Units" })
    .waitFor();
  await page.screenshot({ path: "/tmp/straits-invasion.jpg" });
  await ui("#actions button").filter({ hasText: "Buildings" }).click();
  await ui("#actions button").filter({ hasText: "Shipyard" }).click();
  await ui("#go").click();
  await page.waitForFunction(
    () => !document.querySelector<HTMLButtonElement>("#go")!.disabled,
    undefined,
    { timeout: 19000 },
  );
  assert.match(((await ui("#selection").textContent()) ?? ""), /Shipyard/);
  assert.match(
    await ui("#actions button").filter({ hasText: "Destroyer" }).innerText(),
    /1 turn/,
  );
  assert.equal(
    await ui("#actions button").filter({ hasText: "Buildings" }).count(),
    1,
  );
  assert.deepEqual(errors, []);
  console.log(
    "All three missions loaded. Scout returned, blockade route visible, invasion shipyard ready.",
  );
} finally {
  await browser.close();
}
