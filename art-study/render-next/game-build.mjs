import { build } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { join, resolve } from "node:path";
const cwd = import.meta.dirname,
  root = resolve(cwd, "../..");
export async function buildGame({
  candidate = false,
  profile = false,
  offline = false,
} = {}) {
  return build({
    root,
    mode: "duel",
    configFile: false,
    cacheDir: join(cwd, ".vite-bench"),
    logLevel: "error",
    plugins: [tailwindcss()],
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
      rolldownOptions: { input: ["islands.html"] },
    },
    publicDir: false,
  });
}
// Also compile the complete HUD stylesheet for the standalone build.
if (process.argv[2] === "--offline-css") {
  const output = await buildGame({ candidate: true, offline: true });
  for (const result of [output].flat())
    for (const asset of result.output) {
      if (asset.fileName.endsWith(".css")) process.stdout.write(asset.source);
    }
}
