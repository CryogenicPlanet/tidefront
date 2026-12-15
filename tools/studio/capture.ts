// Headless prototype capture using the real core renderer (board()).
// Usage: bun run studio:shot [outDir] [scenario ...]
// Example: bun run studio:shot /tmp/studio fleet unit:drone unit:battleship port:4
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const destination = resolve(process.argv[2] ?? "/tmp/tidefront-studio");
const scenarios =
  process.argv.length > 3
    ? process.argv.slice(3)
    : ["fleet", "combat", "unit:drone", "unit:battleship", "port:4"];

await mkdir(destination, { recursive: true });
const bundle = await Bun.build({
  entrypoints: ["tools/studio/scene.ts"],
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
  await page.setContent("<style>body{margin:0;overflow:hidden}</style>");
  await page.evaluate(() => {
    (window as { __STUDIO_HEADLESS__?: boolean }).__STUDIO_HEADLESS__ = true;
  });
  await page.addScriptTag({
    content: await bundle.outputs[0].text(),
    type: "module",
  });
  await page.waitForFunction(() => "studio" in window);
  const toolbarCount = await page.evaluate(
    () => document.querySelectorAll("aside").length,
  );
  if (toolbarCount !== 0)
    throw new Error("Expected headless studio without toolbar");
  for (const id of scenarios) {
    const info = await page.evaluate(
      (scenario) =>
        window.studio.show(scenario, { quality: "high", advanceSec: 0.6 }),
      id,
    );
    if (errors.length) throw new Error(errors.join("\n"));
    const filename = id.replace(/[^a-z0-9_-]+/gi, "-") + ".png";
    await page.screenshot({ path: resolve(destination, filename) });
    console.log(`${info.id} -> ${resolve(destination, filename)}`);
  }
} finally {
  await browser.close();
}
