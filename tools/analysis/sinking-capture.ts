// bun tools/analysis/sinking-capture.ts [ship names...]  (DRAFT=1 for stills)
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import type { Unit } from "../../src/game/isles";
const shots: [string, Unit["kind"], number][] = [
  ["battleship-bow-first", "battleship", 6.2],
  ["carrier-capsize", "carrier", 5.9],
  ["submarine-rise", "submarine", 5.1],
  ["submarine-submerged", "submarine", 3.3],
  ["armor-land-wreck", "armor", 5.6],
  ["frigate-roll", "frigate", 3.8],
  ["destroyer-stern-first", "destroyer", 4.4],
  ["cruiser-list", "cruiser", 4.9],
  ["submarine-surfaced", "submarine", 4],
  ["supply-cargo-fire", "supply", 4.7],
  ["landing-flood", "landing", 5],
  ["embarked-tank-transport", "armor", 3.7],
];
const dir = "../.art-previews/tidefront/losses/sinking";
await mkdir(dir, { recursive: true });
const result = await Bun.build({
  entrypoints: ["tools/analysis/sinking-scene.ts"],
  target: "browser",
  plugins: [
    {
      name: "stage-loss",
      setup(build) {
        build.onLoad(
          { filter: /render\/archipelago\.ts$/ },
          async ({ path }) => {
            // Move the live mesh before sampling. Simulation time is frozen in this scene.
            const contents = (await Bun.file(path).text()).replace(
              /losses\.sample\(mesh, u, poseDt, land\);/,
              "window.stageLoss(mesh); losses.sample(mesh, u, dt, land);",
            );
            if (!contents.includes("window.stageLoss"))
              throw Error("Unit sample missing");
            return { contents, loader: "ts" };
          },
        );
      },
    },
  ],
});
if (!result.success) throw result.logs;
const browser = await chromium.launch({ channel: "chrome" });
const draft = !!process.env.DRAFT;
try {
  const p = await browser.newPage({ viewport: { width: 960, height: 540 } });
  p.on("pageerror", console.error);
  p.on("console", (m) => {
    if (m.type() === "error") console.error(m.text());
  });
  await p.setContent("<style>body{margin:0}</style>");
  await p.addScriptTag({
    content: await result.outputs[0].text(),
    type: "module",
  });
  await p.waitForFunction(() => "paint" in window);
  let id = 400;
  for (const [name, kind, duration] of shots) {
    if (
      process.argv.length > 2 &&
      !process.argv.slice(2).some((s) => name.startsWith(s))
    )
      continue;
    console.log(name);
    await p.evaluate(
      ([kind, deep, land, id, still]) =>
        (
          window as Window &
            typeof globalThis & {
              setup: (
                k: string,
                d: boolean,
                l: boolean,
                i: number,
                still: boolean,
              ) => void;
            }
        ).setup(kind, deep, land, id, still),
      [
        kind,
        name.endsWith("submerged") || name.endsWith("rise"),
        name.includes("land-wreck"),
        ++id,
        name.endsWith("submerged"),
      ] as const,
    );
    const fps = 30;
    const encoder = draft
      ? null
      : Bun.spawn(
          [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "image2pipe",
            "-framerate",
            String(fps),
            "-c:v",
            "mjpeg",
            "-i",
            "-",
            "-c:v",
            "libx264",
            "-crf",
            "16",
            "-preset",
            "fast",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            dir + "/" + name + ".mp4",
          ],
          { stdin: "pipe", stderr: "inherit" },
        );
    let previous = -0.5;
    for (const n of draft
      ? [-0.4, 0, 0.3, 0.92, 1.6, 2.36, 3.2, 4.1, 5]
      : Array.from(
          { length: Math.ceil(duration * fps) + 15 },
          (_, i) => (i - 15) / fps,
        )) {
      const data = await p.evaluate(
        ([t, dt]) =>
          (
            window as Window &
              typeof globalThis & { paint: (t: number, dt: number) => string }
          ).paint(t, dt),
        [n, n === 0 ? 0 : n - previous],
      );
      previous = n;
      const frame = Buffer.from(data, "base64");
      if (!encoder)
        await Bun.write("/tmp/sink-" + name + "-" + n + ".jpg", frame);
      else {
        encoder.stdin.write(frame);
        await encoder.stdin.flush();
      }
    }
    if (encoder) {
      await encoder.stdin.end();
      if (await encoder.exited) throw Error("Encoding failed");
    }
  }
} finally {
  await browser.close();
}
