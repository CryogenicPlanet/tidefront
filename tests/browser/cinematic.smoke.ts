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
    // Use an eligible desktop and an ineligible touch device regardless of
    // the machine running this test. Manual settings must outlive both.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "hardwareConcurrency", { value: 12 });
      Object.defineProperty(navigator, "deviceMemory", { value: 8 });
    });
    await start();
    const select = page.locator("#visualStyle");
    const initial = await page.evaluate(() => ({
      style: document.querySelector<HTMLSelectElement>("#visualStyle")!.value,
      camera: document.querySelector<HTMLSelectElement>("#battleCamera")!.value,
      backedOff: sessionStorage.getItem("tidefront.cinemaSlow") === "1",
      saved: localStorage.getItem("tidefront.visualStyle"),
    }));
    assert.equal(initial.saved, null);
    assert.equal(
      initial.style,
      mobile || initial.backedOff ? "standard" : "cinematic",
    );
    assert.equal(
      initial.camera,
      initial.style === "cinematic" ? "follow" : "manual",
    );
    await select.selectOption("cinematic");
    await draw();
    const trace = page.locator("#cinema-trace");
    assert(!(await trace.isChecked()));
    const terrain = page.locator("#cinema-terrainRays");
    assert(!(await terrain.isChecked()));
    await terrain.check();
    await draw();
    await trace.check();
    await draw();
    const sky = page.locator("#skyTime");
    assert.equal(await sky.inputValue(), "day");
    for (const phase of ["sunset", "cycle", "moon"]) {
      await sky.selectOption(phase);
      await draw();
    }
    for (const key of ["sun", "rays", "lighting", "weather"]) {
      const box = page.locator("#cinema-" + key);
      assert(await box.isChecked());
      await box.uncheck();
      await draw();
      if (key === "sun") assert(await sky.isDisabled());
      if (key !== "weather") await box.check();
    }
    await select.selectOption("standard");
    await draw();
    assert(await page.locator("#cinemaOptions").isHidden());
    await select.selectOption("cinematic");
    await draw();
    await start(false);
    assert.equal(await select.inputValue(), "cinematic");
    assert.equal(await sky.inputValue(), "moon");
    assert(await trace.isChecked());
    assert(await terrain.isChecked());
    await trace.uncheck();
    await draw();
    await terrain.uncheck();
    assert(!(await page.locator("#cinema-weather").isChecked()));
    await draw();
    await select.selectOption("standard");
    await start(false);
    assert.equal(await select.inputValue(), "standard");
    assert.equal(await page.locator("#battleCamera").inputValue(), "manual");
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
