// bun tools/analysis/cinematic-capture.ts [--draft] [--baseline] [--night]
// --draft renders a contact sheet. --baseline checks framing before the preset exists.
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
declare global {
  interface Window {
    renderWipe: (n: number, encode: boolean) => string;
  }
}
const night = process.argv.includes("--night");
const draft = process.argv.includes("--draft");
const baseline = process.argv.includes("--baseline");
const width = draft ? 960 : 1920,
  height = (width * 9) / 16;
const out = resolve(process.env.CAPTURE_DIR ?? "../.art-previews/tidefront");
const dir = resolve(process.env.SCRATCH_DIR ?? (night ? "/tmp/tf-night" : "/tmp/tf-cinematic"));
await mkdir(dir, { recursive: true });
await mkdir(out, { recursive: true });
const result = await Bun.build({
  entrypoints: ["tools/analysis/cinematic-scene.ts"],
  target: "browser",
  plugins: [
    {
      name: "offline-lens",
      setup(build) {
        // Compress the arc of the sun only. Waves and weather still run in real time.
        build.onLoad({ filter: /chart-room\/board\.ts$/ }, async ({ path }) => {
          const source = await Bun.file(path).text();
          const sun = /skyPhase\(time,/;
          if (!sun.test(source)) throw Error("Update the offline sun clock");
          return {
            loader: "ts",
            contents: source.replace(
              sun,
              "skyPhase(window.cineSun ?? time,",
            ),
          };
        });
        build.onLoad(
          { filter: /render\/archipelago\.ts$/ },
          async ({ path }) => {
            const source = await Bun.file(path).text();
            const camera = "cam.lookAt(cx, 0, cz + offset);";
            if (!source.includes(camera))
              throw Error("Update the offline lens camera");
            return {
              loader: "ts",
              contents: source
                .replace(
                  camera,
                  `
      const {width: span, pitch, y: height} = window.cineLens;
      scale=innerWidth/span;
      cam.left=-span/2;cam.right=span/2;
      cam.top=innerHeight/(2*scale);cam.bottom=-cam.top;
      cam.position.set(cx,height+80*Math.sin(pitch),cz+80*Math.cos(pitch));
      cam.lookAt(cx,height,cz);
      cam.updateProjectionMatrix();`,
                )
                .replace("const offset = 19 / scale;", "const offset = 0;"),
            };
          },
        );
      },
    },
  ],
});
if (!result.success) throw result.logs;
const code = await result.outputs[0].text();
const browser = await chromium.launch({ channel: "chrome" });
const shots = ["port", "ridge", "passage", "impact"];
const font = Buffer.from(
  await Bun.file(
    "node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-600-normal.woff2",
  ).arrayBuffer(),
).toString("base64");
const frames = 390;
const run = (args: string[]) => {
  const res = Bun.spawnSync(["ffmpeg", "-y", "-loglevel", "error", ...args]);
  if (res.exitCode !== 0) throw Error(res.stderr.toString());
};
try {
  for (const shot of shots) {
    const count = shot === "ridge" ? 315 : frames;
    const page = await browser.newPage({ viewport: { width, height } });
    const errors: string[] = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message.slice(0, 360));
    });
    page.on("console", (m) => {
      if (m.type() === "error") {
        errors.push(m.text());
        console.error(m.text().slice(0, 480));
      }
    });
    await page.setContent(
      "<style>body{margin:0;overflow:hidden}</style><canvas></canvas>",
    );
    await page.evaluate(
      async ({ font, code, shot, baseline, night }) => {
        const face = new FontFace(
          "Caption",
          "url(data:font/woff2;base64," + font + ")",
        );
        await face.load();
        document.fonts.add(face);
        const canvas = document.querySelector("canvas")!;
        canvas.width = innerWidth;
        canvas.height = innerHeight;
        const ctx = canvas.getContext("2d", { alpha: false })!;
        function scene(mode: string) {
          const frame = document.createElement("iframe");
          frame.style.cssText =
            "position:fixed;inset:0;width:100%;height:100%;border:0;visibility:hidden";
          document.body.append(frame);
          const win = frame.contentWindow!;
          win.document.title = shot + "/" + mode;
          const script = win.document.createElement("script");
          script.textContent = code;
          win.document.body.append(script);
          return win;
        }
        const original = scene(night ? "night" : "ultra"),
          cinema = night || baseline ? original : scene("cinematic");
        Object.assign(window, {
          renderWipe(n: number, encode: boolean) {
            const u =
              night || shot === "ridge" ? 1 : Math.min(1, Math.max(0, (n - 55) / 99));
            const edge = innerWidth * (1 - u * u * (3 - 2 * u));
            const a = u < 1 ? original.cineFrame(n) : null;
            const b = cinema === original && a ? a : cinema.cineFrame(n);
            if (!encode) return "";
            if (a) ctx.drawImage(a, 0, 0);
            ctx.save();
            ctx.beginPath();
            ctx.rect(edge, 0, innerWidth - edge, innerHeight);
            ctx.clip();
            ctx.drawImage(b, 0, 0);
            ctx.restore();
            if (u > 0 && u < 1) {
              ctx.fillStyle = "rgba(255,249,213,.85)";
              ctx.fillRect(edge - 1, 0, 2, innerHeight);
            }
            function caption(s: string, right: boolean, alpha: number) {
              ctx.save();
              ctx.scale(innerWidth / 1920, innerWidth / 1920);
              ctx.globalAlpha = Math.min(1, Math.max(0, alpha));
              ctx.font = "600 31px Caption";
              ctx.letterSpacing = "5px";
              const w = ctx.measureText(s).width + 36;
              const x = right ? 1920 - 58 - w : 58;
              ctx.fillStyle = "rgba(7,20,29,.78)";
              ctx.fillRect(x, 976, w, 55);
              ctx.fillStyle = "#f6eacf";
              ctx.fillText(s, x + 20, 1014);
              ctx.fillStyle = "#ff9c56";
              ctx.fillRect(x, 976, 3, 55);
              ctx.restore();
            }
            if (night) return canvas.toDataURL("image/jpeg", 0.96).split(",")[1];
            caption("ULTRA", false, (edge / innerWidth - 0.14) * 12);
            caption(
              shot === "ridge" ? "CINEMATIC   /   SUN TIMELAPSE" : "CINEMATIC",
              true,
              Math.min((0.82 - edge / innerWidth) * 12, (245 - n) / 35),
            );
            return canvas.toDataURL("image/jpeg", 0.96).split(",")[1];
          },
        });
      },
      { font, code, shot, baseline, night },
    );
    if (errors.length) throw Error(errors[0]);
    const proc = draft
      ? null
      : Bun.spawn(
          [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-framerate",
            "60",
            "-i",
            "pipe:0",
            "-c:v",
            "libx264",
            "-crf",
            "15",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "-color_primaries",
            "bt709",
            "-color_trc",
            "bt709",
            "-colorspace",
            "bt709",
            "-vf",
            "scale=out_color_matrix=bt709",
            dir + "/" + shot + ".mp4",
          ],
          { stdin: "pipe", stderr: "inherit" },
        );
    for (let i = -36; i < count; i++) {
      const encode =
        i >= 0 && (!draft || [0, 104, 155, 202, 255, count - 5].includes(i));
      const data = await page.evaluate(
        ({ i, encode }) => window.renderWipe(i, encode),
        { i, encode },
      );
      if (errors.length) throw Error(errors[0]);
      if (!encode) continue;
      if (proc) {
        proc.stdin.write(Buffer.from(data, "base64"));
        await proc.stdin.flush();
      } else
        await Bun.write(
          dir + "/" + shot + "-" + i + ".jpg",
          Buffer.from(data, "base64"),
        );
      if (i % 120 === 0) console.log(shot, i);
    }
    await page.close();
    if (proc) {
      await proc.stdin.end();
      if (await proc.exited) throw Error("ffmpeg failed");
    }
  }
} finally {
  await browser.close();
}
if (draft) {
  const files = shots.flatMap((s) =>
    [0, 104, 155, 202, 255, s === "ridge" ? 310 : 385].map(
      (n) => dir + "/" + s + "-" + n + ".jpg",
    ),
  );
  run([
    "-f",
    "image2pipe",
    "-i",
    "concat:" + files.join("|"),
    "-vf",
    "scale=390:-2,tile=3x8",
    "-frames:v",
    "1",
    dir + "/proof.jpg",
  ]);
} else {
  await Bun.write(
    dir + "/list.txt",
    shots.map((s) => "file '" + s + ".mp4'").join("\n"),
  );
  const tracks = [
    ["sea", 0, -14],
    ["wind", 6.5, -14],
    ["sea", 8.6, -15],
    ["sea", 17.75, -14],
    ["wake", 11.75, -14],
    ["torpedo", 18.25, -11],
    ["boom", 21.43, -4],
    ["splash", 21.49, -8],
    ["fire", 22.07, -13],
  ] as const;
  const fx = tracks
    .map(
      ([, t, d], i) =>
        `[${i + 1}:a]aresample=48000,volume=${d}dB,afade=t=in:d=0.01,adelay=${Math.round(t * 1000)}:all=1[s${i}]`,
    )
    .join(";");
  run([
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    dir + "/list.txt",
    ...tracks.flatMap(([name]) => ["-i", "social/assets/sfx/" + name + ".mp3"]),
    "-filter_complex",
    fx +
      ";" +
      tracks.map((_, i) => "[s" + i + "]").join("") +
      "amix=inputs=" +
      tracks.length +
      ":normalize=0,afade=t=out:st=23.95:d=0.8,alimiter=limit=0.85:level=0:latency=1[mix]",
    "-map",
    "0:v",
    "-map",
    "[mix]",
    "-t",
    "24.75",
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-b:a",
    "256k",
    "-movflags",
    "+faststart",
    out + (night ? "/Tidefront-Nightfall.mp4" : "/Tidefront-Cinematic.mp4"),
  ]);
}
