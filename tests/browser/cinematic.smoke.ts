// Run after build:worker. Exercise shader changes on a running board, including
// returning to the original shadow target and restoring preferences on reload.
import { chromium, devices } from "playwright";
import assert from "node:assert/strict";
import { resolve, sep } from "node:path";

const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const mobile of [false, true]) {
    const page = await browser.newPage(
      mobile
        ? devices["iPhone 13"]
        : { viewport: { width: 1366, height: 768 } },
    );
    page.setDefaultTimeout(10000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error" || /GL_INVALID|WebGL: INVALID/.test(m.text()))
        errors.push(m.text());
    });
    const root = resolve("service/dist");
    if (!process.env.TIDEFRONT_URL)
      await page.route("**/*", (route) => {
        const u = new URL(route.request().url());
        const path = resolve(
          root,
          "." + (u.pathname === "/" ? "/index.html" : u.pathname),
        );
        if (u.origin !== "https://lab.invalid" || !path.startsWith(root + sep))
          return route.abort();
        return route.fulfill({ path });
      });
    const url = new URL(
      "/?mission=domination&seed=234&guided=1",
      process.env.TIDEFRONT_URL ?? "https://lab.invalid",
    );
    async function start(first = true) {
      await page.goto(url.href);
      if (first)
        await page.getByText("Start planning", { exact: true }).click();
      await page.locator("#logo").click();
    }
    const draw = () =>
      page.evaluate(
        () =>
          new Promise<void>((done) =>
            requestAnimationFrame(() => requestAnimationFrame(() => done())),
          ),
      );
    await start();
    const select = page.locator("#visualStyle");
    assert.equal(await select.inputValue(), "standard");
    await select.selectOption("cinematic");
    await draw();
    for (const key of ["sun", "rays", "lighting", "weather"]) {
      const box = page.locator("#cinema-" + key);
      assert(await box.isChecked());
      await box.uncheck();
      await draw();
      if (key !== "weather") await box.check();
    }
    await select.selectOption("standard");
    await draw();
    assert(await page.locator("#cinemaOptions").isHidden());
    await select.selectOption("cinematic");
    await draw();
    await start(false);
    assert.equal(await select.inputValue(), "cinematic");
    assert(!(await page.locator("#cinema-weather").isChecked()));
    await draw();
    assert.deepEqual(errors, []);
    console.log(
      mobile ? "touch" : "desktop",
      "lighting changes and reload passed",
    );
    await page.close();
  }
} finally {
  await browser.close();
}
