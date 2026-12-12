import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage({ viewport: { width: 1350, height: 830 } });
  p.setDefaultTimeout(4000);
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("https://tidefront.localhost/islands.html?navy");
  const carrier = p.locator(".unit.blue").filter({ hasText: "Carrier" });
  await carrier.click();
  await p.locator(".city").filter({ hasText: "Solana" }).click();
  async function turn() {
    await p.locator("#go").click();
    await p.waitForFunction(
      () => !document.querySelector<HTMLButtonElement>("#go")!.disabled,
      undefined,
      { timeout: 19000 },
    );
  }
  await turn();
  await turn();
  await carrier.click();
  const panel = p.locator("#hangar");
  console.log(await panel.innerText());
  await panel.getByText("Repair", { exact: true }).first().click();
  await panel.getByText("Resume", { exact: true }).click();
  await panel.getByText("Repair", { exact: true }).first().click();
  await turn();
  console.log(await panel.innerText());
  assert.match(await panel.innerText(), /100 HP/);
  assert.equal(await panel.getByText("Resume", { exact: true }).count(), 0);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
