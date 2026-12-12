import { createHash } from "node:crypto";
import { build } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { join, resolve } from "node:path";
const cwd = import.meta.dirname,
  root = resolve(cwd, "../..");
export async function buildGame({
  candidate = false,
  profile = false,
  offline = false,
  prepareAudio = false,
} = {}) {
  const quality = process.env.QUALITY ?? "ultra";
  if (!["low", "high", "ultra"].includes(quality))
    throw Error("Unknown quality");
  return build({
    define: offline
      ? {
          "location.search": JSON.stringify(
            "?mission=domination&quality=" + quality,
          ),
        }
      : {},
    root,
    mode: "duel",
    configFile: false,
    cacheDir: join(cwd, ".vite-bench"),
    logLevel: "error",
    plugins: [
      tailwindcss(),
      prepareAudio && {
        name: "measure-prepared-audio",
        enforce: "pre",
        transform(code, id) {
          if (!id.endsWith("/src/client/islands.ts")) return;
          const declaration = "ctx: AudioContext | undefined;";
          if (code.split(declaration).length !== 2)
            throw Error("Audio setup changed");
          return code.replace(
            declaration,
            declaration +
              `
  try {
    ctx = new AudioContext();
    if (ctx.state === "running") void ctx.suspend().catch(() => {});
  } catch {
    // Retry on the first user gesture if the browser requires one.
  }`,
          );
        },
      },
    ],
    resolve: candidate
      ? {
          alias: [
            {
              find: "./render/archipelago",
              replacement: join(cwd, "src/client/render/archipelago.ts"),
            },
          ],
        }
      : undefined,
    build: {
      write: false,
      ...(offline ? { assetsInlineLimit: Infinity } : {}),
      ...(profile ? { minify: false } : {}),
      rolldownOptions: {
        input: ["index.html"],
        output: offline ? { codeSplitting: false } : {},
      },
    },
    publicDir: false,
  });
}
// Rebuild and hash the same bytes both for a trial and when summarizing
// saved trials. A source edit must invalidate stale results.
export async function benchmarkBundle(options) {
  const assets = new Map();
  const result = await buildGame(options);
  const modules = new Set();
  const hash = createHash("sha256");
  for (const output of [result].flat())
    for (const item of output.output) {
      const body = Buffer.from(item.type === "asset" ? item.source : item.code);
      hash.update(body);
      assets.set("/" + item.fileName, body);
      if (item.type === "chunk")
        for (const key of Object.keys(item.modules)) modules.add(key);
    }
  return { assets, modules, hash: hash.digest("hex") };
}
// Package the same React entry as a single file for local visual checks.
if (process.argv[2] === "--offline") {
  const game = await buildGame({ candidate: true, offline: true });
  const files = [game].flat().flatMap((result) => result.output);
  const script = files.find((item) => item.type === "chunk" && item.isEntry);
  const styles = files.find((item) => item.fileName.endsWith(".css"));
  const html = files.find((item) => item.fileName === "index.html");
  if (!script || !styles || !html || files.length !== 3)
    throw Error("Expected one JS, CSS and HTML asset");
  const page = html.source
    .replace(
      /<script [^>]* src="[^"]+"><\/script>/,
      () =>
        '<script type="module">' +
        script.code.replaceAll("</script", "<\\/script") +
        "</script>",
    )
    .replace(
      /<link rel="stylesheet"[^>]*>/,
      () => "<style>" + styles.source + "</style>",
    );
  if (
    page.includes("/" + script.fileName) ||
    page.includes("/" + styles.fileName)
  )
    throw Error("Offline build contains external assets");
  process.stdout.write(page);
}
