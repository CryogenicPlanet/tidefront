import { join } from "node:path";
const dir = import.meta.dir;
const repo = join(dir, "../..");
// Keep the HUD script, markup and styles on one revision if another
// designer is midway through editing the shared checkout.
async function hud(path: string) {
  const blob = Bun.spawnSync(["git", "show", "HEAD:" + path], { cwd: repo });
  return blob.success
    ? blob.stdout.toString()
    : Bun.file(join(repo, path)).text();
}
const quality = process.env.QUALITY ?? "ultra";
if (!["low", "high", "ultra"].includes(quality)) throw Error("Unknown quality");
const build = await Bun.build({
  entrypoints: [join(dir, "local-entry.js")],
  target: "browser",
  format: "iife",
  minify: true,
  plugins: [
    {
      name: "study",
      setup(b) {
        b.onResolve({ filter: /^\.\/render\/archipelago$/ }, () => ({
          path: join(dir, "src/client/render/archipelago.ts"),
        }));
        b.onLoad({ filter: /\/client\/islands\.ts$/ }, async () => ({
          contents: (await hud("src/client/islands.ts"))
            .replace(
              'const mission = params.get("mission");',
              'const mission = params.get("mission") ?? "domination";',
            )
            .replace(
              "view = board(g);",
              "view = board(g," + JSON.stringify(quality) + ");",
            ),
          loader: "ts",
        }));
      },
    },
  ],
});
if (!build.success) throw Error(String(build.logs));
const stylesheet = Bun.spawnSync(
  ["node", join(dir, "game-build.mjs"), "--offline-css"],
  { cwd: dir },
);
if (!stylesheet.success) throw Error(stylesheet.stderr.toString());
const css = stylesheet.stdout.toString();
const page = (await hud("islands.html"))
  .replace(
    '<link rel="stylesheet" href="/src/client/islands.css" />',
    () => "<style>" + css + "</style>",
  )
  .replace('<link rel="stylesheet" href="/src/multiplayer/duel.css" />', "")
  .replace("./islands.html?mission=domination&amp;duel", "./play.html");
const js = await build.outputs[0].text();
await Bun.write(
  join(dir, "play.html"),
  page.replace(
    '<script type="module" src="/src/client/islands-entry.ts"></script>',
    () => "<script>" + js.replaceAll("</script", "<\\/script") + "</script>",
  ),
);
