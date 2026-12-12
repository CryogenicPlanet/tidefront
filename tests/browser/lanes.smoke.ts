import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage();
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("https://tidefront.localhost/islands.html");
  await p.locator("#scenario").click();
  await p.locator(".lane").first().waitFor();
  assert.equal(await p.locator(".lane").count(), 2);
  const north = p.locator(".city").filter({ hasText: "Northstar" });
  for (let i = 0; i < 2; i++) {
    await p.locator("#go").click();
    await p.waitForFunction(
      () => !document.querySelector<HTMLButtonElement>("#go")!.disabled,
      undefined,
      { timeout: 18000 },
    );
    console.log(await north.innerText());
  }
  assert.match(await north.innerText(), /CUT OFF/);
  await north.click();
  assert.equal(await p.locator("#actions button:enabled").count(), 0);
  assert.match(await p.locator("#cash").innerText(), /\+6/);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
