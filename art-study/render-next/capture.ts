import { chromium } from "playwright";
import { join } from "node:path";
import { mkdir } from "node:fs/promises";
const [tag = "next", ...views] = process.argv.slice(2);
const base = import.meta.dir;
const out = join(base, "images", tag);
await mkdir(out, { recursive: true });
const build = await Bun.build({
  entrypoints: [join(base, "demo.ts")],
  target: "browser",
  define: { STUDY_QUALITY: JSON.stringify(process.env.QUALITY ?? "ultra") },
  plugins: [
    {
      name: "instrument",
      setup(builder) {
        builder.onLoad(
          { filter: /\/render\/archipelago.ts$/ },
          async ({ path }) => {
            const source = await Bun.file(
              tag === "before"
                ? join(base, "../../src/client/render/archipelago.ts")
                : path,
            ).text();
            return {
              contents: source
                .replace(
                  "document.body.prepend(canvas);",
                  "window.renderer=renderer;document.body.prepend(canvas);",
                )
                .replace("chart ? 32 :", "chart ? 90 :"),
              loader: "ts",
            };
          },
        );
        if (tag === "before")
          builder.onLoad({ filter: /\/render\/.*\.ts$/ }, async ({ path }) => ({
            loader: "ts",
            contents: await Bun.file(
              path.replace(
                join(base, "src/client/render"),
                join(base, "../../src/client/render"),
              ),
            ).text(),
          }));
      },
    },
  ],
});
if (!build.success) throw Error(String(build.logs));
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-webgl", "--ignore-gpu-blocklist"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: Number(process.env.DPR ?? 1),
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e);
  });
  page.on("console", (m) => {
    if (m.type() === "error") {
      errors.push(m.text());
      console.error(m.text());
    }
  });
  const code = await build.outputs[0].text();
  const data: Record<string, unknown> = {};
  for (const name of views.length
    ? views
    : ["normal", "close", "fleet", "islands", "vast"]) {
    await page.goto("about:blank");
    await page.setContent("<style>body{margin:0}</style>");
    await page.addScriptTag({ content: code });
    const stats = await page.evaluate((name) => window.study.view(name), name);
    await page.screenshot({
      path: join(out, name + ".png"),
      clip: name.startsWith("port")
        ? { x: 399, y: 58, width: 642, height: 642 }
        : undefined,
    });
    if (process.env.MOVIE) {
      const encoder = Bun.spawn(
        [
          "ffmpeg",
          "-hide_banner",
          "-loglevel",
          "error",
          "-y",
          "-f",
          "image2pipe",
          "-framerate",
          name.startsWith("convoy") ||
          ["underway", "harbor", "orbit", "dive"].includes(name)
            ? "60"
            : "30",
          "-vcodec",
          "mjpeg",
          "-i",
          "-",
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "16",
          "-pix_fmt",
          "yuv420p",
          "-movflags",
          "+faststart",
          join(out, name + ".mp4"),
        ],
        { stdin: "pipe", stderr: "inherit" },
      );
      for (
        let index = 0;
        index <
        (name.startsWith("convoy") || name === "underway"
          ? 480
          : name === "patrol"
            ? 533
            : name === "orbit"
              ? 330
              : name === "harbor"
                ? 540
                : name === "dive"
                  ? 408
                  : name === "deck" || name === "recovery"
                    ? 106
                    : ["scout", "inbound", "outbound"].includes(name)
                      ? 344
                      : ["pair", "trio", "solo", "airwing"].includes(name)
                        ? 236
                        : 204);
        index++
      ) {
        const jpg = await page.evaluate(
          ({ name, index }) => window.study.frame(name, index),
          { name, index },
        );
        const bytes = Buffer.from(jpg, "base64");
        encoder.stdin.write(bytes);
        await encoder.stdin.flush();
        if (
          process.env.PROOF &&
          [
            0, 14, 20, 25, 28, 32, 38, 44, 50, 56, 62, 68, 81, 95, 101, 105,
            109, 114, 121, 132, 145, 162, 170, 176, 180, 185, 190, 195, 200,
            205, 215, 285, 299,
          ].includes(index)
        )
          await Bun.write(join(out, name + index + ".jpg"), bytes);
      }
      encoder.stdin.end();
      if (await encoder.exited) throw Error("Video encoding failed");
    }
    if (process.env.TRACE)
      console.log(
        "Chrome carrier bake",
        await page.evaluate(() => window.study.trace()),
      );
    const metrics = process.env.BENCH
      ? await page.evaluate(() => window.study.bench())
      : {};
    data[name] = { ...stats, ...metrics };
    console.log(name, JSON.stringify(data[name]));
  }
  if (errors.length) throw Error("WebGL validation failed");
  await Bun.write(join(out, "metrics.json"), JSON.stringify(data, null, 2));
} finally {
  await browser.close();
}
