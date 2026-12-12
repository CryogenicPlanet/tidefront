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
        b.onLoad(
          { filter: /\/render\/archipelago\.ts$/ },
          async ({ path }) => ({
            loader: "ts",
            contents: (await Bun.file(path).text()).replace(
              "wide ? 8 : 4",
              "wide ? 32 : 4",
            ),
          }),
        );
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
let css = await hud("src/client/islands.css");
for (const [url, path] of css.matchAll(/url\((@fontsource[^)]+)\)/g)) {
  const bytes = await Bun.file(join(repo, "node_modules", path)).arrayBuffer();
  css = css.replace(
    url,
    "url(data:font/woff2;base64," + Buffer.from(bytes).toString("base64") + ")",
  );
}
const styles = await Bun.file(join(dir, "overlay.css")).text();
const page = (await hud("islands.html"))
  .replace(
    '<link rel="stylesheet" href="/src/client/islands.css" />',
    () => "<style>" + css + "\n" + styles + "</style>",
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
