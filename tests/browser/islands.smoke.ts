import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage({ viewport: { width: 1350, height: 830 } });
  p.setDefaultTimeout(4500);
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("https://tidefront.localhost/islands.html");
  const ui = (id: string) => p.locator(id);
  const click = (name: string) =>
    p.getByRole("button", { name, exact: true }).click();
  const snap = async (name: string) => {
    await p.waitForTimeout(200);
    await p.screenshot({ path: "/tmp/outer-" + name + ".jpg" });
  };
  const port = (name: string) => ui(".city").filter({ hasText: name });
  assert.equal(await ui(".city strong").count(), 5);
  const tank = ui(".blue.unit").filter({ hasText: "Mobile AA" }).first();
  await tank.click();
  await port("Crown Bay").click();
  await p.waitForSelector(".unit.blue:has-text('Queued')");
  assert.equal(await ui(".pin.sel").count(), 0);
  assert.equal(await ui("[data-movement]").count(), 0);
  const saved = await ui("[data-later]").getAttribute("points");
  await p.mouse.move(600, 220);
  await p.mouse.click(530, 250);
  await port("Northstar").click();
  await p.waitForTimeout(160);
  assert.equal(await ui("[data-later]").getAttribute("points"), saved);
  await click("Edit order");
  await port("Northstar").click();
  await p.waitForTimeout(160);
  assert.notEqual(await ui("[data-later]").getAttribute("points"), saved);
  await tank.click();
  await port("Crown Bay").click();
  await snap("start");
  await ui(".blue.unit").filter({ hasText: "Carrier" }).click();
  await click("Air defense");
  await snap("defense");
  assert.match(((await ui("#selection").textContent()) ?? ""), /Air defense/);
  await click("Air strike");
  await ui(".red.unit").filter({ hasText: "Destroyer" }).click();
  await snap("attack");
  assert.match(((await ui("#selection").textContent()) ?? ""), /Queued/);
  assert.equal(await ui(".pin.sel").count(), 0);
  await ui(".blue.unit").filter({ hasText: "Carrier" }).click();
  assert.match(((await ui("#selection").textContent()) ?? ""), /Target locked/);
  await click("Hold fire");
  assert.match(((await ui("#selection").textContent()) ?? ""), /Holding fire/);
  await ui(".red.unit").filter({ hasText: "Destroyer" }).click();
  assert.match(((await ui("#selection").textContent()) ?? ""), /Holding fire/);
  await click("Auto fire");
  await ui(".red.unit").filter({ hasText: "Destroyer" }).click();
  assert.equal(
    await p.getByRole("button", { name: "Build", exact: true }).count(),
    0,
  );
  await ui(".city.blue").first().click();
  await snap("build");
  await ui("#actions button").first().click();
  await ui("#actions button").filter({ hasText: "Cancel" }).click();
  await ui("#actions button").first().click();
  await ui(".blue.unit").filter({ hasText: "Mobile AA" }).first().click();
  await ui("#go").click();
  await p.waitForTimeout(3900);
  await snap("boat");
  assert.match(((await ui("#selection").textContent()) ?? ""), /Embarked/);
  await p.waitForFunction(
    () => !document.querySelector<HTMLButtonElement>("#go")!.disabled,
    undefined,
    { timeout: 13000 },
  );
  await snap("turn");
  assert.equal(await ui(".unit.blue").count(), 4);
  await click("Real time");
  await click("Play ▶");
  await p.waitForTimeout(6600);
  await snap("landing");
  await click("Pause");
  console.log(await ui("body").innerText());
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
