// bun tools/analysis/balance.ts — isolated Archipelago Domination combat benchmark.
import { create, stats, tick, type Kind } from "../../src/game/isles";
import { cityBase, commission, createAir } from "../../src/game/air";
import { protection, stationAt } from "../../src/game/fleet";
import { canHit, targetClass, matchups } from "../../src/game/matchups";

const targets = [
  "destroyer",
  "cruiser",
  "carrier",
  "submarine",
  "armor",
  "transport",
] as const;
type Target = (typeof targets)[number];
type Source = Kind | "long" | "city" | "battery" | "walls";
const rows: [string, Source, number?][] = [
  ["Destroyer", "destroyer"],
  ["Cruiser", "cruiser"],
  ["Sub · close", "submarine"],
  ["Sub · ranged", "long"],
  ["Tank", "armor"],
  ...[1, 2, 3].map((n): [string, Source, number] => [
    "Carrier ×" + n,
    "carrier",
    n,
  ]),
  ...[1, 2, 3, 4].map((n): [string, Source, number] => [
    "City ×" + n,
    "city",
    n,
  ]),
  ["City battery", "battery"],
  ["City walls", "walls"],
];
function run(
  source: Source,
  kind: Target,
  count = 0,
  idle = false,
  escort = false,
) {
  const g = create("domination", 13, undefined, "human");
  const d = g.op!.contest!;
  g.cities = [...d.capitals];
  const city = g.cities[0];
  const fromCity =
    source === "city" || source === "battery" || source === "walls";
  const attacker = g.units.find(
    (u) =>
      u.team === 0 &&
      u.kind ===
        (fromCity ? "carrier" : source === "long" ? "submarine" : source),
  )!;
  const target = g.units.find(
    (u) => u.team === 1 && u.kind === (kind === "transport" ? "armor" : kind),
  )!;
  const guard = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  g.units = fromCity ? [target] : [attacker, target];
  g.air = createAir();
  const origin = fromCity ? city.tile : g.grid.id(40, 2);
  const end = origin + (fromCity ? 3 : source === "long" ? 5 : 2);
  for (let i = origin; i <= end; i++)
    g.grid.tiles[i].land =
      i === origin
        ? fromCity || source === "armor"
        : i === end && kind === "armor";
  const a = g.grid.tiles[origin],
    b = g.grid.tiles[end];
  Object.assign(attacker, { x: a.x, z: a.z, stance: "auto" });
  Object.assign(target, {
    x: b.x,
    z: b.z,
    stance: "hold",
    revealedUntil: Infinity,
  });
  if (escort) {
    if (kind !== "carrier" || source !== "carrier")
      throw Error("Expected carrier pairing");
    guard.leader = target.id;
    guard.station = 4;
    Object.assign(guard, stationAt(guard, target), { stance: "hold" });
    g.grid.tiles[end + 2].land = false;
    g.units.push(guard);
  }
  if (
    !canHit(attacker, target) ||
    (source === "walls" && targetClass(target) !== "surface")
  )
    return null;
  if (source === "walls" || source === "battery") city.buildings.push(source);
  for (let i = 0; i < count; i++)
    commission(g, 0, fromCity ? cityBase(origin) : attacker.id);
  // For random blocks, measure the actual sequence of hit opportunities and
  // propagate the exact hit-count distribution. The dummy must outlive the median.
  const p = protection(g, target);
  const block =
    (source === "long"
      ? p.torpedo
      : source === "cruiser" || source === "battery"
        ? p.missile
        : 0) / 100;
  const hp = target.hp;
  if (block) target.hp = target.max = 100000;
  g.air.roll = () => 0.999;
  let odds = [1],
    sunk = 0;
  for (let turn = 1; turn <= 24; turn++) {
    for (let step = 0; d.round < turn; step++) {
      if (step > 500 || g.winner !== null) throw Error("Stalled round");
      target.acted = !idle;
      tick(g, 0.05, "turn");
      if (block)
        for (const hit of g.air.impacts) {
          if (hit.id !== target.id) continue;
          const next = Array(odds.length + 1).fill(0) as number[];
          odds.forEach((prob, n) => {
            next[n] += prob * block;
            if ((n + 1) * hit.damage >= hp) sunk += prob * (1 - block);
            else next[n + 1] += prob * (1 - block);
          });
          odds = next;
        }
    }
    const fighterHP = g.air.fighters[0]?.hp ?? 0;
    if (target.hp <= 0 || sunk >= 0.5 - 1e-10)
      return { turn, fighterHP, left: 0 };
    if (count && fighterHP === 0) return { turn, fighterHP, left: target.hp };
  }
  throw Error("No result " + source + " " + kind + " " + count);
}
const matrix = rows.map(([name, s, n]) => ({
  name,
  results: targets.map((t) => run(s, t, n)),
}));
console.table(
  matrix.map(({ name, results }) => ({
    name,
    ...Object.fromEntries(
      targets.map((t, i) => [t, results[i]?.left ? "lost" : results[i]?.turn]),
    ),
  })),
);
const ships = targets.slice(0, 3);
function wing() {
  return [
    ...[false, true].flatMap((idle) =>
      ships.map((t) => ({
        target: String(t),
        idle,
        ...run("carrier", t, 2, idle)!,
      })),
    ),
    {
      target: "Escorted carrier",
      idle: false,
      ...run("carrier", "carrier", 2, false, true)!,
    },
  ];
}
const current = wing();
const live = matchups.carrier.surface;
function trial() {
  try {
    matchups.carrier.surface = 10;
    return wing();
  } finally {
    matchups.carrier.surface = live;
  }
}
const proposed = trial();
console.table(current);
console.table(proposed);

