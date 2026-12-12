// Run Vite under Node, using the same build path as the full-game benchmark.
const result = Bun.spawnSync(["node", "game-build.mjs", "--offline"], {
  cwd: import.meta.dir,
});
if (!result.success) throw Error(result.stderr.toString());
await Bun.write(import.meta.dir + "/play.html", result.stdout);
