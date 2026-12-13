// Rebuild every scene into an empty directory. A failed scene must never
// fall back to an earlier recording, even if it has the same name.
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = await mkdtemp(join(tmpdir(), "tidefront-audio-"));
console.log(dir);
async function revision() {
  const hash = new Bun.CryptoHasher("sha256");
  const paths = ["src", "tools/analysis", "tools/audio"].flatMap((root) =>
    Array.from(new Bun.Glob(root + "/**/*.ts").scanSync(".")),
  );
  if (!paths.includes("src/client/render/archipelago.ts"))
    throw Error("Run from Tidefront repository root");
  for (const path of paths.sort()) {
    hash.update(path);
    hash.update(await Bun.file(path).arrayBuffer());
  }
  return hash.digest("hex");
}
const before = await revision();
async function record(name: string) {
  const job = Bun.spawn(["bun", "tools/analysis/record-salvo.ts", name], {
    env: {
      ...process.env,
      CLEAN: "1",
      DRAFT: "",
      CAPTURE_DIR: join(dir, name),
    },
    stdout: "inherit",
    stderr: "inherit",
  });
  if (await job.exited) throw Error("Failed to capture " + name);
  console.log("Captured", name);
}
await Promise.all(
  [
    ["pass", "torpedo", "turrets"],
    ["shootdown", "escort", "finisher"],
  ].map(async (names) => {
    for (const name of names) await record(name);
  }),
);
if (before !== (await revision()))
  throw Error("Source changed during capture. Re-run.");
await Bun.write(join(dir, "source.sha256"), before);

const mix = process.argv[2];
if (mix) {
  const render = Bun.spawn(
    ["uv", "run", "--with", "pillow", "tools/audio/cut.py", dir, mix],
    { stdout: "inherit", stderr: "inherit" },
  );
  if (await render.exited) throw Error("Video encoding failed");
  if (before !== (await revision()))
    throw Error("Source changed during edit. Re-run.");
  console.log("Reel:", join(dir, "reel.mp4"));
}
