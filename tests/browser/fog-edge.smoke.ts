import assert from "node:assert/strict";
import { chromium } from "playwright";

// Fly the AWACS north of a first-row carrier. Its screen position is fully
// over the opaque map boundary, even though the patrol center is in bounds.
const bundle = await Bun.build({
  entrypoints: ["./src/client/render/archipelago.ts"],
  target: "browser",
  format: "iife",
  plugins: [
    {
      name: "edge-patrol",
      setup(build) {
        build.onLoad({ filter: /\/archipelago\.ts$/ }, async ({ path }) => ({
          loader: "ts",
          contents:
            (await Bun.file(path).text()) +
            `
          import { create as match } from "../../game/isles";
          const state = match("domination");
          const home = state.units.find(u => !u.team && u.kind==="carrier");
          const plane = state.air.fighters.find(f => !f.team && f.model==="awacs");
          const tile = state.grid.tiles[state.grid.id(50, 0)];
          home.x = tile.x;
          home.z = tile.z;
          plane.home = home.id;
          state.time = 1.5*Math.PI/0.62;
          const scene = board(state, "low");
          scene.center(tile.x, tile.z);
          scene.magnify(2);
          function capture() {
            scene.draw(1, 1/60, state.time, true);
            const copy = document.createElement("canvas").getContext("2d");
            copy.canvas.width = innerWidth;
            copy.canvas.height = innerHeight;
            copy.drawImage(scene.canvas,0,0);
            return copy;
          }
          const before = capture();
          plane.orbit = {start:0, challenged:-1, origin:tile, patrol:null};
          const after = capture();
          const pos = scene.planePosition(plane.id);
          const p = scene.project(pos.x,pos.z,pos.y);
          const crop = ctx => ctx.getImageData(p.x-40,p.y-40,80,80).data;
          const a = crop(before), b = crop(after);
          window.corners = [];
          for (const col of [0,state.grid.width-1]) {
            for (const row of [0,state.grid.height-1]) {
              const corner = state.grid.tiles[state.grid.id(col,row)];
              scene.recenter(corner.x,corner.z);
              const ctx = capture();
              const pixels = ctx.getImageData(480,240,320,320).data;
              let brass = 0;
              for(let i=0;i<pixels.length;i+=4) {
                if(pixels[i]>210 && pixels[i+1]>150 && pixels[i+2]<125) brass++;
              }
              window.corners.push(brass);
            }
          }
          window.changed = b.filter((v,i)=>Math.abs(v-a[i])>30).length;
        `,
        }));
      },
    },
  ],
});
assert.ok(bundle.success);
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  page.on("pageerror", (e) => console.error(e.message));
  await page.addScriptTag({ content: await bundle.outputs[0].text() });
  const changed = await page.evaluate(() => Reflect.get(window, "changed"));
  assert.ok(
    changed > 80,
    `Expected visible aircraft over the map edge, got ${changed} changed channels`,
  );
  const corners: number[] = await page.evaluate(() =>
    Reflect.get(window, "corners"),
  );
  assert.ok(
    corners.every((n) => n > 30),
    `Missing chart corners: ${corners.join(", ")}`,
  );
  console.log("AWACS visible above fog at the northern edge", changed);
} finally {
  await browser.close();
}
