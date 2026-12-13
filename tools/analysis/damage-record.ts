// bun tools/analysis/damage-record.ts [frigate ...]  (DRAFT=1 for stills)
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import { once } from "node:events";
const names = process.argv.slice(2);
const dir = "../.art-previews/tidefront/losses/damage";
await mkdir(dir, { recursive: true });
const bundle = await Bun.build({
  entrypoints: ["tools/analysis/damage-scene.ts"],
  target: "browser",
});
if (!bundle.success) throw bundle.logs;
const browser = await chromium.launch({ channel: "chrome" });
const fps = 24;
const draft = process.env.DRAFT;
try {
  for (const kind of names.length
    ? names
    : [
        "frigate",
        "destroyer",
        "cruiser",
        "battleship",
        "supply",
        "landing",
        "carrier",
        "submarine",
        "submerged",
        "tank",
        "embarked",
        "interceptor",
        "bomber",
        "multirole",
        "awacs",
      ]) {
    const page = await browser.newPage({
      viewport: { width: 960, height: 540 },
    });
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));
    page.on("console", (m) => {
      if (m.type() === "error") console.error(m.text().slice(0, 500));
    });
    await page.setContent("<style>body{margin:0}</style>");
    await page.evaluate((name) => (document.title = name), kind);
    await page.addScriptTag({
      content: await bundle.outputs[0].text(),
      type: "module",
    });
    await page.waitForFunction(() => "damageFrame" in window, undefined, {
      timeout: 15000,
    });
    const path = dir + "/" + kind + "-light-then-heavy";
    const encoder = draft
      ? null
      : spawn(
          "ffmpeg",
          [
            "-loglevel",
            "error",
            "-y",
            "-f",
            "image2pipe",
            "-framerate",
            String(fps),
            "-vcodec",
            "mjpeg",
            "-i",
            "-",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-preset",
            "veryfast",
            "-crf",
            "16",
            "-movflags",
            "+faststart",
            path + ".mp4",
          ],
          { stdio: ["pipe", "ignore", "inherit"] },
        );
    for (let n = 0; n < fps * 7; n++) {
      const frame = await page.evaluate(
        ([n, fps]) => {
          if (
            "damageFrame" in window &&
            typeof window.damageFrame === "function"
          )
            return String(window.damageFrame(n, fps));
          throw Error("missing board");
        },
        [n, fps],
      );
      const bytes = Buffer.from(frame, "base64");
      if (encoder) {
        if (!encoder.stdin.write(bytes)) await once(encoder.stdin, "drain");
      } else if ([22, 83, 158].includes(n))
        await Bun.write("/tmp/damage-" + kind + n + ".jpg", bytes);
    }
    if (encoder) {
      encoder.stdin.end();
      const [code] = await once(encoder, "exit");
      if (code !== 0) throw Error("ffmpeg " + code);
    }
    if (errors.length) throw new AggregateError(errors, kind);
    console.log(kind);
    await page.close();
  }
} finally {
  await browser.close();
}
