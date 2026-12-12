import { lstat, mkdtemp, rm } from "node:fs/promises";
import { relative, join } from "node:path";

// Emit a reviewable patch without writing to the runtime or the index.
// Compare only tracked, regular renderer sources against the original tree.
const base = "ee2edc1";
const cwd = import.meta.dir;
const scratch = relative(cwd, await mkdtemp(join(cwd, ".package-")));
function git(args: string[], diff = false) {
  const run = Bun.spawnSync(["git", ...args], { cwd });
  if (!run.success && !(diff && run.exitCode === 1))
    throw Error(run.stderr.toString());
  return run.stdout.toString();
}
try {
  const originals = new Set(
    git([
      "-C",
      "../..",
      "ls-tree",
      "-r",
      "--name-only",
      base,
      "--",
      "src/client",
    ])
      .trim()
      .split("\n"),
  );
  const paths = git(["ls-files", "--", "src/client/render"]).trim().split("\n");
  let patch = "";
  for (const path of paths) {
    if (!(await lstat(join(cwd, path))).isFile()) continue;
    const before = originals.has(path) ? scratch + "/old/" + path : "/dev/null";
    const after = path;
    if (before !== "/dev/null") {
      const source = git(["show", base + ":" + path]);
      await Bun.write(join(cwd, before), source);
    }
    patch += git(
      ["diff", "--no-index", "--no-ext-diff", "--", before, after],
      true,
    ).replaceAll("a/" + scratch + "/old/", "a/");
  }
  if (!patch) throw Error("No renderer changes found");
  const file = join(cwd, "polish.patch");
  await Bun.write(file, patch);
  git(["-C", "../..", "apply", "--check", file]);
  console.log("Patch validated", file);
} finally {
  await rm(join(cwd, scratch), { recursive: true, force: true });
}
