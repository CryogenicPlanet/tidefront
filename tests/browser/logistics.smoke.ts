import { chromium } from "playwright";
import assert from "node:assert/strict";
const bundle = await Bun.build({
  entrypoints: ["./src/client/main.tsx"],
  target: "browser",
  plugins: [
    {
      name: "damaged-fleet",
      setup(build) {
        build.onLoad({ filter: /\/islands\.ts$/ }, async ({ path }) => ({
          loader: "ts",
          contents: (await Bun.file(path).text()).replace(
            "view = board(g);",
            `view = board(g);
 g.cash[0]=150;
 g.units[1].hp=55;
 g.cities[0].buildings.push("shipyard");
 const reef=g.cities.find(c=>c.name==="Reef");
 reef.team=0; reef.level=2; reef.buildings=["market"];
 const third=g.cities.find(c=>c.name==="Atlas");
 third.team=0;
 g.time=0.05;
 tick(g,0.05);
 g.time=0;
 if(location.hash==="#fleet"){
   const [leader,escort,,,cruiser,,enemy]=g.units;
   g.units=[leader,escort,cruiser,enemy];
   cruiser.reloadAt=8;
   for(const [ship,x,z] of [[escort,13,34],[cruiser,13,38],[enemy,15,34]]){
     const tile=g.grid.tiles[g.grid.id(x,z)];
     ship.x=tile.x;ship.z=tile.z;
   }
   g.time=0.05;
   enemy.stance="hold";
   setLeader(g,escort,leader);
   setLeader(g,cruiser,leader);
 }
 `,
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
  page.setDefaultTimeout(8000);
  await page.route("**/assets/index-*.js", (r) =>
    r.fulfill({ contentType: "application/javascript", body: code }),
  );
  await page.goto(
    "https://tidefront.localhost/islands.html?mission=domination",
  );
  const ui = (s: string) => page.locator(s);
  const action = (text: string) =>
    ui("#actions button").filter({ hasText: text }).first();
  const ship = (name: string) =>
    ui(".unit.blue").filter({ hasText: name }).first();
  await ui(".city.blue").filter({ hasText: "Reef" }).click();
  await ui(".hubStatus").filter({ hasText: "2 partners" }).waitFor();
  assert.match(((await ui("#selection").textContent()) ?? ""), /\+5 trade/);
  assert.equal(await ui(".lane").count(), 2);
  await ui(".city.blue").filter({ hasText: "Haven" }).click();
  await ui("[data-yard]").waitFor();
  const awacs = ui("#hangar .planeRow").filter({ hasText: "AWACS" });
  await action("Buildings").click();
  assert.match(await action("Shipyard").innerText(), /Built/);
  await ship("Destroyer").click();
  await ui(".healing").waitFor();
  await action("Stop & repair").click();
  assert.match(await ui(".healing").innerText(), /turn end/);
  await ship("Carrier").click();
  await action("Form fleet").click();
  await ui("[data-fleet-radius]").waitFor();
  await ui("[data-fleet-link]").first().waitFor({ state: "attached" });
  assert.equal(await ui("[data-fleet-link]").count(), 3);
  await page.screenshot({ path: "/tmp/tide-fleet-link.png" });
  await ui("#endEarly").click();
  await ui("#go:enabled").waitFor();
  await ship("Carrier").click();
  assert.match(await ui(".fleetStatus").innerText(), /\+9 AA/);
  await ui('[data-blockade="fleet"]').waitFor({ state: "attached" });
  await ui("#fleetEmissionMode").click();
  await ui('#fleetEmissionModeMenu [data-value="quiet"]').click();
  await ui('[data-blockade="fleet"]').waitFor({ state: "detached" });
  assert.match(await ui(".signalReadout").innerText(), /Contact 3 hexes/);
  await ui("#fleetEmissionMode").click();
  await ui('#fleetEmissionModeMenu [data-value="radar"]').click();
  await ui('[data-blockade="fleet"]').waitFor({ state: "attached" });
  await page.screenshot({ path: "/tmp/tide-fleet-formed.png" });
  await awacs.getByText("Launch", { exact: true }).click();
  await ui("[data-awacs]").waitFor();
  await ui("#endEarly").click();
  await ui("#go:enabled").waitFor();
  await ship("Carrier").click();
  await ui("[data-awacs-vision]").waitFor({ state: "attached" });
  await page.screenshot({ path: "/tmp/tide-awacs.png" });
  assert.match(await ui("#hangar").innerText(), /3 fighters · up to 75 damage/);
  await awacs.getByText("Move", { exact: true }).click();
  await page.mouse.move(807, 412);
  await ui("[data-patrol-limit]").waitFor({ state: "attached" });
  await ui("[data-patrol-preview]").waitFor({ state: "attached" });
  await page.mouse.click(807, 412);
  await ui("[data-patrol-route]").waitFor({ state: "attached" });
  await ui("#endEarly").click();
  await ui("#go:enabled").waitFor();
  await ui("[data-patrol-route]").waitFor({ state: "detached" });
  await page.keyboard.press("Escape");
  await ui("[data-awacs]").click();
  await action("Cancel patrol").click();
  await awacs.getByText("Recall", { exact: true }).click();
  await ui("[data-awacs]").waitFor({ state: "detached" });
  await action("Release fleet").click();
  await ui("[data-fleet-link]").first().waitFor({ state: "detached" });
  await page.goto(
    "https://tidefront.localhost/islands.html?mission=domination&scenario=linked#fleet",
  );
  const enemy = ui(".unit.red").first();
  await ship("Cruiser").click();
  await action("Missile strike").click();
  await enemy.click();
  await action("Edit order").click();
  await action("Leave fleet").waitFor();
  await action("Fleet attack").click();
  await ui("[data-fleet-target]")
    .filter({ hasText: "3 ships · Missile 8s" })
    .waitFor({ state: "attached" });
  await enemy.click();
  assert.match(await ui("#message").innerText(), /Fleet attack · 3 ships/);
  await ship("Carrier").click();
  await action("Fleet attack").waitFor();
  assert.equal(await ui("[data-fleet-link]").count(), 2);
  await action("Fleet attack").click();
  await action("Release fleet").click();
  await action("Form fleet").waitFor();
  await ui("[data-fleet-target]").first().waitFor({ state: "detached" });
  assert.deepEqual(errors, []);
  console.log(
    "Verified hub trade, repairs, AWACS patrol, individual and fleet attacks, and fleet release.",
  );
} finally {
  await browser.close();
}
