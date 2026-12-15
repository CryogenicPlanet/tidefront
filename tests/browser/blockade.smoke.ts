import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(4000);
  await p.goto("https://tidefront.localhost/islands.html?mission=blockade");
  const sub = p.locator(".blue.unit").filter({ hasText: "Submarine" });
  const action = (text: string) =>
    p.locator("#actions").getByText(text, { exact: true });
  await sub.click();
  assert.match(((await p.locator("#selection").textContent()) ?? ""), /Vision 8/);
  assert.equal(
    await p
      .locator("#actions button")
      .filter({ hasText: "Covert blockade" })
      .isDisabled(),
    true,
  );
  const dive = p.locator("#actions button").filter({ hasText: "Dive" });
  await dive.click();
  await p.locator("[data-deep]").waitFor();
  assert.match(((await p.locator("#selection").textContent()) ?? ""), /Deep/);
  assert.equal(
    await p
      .locator("#actions button")
      .filter({ hasText: "Covert blockade" })
      .count(),
    0,
  );
  await p.locator("#actions button").filter({ hasText: "Surface" }).click();
  await p.locator("[data-deep]").waitFor({ state: "detached" });
  const sonar = p.locator("#actions button").filter({ hasText: "sonar" });
  await sonar.click();
  assert.equal(await sonar.isDisabled(), true);
  const dest = await p
    .locator(".lane polyline")
    .first()
    .evaluate((node) => {
      const points = (node as SVGPolylineElement).points;
      const t = points.getItem(6);
      return [t.x, t.y];
    });
  await p.mouse.click(dest[0], dest[1]);
  console.log(await p.locator("#message").innerText());
  await p.locator(".city.blue").first().click();
  await p.locator("#actions button").filter({ hasText: "Upgrade" }).click();
  await p.locator("#go").click();
  await p.waitForFunction(
    () => !document.querySelector<HTMLButtonElement>("#go")!.disabled,
    undefined,
    { timeout: 19000 },
  );
  await p.screenshot({ path: "/tmp/port-layer.jpg" });
  await sub.click();
  console.log(await p.locator("#message").innerText());
  assert.equal(await sonar.isEnabled(), true);
  await sonar.click();
  assert.match(await sonar.innerText(), /Passive sonar/);
  await p
    .locator("#actions button")
    .filter({ hasText: "Area blockade" })
    .click();
  await p.locator("[data-blockade=area]").waitFor();
  await p
    .locator("#actions button")
    .filter({ hasText: "Covert blockade" })
    .click();
  await p.locator("[data-blockade=area]").waitFor({ state: "detached" });
  assert.match(
    ((await p.locator("#selection").textContent()) ?? ""),
    /Blockading|Contested/,
  );
  assert.ok(await dive.isDisabled());
  await action("End blockade").click();
  await p.locator(".city.blue").first().click();
  for (const kind of ["Mobile AA", "Mobile AA"])
    await p
      .locator("#actions button")
      .filter({ hasText: kind })
      .filter({ hasNotText: "Cancel" })
      .first()
      .click();
  assert.equal(
    await p.locator("#actions button").filter({ hasText: "Cancel" }).count(),
    2,
  );
  console.log(((await p.locator("#selection").textContent()) ?? ""));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
