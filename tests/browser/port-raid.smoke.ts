// Keep the real starting fleet and map. Turn one nearby neutral port into a
// defended enemy airfield in the browser bundle only, before the board mounts.
import { chromium, type Locator } from "playwright";
import assert from "node:assert/strict";

const bundle = await Bun.build({
  entrypoints: ["./src/client/main.tsx"],
  target: "browser",
  plugins: [
    {
      name: "port-raid-fixture",
      setup(build) {
        build.onLoad({ filter: /\.css$/ }, () => ({
          loader: "js",
          contents: "",
        }));
        build.onLoad({ filter: /\/islands\.ts$/ }, async ({ path }) => {
          const source = await Bun.file(path).text();
          const hook = "const { tiles, nearest } = g.grid;";
          assert.ok(source.includes(hook));
          return {
            loader: "ts",
            contents: source
              .replace(
                hook,
                `
              ${hook}
              const enemy = g.cities.find(c => c.name === "Breaker");
              const cruiser = g.units.find(u => !u.team && u.kind === "cruiser");
              // Bring the cruiser into the same phone-sized viewport as the port.
              const port = tiles[enemy.tile];
              const distance = p => Math.hypot(p.x - port.x, p.z - port.z + 6);
              const sea = tiles.filter(t => !t.land).sort((a,b) => distance(a)-distance(b))[0];
              cruiser.x = sea.x;
              cruiser.z = sea.z;
              enemy.team = 1;
              enemy.level = 2;
              enemy.buildings.push("walls");
              g.op.seats[0].intel.ports.set(enemy.tile, {team: 1, level: 2});
              window.readRaidOrder = () => portTarget(g, cruiser.target)?.site ?? null;
            `,
              )
              .replace(
                "cleanups.push(() => view.dispose());",
                "view.center(port.x, port.z); cleanups.push(() => view.dispose());",
              ),
          };
        });
      },
    },
  ],
});
assert.ok(bundle.success);
const code = await bundle.outputs[0].text();
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const touch of [false, true]) {
    const page = await browser.newPage({
      hasTouch: touch,
      isMobile: touch,
      viewport: touch
        ? { width: 390, height: 844 }
        : { width: 1440, height: 900 },
    });
    const press = (locator: Locator) =>
      touch ? locator.tap() : locator.click();
    page.setDefaultTimeout(7000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/assets/index-*.js", (route) =>
      route.fulfill({ contentType: "application/javascript", body: code }),
    );
    await page.route("**/playtest*", (route) => route.fulfill({ status: 204 }));
    await page.goto(
      "https://tidefront.localhost/islands.html?mission=domination&seed=1",
    );
    await page.locator(".city.blue").first().waitFor();
    if (await page.locator("#briefing:popover-open").count())
      await page.keyboard.press("Escape");
    await press(page.locator('.unit.blue[data-text^="Cruiser"]'));
    await press(
      page.locator("#actions button").filter({ hasText: /Missile/i }),
    );
    await page.locator("[data-port-target]").first().waitFor();
    const port = page.locator(".city.red").filter({ hasText: "Breaker" });
    await press(port);
    const panel = page.locator("#portStrike:popover-open");
    await panel.waitFor();
    assert.match(await panel.innerText(), /Known cover/i);
    assert.match(await panel.innerText(), /Port AA \d+/i);
    assert.ok(await panel.locator("#strike-walls").isEnabled());
    assert.ok(await panel.locator("#strike-runway").isEnabled());
    const read = () =>
      page.evaluate(() =>
        (
          window as Window & { readRaidOrder?: () => string | null }
        ).readRaidOrder?.(),
      );
    assert.equal(await read(), null);
    await press(panel.getByRole("button", { name: "Close port details" }));
    await panel.waitFor({ state: "detached" });
    assert.equal(await read(), null);
    await press(port);
    await press(panel.locator("#strike-runway"));
    await panel.waitFor({ state: "detached" });
    assert.equal(await read(), "runway");
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      "PASS",
      touch ? "phone" : "desktop",
      "cruiser inspects, cancels and queues a runway strike",
    );
  }
} finally {
  await browser.close();
}
