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
      if (n === 1) {
        assert.equal(await page.locator(".pin.city.blue").count(), 0);
        assert.equal(await page.locator(".pin.city").count(), 0);
      }
      for (let i = 0; i < 24; i++) {
        await page.waitForFunction(
          () =>
            document.querySelector("#training h2")?.textContent !==
              "Watch the turn unfold" &&
            document.querySelector("#training") !== null,
        );
        const title = await page.locator("#training h2").innerText();
        console.log(n, i, title);
        if (
          n === 2 &&
          (title === "Select Haven" || title === "Open Buildings")
        ) {
          const cash = page.locator("#cash");
          await cash.waitFor();
          assert.equal(
            (await cash.innerText()).replace(/\s/g, ""),
            title === "Select Haven" ? "◆250+4/turn" : "◆231+5/turn",
          );
        }
        if (n === 2 && title === "Upgrade to level 3")
          assert.equal(
            await page
              .locator("#actions .productionTabs")
              .getByText("Buildings")
              .count(),
            0,
          );
        if (process.env.SHOTS)
          await page.screenshot({ path: "/tmp/tut-" + n + "-" + i + ".jpg" });
        if (await page.locator(".lesson-next").count()) {
          await page.locator(".lesson-next").click();
          break;
        }
        const btn = page
          .locator("[data-guide], #lesson-target:visible")
          .first();
        if (n === 1) {
          assert.equal(
            title,
            [
              "Look around",
              "Change your view",
              "Find your ship again",
              "Select your destroyer",
              "Plot a course",
              "Carry out your move",
            ][i],
          );
          if (i === 0) {
            await page.keyboard.press("=");
            await page.keyboard.press("ArrowRight");
          } else if (i === 1) {
            for (let n = 0; n < 9; n++) await page.keyboard.press("=");
          } else if (i === 2) await page.keyboard.press("Home");
          else if (i === 5) await page.keyboard.press("Enter");
          else await btn.click();
        } else {
          if (title === "Both slots are busy")
            assert.equal(await page.locator(".productionJob").count(), 2);
          await btn.click({ timeout: 2500 });
        }
        await page.waitForFunction(
          (prev) =>
            document.querySelector("#training h2")?.textContent !== prev,
          title,
          { timeout: 4000 },
        );
      }
    }
    await page.locator("#briefing:popover-open").waitFor();
    // Clicking outside the briefing at the former lesson button must not skip turn one.
    const early = await page.locator("#endEarly").boundingBox();
    assert(early);
    await page.mouse.click(early.x + early.width / 2, early.y + early.height / 2);
    await page.locator("#briefing").waitFor({ state: "hidden" });
    await page.waitForTimeout(150);
    assert.match(await page.locator("#phase").innerText(), /Planning\s+Turn 1/i);
    assert(page.url().includes("guided=1"));
    assert(page.url().includes("size=compact"));
    assert(page.url().includes("ports=13"));
    assert(!page.url().includes("tutorial="));
    assert.equal(
      await page.evaluate(() => localStorage.getItem("tidefront.tutorial.v1")),
      "63",
    );
    await page.goto("https://lab.invalid/");
    await page.getByText("Tutorial", { exact: true }).click();
    await page.getByRole("link", { name: "Practice match" }).click();
    await page.waitForURL("**guided=1");
    await page.locator(".unit.blue[data-suggested]").waitFor();
    assert.deepEqual(errors, []);
  } catch (error) {
    await page.screenshot({ path: "/tmp/tut-error.jpg" });
    throw error;
  }
} finally {
  await browser.close();
}
