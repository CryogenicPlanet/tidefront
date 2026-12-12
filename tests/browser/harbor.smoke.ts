import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage({ viewport: { width: 1350, height: 830 } });
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("http://localhost:4174/islands.html");
  const unit = (name: string) =>
    p.locator(".blue.unit").filter({ hasText: name });
  const city = (name: string) => p.locator(".city").filter({ hasText: name });
  await unit("Destroyer").click();
  await city("Crown Bay").click();
  await p.waitForTimeout(250);
  console.log(await p.locator("#message").innerText());
  await unit("Carrier").click();
  await p.getByText("Air defense", { exact: true }).click();
  await p.mouse.click(569, 454);
  await city("Port Azure").click();
  await p.locator("#actions button").filter({ hasText: "Upgrade" }).click();
  await p.locator("#live").click();
  await p.locator("#go").click();
  await p.waitForFunction(
    () => document.querySelector(".city.blue strong")?.textContent === "LV 3",
    undefined,
    { timeout: 18000 },
  );
  await p.waitForTimeout(9000);
  await p.locator("#go").click();
  await p.mouse.move(676, 395);
  await p.mouse.wheel(0, -590);
  await p.waitForTimeout(600);
  await p.screenshot({ path: "/tmp/outer-harbor.jpg" });
  const overlaps = await p.evaluate(() => {
    const labels = [...document.querySelectorAll(".pin")].map((b) => ({
      r: b.getBoundingClientRect(),
      name: b.textContent,
    }));
    return labels.flatMap(({ r, name }, i) =>
      labels
        .slice(i + 1)
        .filter(
          ({ r: b }) =>
            r.left < b.right &&
            r.right > b.left &&
            r.top < b.bottom &&
            r.bottom > b.top,
        )
        .map((b) => [name, b.name]),
    );
  });
  console.log(await p.locator("#markers").innerText(), overlaps);
  assert.deepEqual(overlaps, []);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
