import { chromium } from "playwright";
import { mkdir, readFile } from "node:fs/promises";
const bundle = await Bun.build({
  entrypoints: ["tools/analysis/runway-scene.ts"],
  target: "browser",
  plugins: [
    {
      name: "close-up",
      setup(b) {
        b.onLoad({ filter: /archipelago\.ts$/ }, async ({ path }) => ({
          loader: "ts",
          contents: (await readFile(path, "utf8")).replace(
            "chart ? 32 : wide",
            "chart ? 256 : wide",
          ),
        }));
      },
    },
  ],
});
if (!bundle.success) throw bundle.logs;
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 640 } });
  const errors: Error[] = [];
  page.on("pageerror", (e) => errors.push(e));
  await page.setContent("<style>body{margin:0}</style>");
  await page.addScriptTag({
    content: await bundle.outputs[0].text(),
    type: "module",
  });
  await page.waitForFunction(() => "runwayFrame" in window);
  for (const [slot, name] of ["interceptor", "multirole", "bomber"].entries()) {
    const folder = (process.argv[2] ?? "/tmp/tf-runway") + "/" + name;
    await mkdir(folder, { recursive: true });
    for (let n = 0; n < 180; n++) {
      const data = await page.evaluate(
        ([i, j]) => window.runwayFrame(i, j),
        [slot, n],
      );
      if (errors.length) throw errors[0];
      await Bun.write(folder + "/" + n + ".jpg", Buffer.from(data, "base64"));
    }
    const task = Bun.spawn([
      "ffmpeg",
      "-loglevel",
      "error",
      "-y",
      "-framerate",
      "30",
      "-i",
      folder + "/%d.jpg",
      "-pix_fmt",
      "yuv420p",
      "-crf",
      "15",
      folder + ".mp4",
    ]);
    if (await task.exited) throw Error("encoding");
    console.log(name);
  }
} finally {
  await browser.close();
}
