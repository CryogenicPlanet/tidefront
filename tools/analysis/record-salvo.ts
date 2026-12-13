import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
const wing = process.argv[2];
const close = wing === "recoil";
const encounter = wing === "pair" || wing === "escort" || wing === "defense";
const result = await Bun.build({
  entrypoints: [
    wing === "torpedo"
      ? "tools/analysis/torpedo-scene.ts"
      : wing === "pass"
        ? "tools/analysis/bomber-pass.ts"
        : encounter
          ? "tools/analysis/intercept-scene.ts"
          : wing && !close && wing !== "realtime"
            ? "tools/analysis/wing-scene.ts"
            : "tools/analysis/salvo-scene.ts",
  ],
  target: "browser",
});
if (!result.success) throw result.logs;
const browser = await chromium.launch({ channel: "chrome" });
const dir = "/tmp/tide-" + (wing || "salvo");
await mkdir(dir, { recursive: true });
try {
  const p = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  p.on("pageerror", console.error);
  p.on("console", (m) => console.log(m.text().slice(0, 140)));
  await p.setContent(
    "<title>" +
      (wing ?? "salvo") +
      "</title><style>body{margin:0;overflow:hidden}</style>",
  );
  await p.addScriptTag({
    content: await result.outputs[0].text(),
    type: "module",
  });
  await p.waitForFunction(() => "paint" in window, undefined, {
    timeout: 3000,
  });
  if (process.env.CLEAN)
    await p.addStyleTag({
      content: "canvas:last-of-type:not(:only-of-type){display:none}",
    });
  for (const i of process.env.DRAFT
    ? encounter
      ? [0, 69, 104, 146, 184, 217, 248, 266, 274, 286, 322, 357, 398, 445, 499]
      : [0, 50, 77, 84, 146]
    : Array.from(
        {
          length:
            wing === "pass"
              ? 410
              : encounter
                ? 500
                : wing === "bomber"
                  ? 349
                  : wing === "interceptor"
                    ? 337
                    : 198,
        },
        (_, i) => i,
      )) {
    await p.evaluate((n) => (window as any).paint(n), i);
    await p.screenshot({ path: dir + "/" + i + ".jpg", quality: 95 });
  }
} finally {
  await browser.close();
}
