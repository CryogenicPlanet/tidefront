import { gunzipSync } from "node:zlib";
import { readdir } from "node:fs/promises";
import type { Replay } from "../replays/replay-view";
import { summary } from "./series";
const matches = [];
for (const file of (await readdir("replays"))
  .filter((f) => /^\d+-.*\.json\.gz$/.test(f))
  .sort()) {
  const r: Replay = JSON.parse(
    gunzipSync(await Bun.file("replays/" + file).arrayBuffer()).toString(),
  );
  const item = summary(r);
  const winner = item.winner;
  const advantage = [0, 0];
  const contrast = [0, 0];
  let firstContact = -1;
  for (const [i, pair] of r.frames.entries()) {
    if (firstContact === -1 && pair.some((v) => v.units.some((u) => !u.own)))
      firstContact = i;
    if (i === 0 || pair[0].round === r.frames[i - 1][0].round) continue;
    for (const t of [0, 1] as const) {
      const stars = pair[t].controlled;
      advantage[t] += [0, 1, 2, 5, 8, 11][stars];
      contrast[t] += [0, 0, 2, 5, 8, 11][stars];
    }
  }
  const seats = item.sides.map((side, t) => {
    const j = r.frames.findIndex((pair) => pair[t].cash >= 500);
    const at = (i: number) => r.frames[i]?.[t];
    const at10 = at(10);
    const last = at(r.frames.length - 1);
    const late = r.orders
      .slice(Math.max(0, side.level4))
      .flatMap((pair) => pair[t])
      .filter((o) => o.kind === "buy");
    return {
      ...side,
      won: winner === t,
      at10: {
        cities: at10?.cities.filter((c) => c.own).length,
        stars: at10?.controlled,
        VP: at10?.points[t],
        cash: at10?.cash,
      },
      rich: j,
      peak: Math.max(...r.frames.map((pair) => pair[t].cash)),
      after4: side.level4 === -1 ? null : r.orders.length - side.level4,
      late: side.level4 === -1 ? null : late.length,
      ownedStars: last.controlled,
    };
  });
  matches.push({ ...item, sides: seats, firstContact, advantage, contrast });
}
const med = (values: number[]) => {
  const a = values.slice().sort((a, b) => a - b);
  return (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2;
};
for (const group of ["paired", "mirror", "all"]) {
  const runs = matches.filter(
    (m) =>
      group === "all" || (group === "mirror") === (m.names[0] === m.names[1]),
  );
  const seats = runs.flatMap((m) => m.sides);
  console.log(
    group,
    JSON.stringify({
      matches: runs.length,
      west: runs.filter((m) => m.winner === 0).length,
      winsByVP: runs.filter((m) => Math.max(...m.points) >= 100).length,
      zeroBoth: runs.filter((m) => !Math.max(...m.points)).length,
      zeroT10: runs.filter((m) => m.sides.every((s) => s.at10.VP === 0)).length,
      medianT10Cities: med(seats.map((s) => s.at10.cities)),
      medianTurns: med(runs.map((m) => m.turns)),
      contact: med(runs.map((m) => m.firstContact)),
      hadStarBy10: seats.filter((s) => s.at10.stars > 0).length,
      twoBy10: seats.filter((s) => s.at10.stars === 2).length,
      everScored: seats.filter((s) => s.firstScore >= 0).length,
      lv3: seats.filter((s) => s.level3 >= 0).length,
      lv4: seats.filter((s) => s.level4 >= 0).length,
      remaining4: med(
        seats.flatMap((s) => (s.after4 === null ? [] : [s.after4])),
      ),
      rich: seats.filter((s) => s.rich >= 0).length,
      failed: seats.reduce((a, s) => a + s.failed, 0),
      orders: seats.reduce((a, s) => a + s.orders, 0),
      lostAt0: seats.filter((s) => !s.won && s.firstScore < 0).length,
    }),
  );
  if (group === "paired")
    for (const name of ["Neon", "Opus"]) {
      const s = seats.filter((s) => s.name === name);
      console.log(
        name,
        JSON.stringify({
          level4: med(s.map((t) => t.level4).filter((v) => v >= 0)),
          after4: med(s.flatMap((t) => (t.after4 === null ? [] : [t.after4]))),
          peak: med(s.map((t) => t.peak)),
          orders: med(s.map((t) => t.orders)),
          cities10: med(s.map((t) => t.at10.cities)),
          firstStar: med(s.map((t) => t.firstStar)),
          buys: s.reduce((a, t) => a + (t.actions.buy ?? 0), 0),
          destroyers: s.reduce((a, t) => a + (t.buys.destroyer ?? 0), 0),
          attack: s.reduce((a, t) => a + (t.actions.attack ?? 0), 0),
        }),
      );
    }
}
await Bun.write("replays/findings.json", JSON.stringify(matches, null, 2));
