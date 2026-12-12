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
  page.on("pageerror", (e) => console.log(e.message));
  try {
    await page.goto("https://lab.invalid/");
    await page.getByText("Tutorial", { exact: true }).click();
    for (let n = 1; n <= 6; n++) {
      await page.waitForURL("**tutorial=" + n);
      await page.locator("#training").waitFor();
      for (let i = 0; i < 18; i++) {
        await page.waitForFunction(
          () =>
            document.querySelector("#training h2")?.textContent !==
              "Watch the turn unfold" &&
            document.querySelector("#training") !== null,
        );
        const title = await page.locator("#training h2").innerText();
        console.log(n, i, title);
        if (process.env.SHOTS)
          await page.screenshot({ path: "/tmp/tut-" + n + "-" + i + ".jpg" });
        if (await page.locator(".lesson-next").count()) {
          await page.locator(".lesson-next").click();
          break;
        }
        const btn = page
          .locator("[data-guide], #lesson-target:visible")
          .first();
        await btn.click({ timeout: 2500 });
        await page.waitForFunction(
          (prev) =>
            document.querySelector("#training h2")?.textContent !== prev,
          title,
          { timeout: 4000 },
        );
      }
    }
    await page.getByText("Tutorial", { exact: true }).waitFor();
    assert.equal(
      await page.evaluate(() => localStorage.getItem("tidefront.tutorial.v1")),
      "63",
    );
    assert.deepEqual(errors, []);
  } catch (error) {
    await page.screenshot({ path: "/tmp/tut-error.jpg" });
    throw error;
  }
} finally {
  await browser.close();
}
