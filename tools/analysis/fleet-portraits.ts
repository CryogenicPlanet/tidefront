// Offline inspection of the exact chart-room meshes in a separate light rig.
import { chromium } from "playwright";
import { resolve } from "node:path";
import { mkdir } from "node:fs/promises";
const folder = resolve(process.argv[2] ?? "/tmp/tidefront-portraits");
await mkdir(folder, { recursive: true });
const result = await Bun.build({
  entrypoints: ["tools/analysis/portrait-scene.ts"],
  target: "browser",
});
if (!result.success) throw result.logs;
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 820 } });
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await p.setContent("<style>body{margin:0}</style>");
  await p.addScriptTag({
    content: await result.outputs[0].text(),
    type: "module",
  });
  await p.waitForFunction(() => "portrait" in window);
  if (process.env.PORTRAIT_SKY) {
    const sky = Bun.file(process.env.PORTRAIT_SKY);
    await p.evaluate(
      (url) => (window as any).backdrop(url),
      "data:" +
        sky.type +
        ";base64," +
        Buffer.from(await sky.arrayBuffer()).toString("base64"),
    );
  }
  for (const mode of process.argv.length > 3
    ? process.argv.slice(3)
    : [
        "carrier",
        "liveries",
        "battleship",
        "fleet",
        "air",
        "overhead",
        "red",
        "jet-multi",
        "jet-v",
        "jet-bank",
      ]) {
    console.log(
      mode,
      await p.evaluate((m) => (window as any).portrait(m), mode),
    );
    if (errors.length) throw new Error(errors.join("\n"));
    await p.screenshot({ path: resolve(folder, mode + ".png") });
  }
} finally {
  await browser.close();
}
