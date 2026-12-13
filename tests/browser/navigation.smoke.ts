import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  page.setDefaultTimeout(8000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(
    "https://tidefront.localhost/islands.html?mission=domination",
  );
  const ui = (q: string) => page.locator(q);
  await ui("#overview").waitFor();
  await page.getByText("Start planning", { exact: true }).click();
  await ui('.unit.blue[data-name="Cruiser"]').first().click();
  await page.keyboard.down("a");
  await page.keyboard.down("a");
  await page.keyboard.up("a");
  assert.equal(await ui("#unitAlert").getAttribute("aria-pressed"), "true");
  await page.keyboard.press("Escape");
  assert.match(await ui("#go").innerText(), /Next unit · 6/i);
  await page.keyboard.press("Shift+Enter");
  await ui("#go:enabled").waitFor();
  assert.match(await ui("#go").innerText(), /Next unit · 6/i);
  await ui('.unit.blue[data-name="Cruiser"]').first().click();
  await page.screenshot({ path: "/tmp/tide-mini.png" });
  await ui("#unitAlert").click();
  await page.keyboard.press("Escape");
  assert.match(await ui("#go").innerText(), /Next unit · 7/i);
  const rect = (await ui("#overview").boundingBox())!;
  const frame = ui("#minimap i");
  const initial = (await frame.boundingBox())!;
  await page.mouse.move(rect.x + rect.width * 0.5, rect.y + rect.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width * 0.8, rect.y + rect.height * 0.6, {
    steps: 5,
  });
  await page.mouse.up();
  await page.waitForFunction(
    () =>
      parseFloat(
        document.querySelector<HTMLElement>("#minimap i")!.style.left,
      ) > 50,
  );
  assert.equal((await frame.boundingBox())!.width, initial.width);
  await ui("#minimap button").click();
  assert.ok(await ui("#overview").isHidden());
  await ui("#minimap button").click();
  assert.ok(await ui("#overview").isVisible());
  const corner = (await frame.boundingBox())!;
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowUp");
  await page.waitForFunction(({ x, y }) => {
    const box = document.querySelector("#minimap i")!.getBoundingClientRect();
    return box.x < x && box.y < y;
  }, corner);
  const shifted = (await frame.boundingBox())!;
  await page.keyboard.down("ArrowRight");
  await page.waitForFunction(
    (x) =>
      document.querySelector("#minimap i")!.getBoundingClientRect().x > x + 5,
    shifted.x,
  );
  await page.keyboard.up("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await page.waitForFunction(
    (y) => document.querySelector("#minimap i")!.getBoundingClientRect().y > y,
    shifted.y,
  );
  await page.keyboard.press("=");
  await page.waitForFunction(
    (width) =>
      document.querySelector("#minimap i")!.getBoundingClientRect().width <
      width,
    initial.width,
  );
  await page.keyboard.press("-");
  await page.waitForFunction(
    (width) =>
      Math.abs(
        document.querySelector("#minimap i")!.getBoundingClientRect().width -
          width,
      ) < 1,
    initial.width,
  );
  await page.keyboard.press("Home");
  await page.waitForFunction(
    () =>
      parseFloat(
        document.querySelector<HTMLElement>("#minimap i")!.style.left,
      ) < 10,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Alert persisted across a turn and restored the queue. Minimap pan, collapse, zoom preservation and home verified.",
  );
} finally {
  await browser.close();
}
