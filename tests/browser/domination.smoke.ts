import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1340, height: 800 },
  });
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && m.text().includes("Shader Error"))
      errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(6500);
  await page.goto(
    "https://tidefront.localhost/islands.html?mission=domination",
  );
  const ui = (q: string) => page.locator(q);
  const action = (text: string) =>
    ui("#actions button").filter({ hasText: text }).first();
  const port = (text: string) => ui(".city").filter({ hasText: text });
  await port("Haven").waitFor();
  await page.screenshot({ path: "/tmp/tide-dom-start.jpg" });
  assert.equal(await ui('.city[data-text^="★"]').count(), 0);
  assert.equal(await ui(".city.blue").count(), 1);
  assert.match(
    (await port("Haven").getAttribute("aria-label")) ?? "",
    /Your city/,
  );
  assert.match(
    (await port("Reef").getAttribute("aria-label")) ?? "",
    /Neutral city/,
  );
  for (const name of ["Tank", "Destroyer", "Cruiser", "Submarine", "Carrier"]) {
    await ui('.unit.blue.named[data-name="' + name + '"]')
      .first()
      .waitFor();
  }
  assert.equal(await action("Build").count(), 0);
  assert.equal(await ui(".city.red").count(), 0);
  const enter = () => page.keyboard.press("Enter");
  assert.match(await ui("#go").innerText(), /Next unit · 7/i);
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  assert.match(await ui("#go").innerText(), /Next unit · 6/i);
  await ui("#go").click();
  for (let n = 5; n >= 1; n--) {
    assert.match(
      await ui("#go").innerText(),
      new RegExp((n === 1 ? "Next city" : "Next unit") + " · " + n, "i"),
    );
    await enter();
  }
  assert.match(((await ui("#selection").textContent()) ?? ""), /Haven/);
  assert.match(await ui("#go").innerText(), /End turn/i);
  await enter();
  await enter();
  await page.waitForFunction(() =>
    document.querySelector("#go")?.textContent?.includes("Next unit"),
  );
  assert.match(await ui("#phase").innerText(), /Turn 2/i);
  assert.match(await ui("#go").innerText(), /Next unit · 7/i);
  await page.keyboard.press("Shift+Enter");
  await page.waitForFunction(() =>
    document.querySelector("#go")?.textContent?.includes("Next unit"),
  );
  assert.match(await ui("#phase").innerText(), /Turn 3/i);
  await page.goto("https://tidefront.localhost");
  await page.getByText("Play solo", { exact: true }).click();
  await page.getByRole("button", { name: "Custom game" }).click();
  await ui("#lobby form [name=seed]").fill("178");
  await page.getByRole("combobox", { name: "Map size" }).click();
  await page.getByRole("option", { name: /Vast/ }).click();
  await page.getByRole("checkbox", { name: /Fleet trials/ }).click();
  await page
    .getByRole("checkbox", { name: "Show objectives and capitals through fog" })
    .click();
  await ui("#lobby form button[type=submit]").click();
  await port("Atlas").waitFor();
  assert.equal(await ui('.city[data-text^="★"]').count(), 5);
  await ui("#logo").click();
  await ui("#rulesButton").click();
  await ui("#rules").waitFor();
  await page.keyboard.press("Escape");
  await ui(".unit.blue").filter({ hasText: "Destroyer" }).first().click();
  await ui("[data-cover]").first().waitFor();
  assert.equal(await action("Build").count(), 0);
  await action("Boost defense").click();
  assert.match(((await ui("#selection").textContent()) ?? ""), /Missile 65%/);
  await page.keyboard.press("-");
  await page.keyboard.press("-");
  await page.keyboard.press("-");
  await port("Atlas").click();
  assert.match(await ui("#message").innerText(), /Capture Atlas/);
  await port("Haven").click();
  await action("Units").click();
  await action("Destroyer").waitFor();
  await action("Buildings").click();
  assert.equal(await action("Destroyer").count(), 0);
  await action("Defense").click();
  await action("Missile battery").waitFor();
  await action("Observation tower").waitFor();
  await ui("[data-city-vision]").waitFor({ state: "attached" });
  await action("Industry").click();
  await action("Factory").click();
  await action("Rush").waitFor();
  await ui("#hangar button").filter({ hasText: "Defend only" }).click();
  await ui("#hangar button").filter({ hasText: "Enable auto strikes" }).click();
  const turn = async () => {
    await ui("#endEarly").click();
    await page.waitForFunction(
      () => !document.querySelector<HTMLButtonElement>("#go")!.disabled,
    );
  };
  await turn();
  await ui("#recap").click();
  await ui("#events button").filter({ hasText: "Haven upgraded" }).click();
  assert.ok(await ui("#events").isHidden());
  await action("Buildings").click();
  await action("Shipyard").click();
  await turn();
  assert.match(((await ui("#selection").textContent()) ?? ""), /Factory · Shipyard/);
  for (let i = 0; i < 4 && (await action("Upgrade").isDisabled()); i++)
    await turn();
  await action("Upgrade").click();
  await turn();
  assert.match(((await ui("#selection").textContent()) ?? ""), /Lv 3/);
  for (
    let i = 0;
    i < 3 &&
    !(await port("Atlas").evaluate((b) => b.classList.contains("blue")));
    i++
  )
    await turn();
  await ui("#home").click();
  await page.screenshot({ path: "/tmp/tide-dom-play.jpg" });
  assert.equal(
    await port("Atlas").evaluate((b) => b.classList.contains("blue")),
    true,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Ready controls, city defenses, objective capture, two buildings, capital upgrade verified",
  );
} finally {
  await browser.close();
}
