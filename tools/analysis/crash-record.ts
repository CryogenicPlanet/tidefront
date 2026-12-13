// bun tools/analysis/crash-record.ts [multirole|awacs|interceptor|bomber]
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
const out = resolve("../.art-previews/tidefront/losses/crash");
await mkdir(out, { recursive: true });
const result = await Bun.build({
  entrypoints: ["tools/analysis/crash-scene.ts"],
  target: "browser",
  plugins: [
    {
      name: "isolated crash fixture",
      setup(build) {
        build.onLoad(
          { filter: /render\/archipelago\.ts$/ },
          async ({ path }) => {
            const source = await Bun.file(path).text();
            const hook =
              "const crashes = createCrashes(scene, particles, groundHeight);";
            if (!source.includes(hook)) throw Error("Update fixture hook");
            return {
              loader: "ts",
              contents: source.replace(
                hook,
                hook +
                  `
 window.dropPlane=(p,vx,vz)=>{
  const mesh=planes.get(p.id);
  crashes.start(mesh,p.model,new T.Vector3(vx,0,vz));
  planes.delete(p.id); passes.delete(p.id); mesh.removeFromParent();
  return scene.children.at(-1);
 };`,
              ),
            };
          },
        );
      },
    },
  ],
});
if (!result.success) throw result.logs;
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const model of process.argv.length > 2
    ? process.argv.slice(2)
    : ["multirole", "interceptor", "awacs", "bomber"]) {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 720 },
    });
    page.on("pageerror", console.error);
    page.on("console", (m) => console.log(model, m.text().slice(0, 120)));
    await page.setContent(
      "<title>" +
        model +
        "</title><style>body{margin:0;overflow:hidden}</style>",
    );
    await page.addScriptTag({
      content: await result.outputs[0].text(),
      type: "module",
    });
    await page.waitForFunction(() => "paint" in window, undefined, {
      timeout: 15000,
    });
    const name = model === "multirole" ? "fighter-multirole" : model;
    const file =
      out + "/" + name + (model === "bomber" ? "-land" : "-sea") + ".mp4";
    const ff = Bun.spawn(
      [
        "ffmpeg",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "image2pipe",
        "-framerate",
        "30",
        "-vcodec",
        "mjpeg",
        "-i",
        "-",
        "-pix_fmt",
        "yuv420p",
        "-c:v",
        "libx264",
        "-crf",
        "16",
        "-movflags",
        "+faststart",
        file,
      ],
      { stdin: "pipe", stderr: "inherit" },
    );
    for (let i = 0; i < 195; i++) {
      const data = await page.evaluate((n) => window.paint(n), i);
      ff.stdin.write(Buffer.from(data, "base64"));
      await ff.stdin.flush();
    }
    ff.stdin.end();
    if (await ff.exited) throw Error("ffmpeg failed");
    console.log(file);
    await page.close();
  }
} finally {
  await browser.close();
}
