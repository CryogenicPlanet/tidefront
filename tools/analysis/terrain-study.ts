// Compare fixed views with the gameplay landscape and lighting.
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const destination = resolve(process.argv[2] ?? "/tmp/terrain-study");
await mkdir(destination, { recursive: true });
const bundle = await Bun.build({
  entrypoints: ["tools/analysis/terrain-scene.ts"],
  target: "browser",
});
if (!bundle.success) throw bundle.logs;
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.setContent("<style>body{margin:0}</style>");
  await page.addScriptTag({
    content: await bundle.outputs[0].text(),
    type: "module",
  });
  await page.waitForFunction(() => "terrainStudy" in window);
  for (const name of [
    "ridge",
    "woods",
    "coast",
    "map",
    "beach",
    "massif",
    "summit",
  ]) {
    console.log(name, await page.evaluate((n) => window.terrainStudy(n), name));
    if (errors.length) throw new Error(errors.join("\n"));
    await page.screenshot({ path: resolve(destination, name + ".png") });
  }
} finally {
  await browser.close();
}
