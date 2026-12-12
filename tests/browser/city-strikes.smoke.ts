// Browser-only fixture. Keep production maps and starting economies intact.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const bundle = await Bun.build({
  entrypoints: ["./src/client/islands.ts"],
  target: "browser",
  plugins: [
    {
      name: "two-visible-targets",
      setup(build) {
        build.onLoad({ filter: /\/islands\.ts$/ }, async ({ path }) => ({
          loader: "ts",
          contents: (await Bun.file(path).text()).replace(
            "view = board(g);",
            `view = board(g);
 if (location.hash === "#boundary") {
   const ship=g.units.find(v=>!v.team&&v.kind==="cruiser");
   const target=g.units.find(v=>v.team&&v.kind==="destroyer");
   g.time=9.95;
   g.units=[ship,target];
   target.x=ship.x+5;
   target.z=ship.z;
   target.stance="hold";
 } else {
 const capital=g.cities[0],origin=g.grid.tiles[capital.tile];
 g.cash[0]=location.hash==="#funded" ? 500 : 0;
 if (location.hash==="#only") g.units=g.units.filter(u=>u.team===1);
 capital.buildings.push("battery","walls");
 const testShips=g.units.filter(v=>v.team===1&&v.kind==="destroyer");
 testShips.slice(0,2).forEach((v,i)=>{v.x=origin.x+5;v.z=origin.z+(i?3:-3);}); }`,
          ),
        }));
      },
    },
  ],
});
assert.ok(bundle.success);
const code = await bundle.outputs[0].text();
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1340, height: 800 },
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(9000);
  await page.route("**/assets/islands-*.js", (r) =>
    r.fulfill({
      contentType: "application/javascript",
      body: code,
    }),
  );
  await page.goto("http://localhost:4174/islands.html?mission=domination");
  const ui = (q: string) => page.locator(q);
  const enter = () => page.keyboard.press("Enter");
  // Strike prompts precede routine orders even with no money for production.
  assert.match(await ui("#go").innerText(), /Air strike · 8/);
  assert.match((await ui("#go").getAttribute("title")) ?? "", /Haven/);
  await enter();
  await ui('[data-city-range="air"]').waitFor({ state: "attached" });
  assert.match(await ui("#go").innerText(), /Missile strike · 7/);
  await ui("#actions .attacking").first().click();
  await ui('[data-city-order="air"]').waitFor({ state: "attached" });
  await ui("#go").click();
  await ui('[data-city-range="battery"]').waitFor({ state: "attached" });
  await enter();
  assert.match(await ui("#go").innerText(), /Next unit · 5/);
  assert.equal(await ui('[data-city-order="battery"]').count(), 0);
  await page.reload();
  await ui(".city.blue").filter({ hasText: "↗ Strike" }).first().click();
  await ui('[data-city-preview="air"]').first().waitFor();
  for (const kind of ["air", "battery"]) {
    assert.equal(await ui(`[data-city-preview="${kind}"]`).count(), 2);
    assert.match(await ui(`[data-strike="${kind}"]`).innerText(), /2 targets/i);
  }
  await page.screenshot({ path: "/tmp/tide-city-preview.png" });
  await ui("[data-coastal]").waitFor();
  await ui('[data-strike="air"]').click();
  await ui("[data-city-range]").waitFor();
  assert.equal(await ui('[data-city-preview="battery"]').count(), 0);
  assert.equal(await ui('[data-city-preview="air"]').count(), 2);
  await page.keyboard.press("Enter");
  assert.ok(await ui("#go").isDisabled());
  assert.equal(await ui("[data-city-target]").count(), 2);
  await ui(".strikeTarget").first().click();
  await ui('[data-city-order="air"]').waitFor();
  await ui('[data-strike="battery"]').click();
  await ui("#actions .attacking").last().click();
  await ui('[data-city-order="battery"]').waitFor();
  assert.equal(await ui("[data-city-preview]").count(), 0);
  assert.doesNotMatch(await ui(".city.blue").first().innerText(), /↗ Strike/);
  await ui('[aria-label="Cancel Air strike"]').click();
  await ui('[data-city-order="air"]').waitFor({ state: "detached" });
  await ui('[data-strike="air"]').click();
  await page.keyboard.press("Escape");
  await ui('[data-city-preview="air"] .strikeTip').last().click();
  await ui('[data-city-order="air"]').waitFor();
  await page.screenshot({ path: "/tmp/tide-city-strike.png" });
  await ui("#endEarly").click();
  await ui("#recap").click();
  assert.match(await ui("#events").innerText(), /Air strike launched/);
  assert.match(await ui("#events").innerText(), /Missile strike launched/);
  await page.reload();
  await ui(".city.blue").first().click();
  await ui("#live").click();
  await ui("#go").click();
  await ui('[data-strike="battery"]').click();
  assert.match(await ui("#phase").innerText(), /Paused/);
  await ui("#actions .attacking").first().click();
  assert.match(await ui("#go").innerText(), /Play/);
  await page.goto(
    "http://localhost:4174/islands.html?mission=domination&fixture=2#funded",
  );
  assert.match(await ui("#go").innerText(), /Air strike · 9/);
  await enter();
  await ui("#actions .attacking").first().click();
  await ui('[aria-label="Cancel Air strike"]').click();
  assert.match(await ui("#go").innerText(), /Air strike · 9/);
  await enter();
  await enter();
  await ui("#actions .attacking").last().click();
  for (let i = 0; i < 6; i++) await enter();
  assert.match(await ui("#go").innerText(), /Next city · 1/);
  await enter();
  await ui(".productionTabs").waitFor();
  assert.match(await ui("#go").innerText(), /End turn/);
  await page.goto(
    "http://localhost:4174/islands.html?mission=domination&fixture=3#only",
  );
  assert.match(await ui("#go").innerText(), /Air strike · 2/);
  await enter();
  await enter();
  assert.match(await ui("#go").innerText(), /End turn/);
  await enter();
  await ui("#go:enabled").waitFor();
  assert.match(await ui("#phase").innerText(), /Turn 2/);
  await page.goto(
    "http://localhost:4174/islands.html?mission=domination&fixture=1#boundary",
  );
  await ui("#endEarly").click();
  await ui("[data-missile]").waitFor({ state: "attached" });
  assert.ok(await ui("#go").isDisabled());
  await page.keyboard.press("Enter");
  await ui("#go:enabled").waitFor();
  assert.equal(await ui("[data-missile]").count(), 0);
  assert.match(await ui("#phase").innerText(), /Turn 2/);
  assert.deepEqual(errors, []);
  console.log(
    "Both city orders launched after targeting, cancellation and reassignment.",
  );
} finally {
  await browser.close();
}
