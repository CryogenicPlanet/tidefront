// Fixture-only changes let the real engine decide a defeat between turn
// boundaries. No debug behavior is included in the shipped build.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { resolve } from "node:path";

const dist = resolve(process.env.TIDEFRONT_DIST ?? "service/dist");
const bundle = await Bun.build({
  entrypoints: ["./src/client/main.tsx"],
  target: "browser",
  plugins: [
    {
      name: "last-stand-fixture",
      setup(build) {
        build.onLoad({ filter: /\.css$/ }, () => ({
          loader: "js",
          contents: "",
        }));
        build.onLoad({ filter: /\/islands\.ts$/ }, async ({ path }) => {
          const source = await Bun.file(path).text();
          const hook = 'tick(g, 0.05, "turn");';
          assert(source.includes(hook));
          return {
            loader: "ts",
            contents: source.replace(
              hook,
              `
          if (g.time >= 3.5) g.op.contest.capitals[0].team = 1;
          ${hook}
        `,
            ),
          };
        });
      },
    },
  ],
});
assert(bundle.success);
const code = await bundle.outputs[0].text();
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const width of [320, 390, 1366]) {
    const touch = width < 500;
    const page = await browser.newPage({
      hasTouch: touch,
      isMobile: touch,
      viewport: { width, height: width === 320 ? 568 : 840 },
    });
    page.setDefaultTimeout(10000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "https://lab.invalid") return route.abort();
      if (/^\/assets\/index-.*\.js$/.test(url.pathname))
        return route.fulfill({
          body: code,
          contentType: "application/javascript",
        });
      const path = resolve(
        dist,
        "." + (url.pathname === "/" ? "/index.html" : url.pathname),
      );
      return path.startsWith(dist + "/")
        ? route.fulfill({ path })
        : route.abort();
    });
    await page.goto(
      "https://lab.invalid/?mission=domination&format=survival&starts=varied&size=compact&ports=13&seed=42",
    );
    await page.locator("#briefing:popover-open").waitFor();
    await page.getByText("Start planning", { exact: true }).click();
    await page.locator(".city.blue").first().waitFor();
    assert(
      await page
        .locator(".goal")
        .evaluate((e) => e.scrollWidth <= e.clientWidth),
    );
    assert.equal(await page.locator("#objective").innerText(), "0:00");
    if (process.env.SHOTS)
      await page.screenshot({ path: "/tmp/last-stand-" + width + ".png" });
    await page.getByRole("button", { name: /Show raider zone/ }).click();
    await page.waitForFunction(() => {
      const box = document
        .querySelector("[data-raider-zone]")
        ?.getBoundingClientRect();
      return (
        box &&
        box.x >= 0 &&
        box.y >= 0 &&
        box.right <= innerWidth &&
        box.bottom <= innerHeight
      );
    });
    await page.locator("#home").click();
    await page.keyboard.press("Shift+Enter");
    const report = page.locator("dialog[open]");
    await report.waitFor();
    assert.equal(await report.locator("h1").innerText(), "0:03");
    assert.doesNotMatch(
      await report.innerText(),
      /\bVP\b|Victory points|star port/i,
    );
    await report.locator("[data-reveal]").click();
    assert.match(await page.locator("#revealResult").innerText(), /0:03/);
    assert.deepEqual(errors, []);
    await page.close();
    console.log("PASS Last Stand", width);
  }
} finally {
  await browser.close();
}
