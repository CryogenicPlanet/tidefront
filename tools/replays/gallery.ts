import { readdir, mkdir } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { replayHtml, type Replay } from "./replay-view";
import { summary } from "../analysis/series";
const dir = "public/assets";
await mkdir(dir, { recursive: true });
const cards: string[] = [];
const results = [];
const names = (await readdir("replays"))
  .filter((f) => /^\d+-(0|1|Opus|Neon)\.json\.gz$/.test(f))
  .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
const updated = (await readdir("replays/second-star").catch(() => []))
  .filter((f) => /^\d+-(0|1|Neon|Opus)\.json\.gz$/.test(f))
  .sort()
  .map((f) => "second-star/" + f);
for (const file of [
  ...updated,
  "opening.json.gz",
  "continuation.json.gz",
  ...names,
]) {
  const src = Bun.file("replays/" + file);
  if (!(await src.exists())) continue;
  const r: Replay = JSON.parse(gunzipSync(await src.arrayBuffer()).toString());
  for (let i = 1; i < r.frames.length; i++)
    for (const seat of [0, 1] as const)
      for (const key of ["chart", "land"] as const) {
        const prev = r.frames[i - 1][seat][key],
          now = r.frames[i][seat][key];
        if (prev.some((n, j) => n !== now[j]))
          throw Error("Non-monotonic chart");
      }
  const slug = file.split(".")[0].replace("/", "-"),
    href = "match-" + slug + ".html";
  if (slug === "opening") r.liveTurns = r.orders.length;
  const mirror = r.names[0] === r.names[1];
  if (mirror) r.names = [r.names[0] + " West", r.names[1] + " East"];
  const item = summary(r);
  if (!mirror && /^\d/.test(slug)) results.push(item);
  const label = slug.startsWith("second-star-")
    ? "Two-star scoring · " + (mirror ? "Mirror" : "Strategy match")
    : slug === "opening"
      ? "Live model opening"
      : slug === "continuation"
        ? "Live start · scripted finish"
        : mirror
          ? "Mirror"
          : "Strategy match";
  await Bun.write(dir + "/" + href, replayHtml(r));
  cards.push(
    `<a href="${href}"><small>${label} &nbsp; / &nbsp; ${item.seed}</small><strong><b>${r.names[0]}</b> <i>vs</i> <em>${r.names[1]}</em></strong><span>${item.turns} turns &nbsp; · &nbsp; ${item.points.join(" – ")} VP</span><u>Watch ↗</u></a>`,
  );
}
await Bun.write("replays/series.json", JSON.stringify(results, null, 2));
await Bun.write(
  dir + "/replays.html",
  `<!doctype html><html lang="en"><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Tidefront · Match archive</title><style>
*{box-sizing:border-box}body{background:#091c28;color:#f6f3e7;font:15px system-ui;margin:0 auto;max-width:1200px;padding:5vw 24px}small,u{color:#f4cf7a;font:600 12px ui-monospace,monospace;text-transform:uppercase;letter-spacing:.07em}h1{font:42px Georgia;margin:16px 0}p{color:#b9cfd6;max-width:720px;line-height:1.6;margin-bottom:32px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));gap:14px}a{background:#102c3d;border:1px solid #2d4857;padding:20px;text-decoration:none;color:inherit;display:grid;gap:12px;border-radius:7px}a:hover,a:focus{border-color:#f4cf7a}b,em{font:600 20px system-ui;color:#6edcff}em{color:#ff9279}i{font:italic 15px Georgia;color:#adc7cd;padding:0 4px}u{margin-top:8px;text-decoration:none}span{color:#c3d4db}</style>
<small>✦ Tidefront &nbsp; / &nbsp; Archipelago Domination</small><h1>Match archive</h1><p>Two-star games use the latest balance. Earlier recordings use the original three-star threshold. Watch both fleets or switch to one side’s chart. Scrub through the turns and click an event to find it. Strategy matches replay policies written by the named models. Mirrors use the same policy on both sides. A capital victory can end a match at zero VP.</p><main>${cards.join("")}</main></html>`,
);
console.log(cards.length, "replays");
