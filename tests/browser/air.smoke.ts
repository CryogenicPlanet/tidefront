import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage({ viewport: { width: 1350, height: 830 } });
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(5000);
  await p.goto("https://tidefront.localhost/islands.html");
  const hangar = p.locator("#hangar"),
    port = p.locator(".city.blue").filter({ hasText: "Port Azure" }),
    carrier = p.locator(".unit.blue").filter({ hasText: "Carrier" });
  const snap = async (name: string) => {
    await p.waitForTimeout(160);
    await p.screenshot({ path: "/tmp/hangar-" + name + ".jpg" });
  };
  await port.click();
  assert.match(await port.innerText(), /LV 2/);
  await snap("capital");
  await p.locator("#actions button").filter({ hasText: "Fighter" }).click();
  await hangar.getByText("Transfer", { exact: true }).first().click();
  await hangar.locator(".dest").filter({ hasText: "Carrier" }).click();
  await snap("transfer");
  await p.locator("#go").click();
  await p.waitForFunction(
    () => !document.querySelector<HTMLButtonElement>("#go")!.disabled,
    undefined,
    { timeout: 16000 },
  );
  await carrier.click();
  await snap("deck");
  console.log(await hangar.innerText());
  assert.equal(await hangar.locator("meter").count(), 3);
  await hangar.getByText("Transfer", { exact: true }).first().click();
  await hangar.locator(".dest").filter({ hasText: "Port Azure" }).click();
  await p.locator("#go").click();
  await p.waitForFunction(
    () => !document.querySelector<HTMLButtonElement>("#go")!.disabled,
    undefined,
    { timeout: 16000 },
  );
  await port.click();
  await snap("returned");
  console.log(await hangar.innerText());
  assert.equal(await hangar.locator("meter").count(), 2);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