const names = ["Destroyer", "Cruiser", "Carrier", "Sub", "Tank", "Transport"];
const short = ["DD", "CR", "CV", "Sub", "Tank", "Tr."];
const chart = matrix
  .map(
    ({ name, results }, i) =>
      `<tr class="${[5, 8, 12].includes(i) ? "gap" : ""}"><th>${name}</th>${results
        .map((v, j) => {
          const label = v === null ? "—" : v.left ? "Lost" : v.turn;
          const note =
            v === null
              ? "Invalid target"
              : v.left
                ? `Wing lost on turn ${v.turn} · target has ${v.left} HP`
                : `Destroyed on turn ${v.turn}` +
                  (v.fighterHP ? ` · ${v.fighterHP} HP per fighter` : "");
          return `<td title="${name} → ${names[j]} · ${note}" style="--tone:${v?.left ? "var(--destructive,#ce5547)" : "var(--chart-2,#169b97)"};--mix:${!v ? 0 : v.left ? 18 : Math.max(6, 52 - 5 * v.turn)}%">${label}</td>`;
        })
        .join("")}</tr>`,
  )
  .join("");
const outcome = (r: (typeof current)[number]) =>
  r.left ? `Ship has ${r.left} HP` : `T${r.turn} · ${r.fighterHP} HP each`;
const comparison = current
  .map(
    (r, i) =>
      `<tr><th>${r.target}${r.idle ? " · idle" : ""}</th><td>${outcome(r)}</td><td>${outcome(proposed[i])}</td></tr>`,
  )
  .join("");
await Bun.write(
  import.meta.dir + "/../../balance.html",
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Tidefront · Domination balance</title>
<style>
body{margin:0;font:13px/1.4 var(--font-sans,system-ui);font-variant-numeric:tabular-nums}
table{width:100%;border-spacing:3px;table-layout:fixed;font-size:inherit}
th{text-align:left;font-weight:550;text-transform:capitalize}
thead th:not(:first-child),td{text-align:center}
th:first-child{width:21%}
td{background:color-mix(in srgb,var(--tone,var(--secondary,#bbb)) var(--mix,36%),transparent);border-radius:4px;height:23px;font-weight:550}
.gap>*{border-top:5px solid transparent;background-clip:padding-box}
small{display:block;font-size:11px;opacity:.75;font-weight:400}
p{margin:6px 3px 12px}b{font-weight:650}
section{border-top:1px solid var(--border,#aaa);padding-top:12px}
.comp th:first-child{width:32%}.short{display:none}
@media(max-width:620px){body{font-size:11px}.long{display:none}.short{display:inline}th:first-child{width:25%}table{border-spacing:2px}td{font-size:10px}}
</style>
<body><p><b>Turns to destroy a full-health target</b> · Stronger shading marks faster results. Rows show attackers, columns show targets.</p>
<table><thead><tr><th>Attacker</th>${targets.map((t, i) => `<th><span class="long">${names[i]}</span><span class="short">${short[i]}</span><small>${stats[t === "transport" ? "armor" : t].hp} HP</small></th>`).join("")}</tr></thead><tbody>${chart}</tbody></table>
<p><b>Lost</b> = all fighters lost first. <b>—</b> = invalid target. × counts fighters. Transport is an embarked tank. DD / CR / CV = destroyer / cruiser / carrier.</p>
<p>In range, visible and stationary. Automatic attacks every opportunity, no return fire, repairs, escorts or defending fighters. Built-in defenses apply. Random blocks use the median turn. Hover for details.</p>
<section><b>Two carrier fighters · damage per fighter against ships</b>
<table class="comp"><thead><tr><th>Target</th><th>Current · ${live}</th><th>Previous · 10</th></tr></thead><tbody>${comparison}</tbody></table>
<p>Ship HP means both fighters died. T plus a number gives the turn the ship sank, followed by each fighter’s remaining HP. Idle ships repair 5 HP per turn. The escorted carrier has one linked destroyer.</p></section></body></html>`,
);
