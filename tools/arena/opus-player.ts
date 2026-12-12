import type { View, Command } from "../../src/multiplayer/duel";

// Opus Domination player: stateless, deterministic.
// Economy first (market/upgrade), then destroyers to capture; destroyers and
// armor fan out to nearest neutral/enemy cities (stars weighted), escorts
// shadow the capture fleet, planes and AWACS scout uncharted water.

type Unit = View["units"][number];
type City = View["cities"][number];
const SQ3 = Math.sqrt(3);

export function plan(view: View): Command[] {
  const out: Command[] = [];
  const { width, height } = view;
  const midX = (width - 1) / 2,
    midY = (height - 1) / 2;
  const xz = (i: number) => {
    const col = i % width,
      row = Math.floor(i / width);
    return { x: SQ3 * (col + 0.5 * (row % 2) - midX), z: (row - midY) * 1.5 };
  };
  const tileAt = (x: number, z: number) => {
    const row = Math.min(height - 1, Math.max(0, Math.round(z / 1.5 + midY)));
    const col = Math.min(
      width - 1,
      Math.max(0, Math.round(x / SQ3 - 0.5 * (row % 2) + midX)),
    );
    return row * width + col;
  };
  const dist = (a: { x: number; z: number }, b: { x: number; z: number }) =>
    Math.hypot(a.x - b.x, a.z - b.z);

  const team = view.team;
  const mine = view.units.filter((u) => u.team === team && u.own);
  const foes = view.units.filter((u) => u.team !== team);
  const charted = new Set(view.chart);
  const capital = view.cities.find((c) => c.capital && c.team === team);
  const home = capital ? xz(capital.tile) : { x: 0, z: 0 };
  // Enemy side is presumably the mirror of ours; used only as an exploration bias.
  const enemyGuess = { x: -home.x, z: -home.z };
  const enemyCap = view.cities.find((c) => c.capital && c.team !== team);
  const front = enemyCap ? xz(enemyCap.tile) : enemyGuess;

  // Unexplored frontier sample (deterministic grid sampling).
  const frontier: number[] = [];
  for (let row = 2; row < height - 2; row += 4)
    for (let col = 2; col < width - 2; col += 4) {
      const i = row * width + col;
      if (!charted.has(i)) frontier.push(i);
    }

  const targets = view.cities.filter((c) => c.team !== team);
  const cityValue = (c: City) =>
    (c.star ? 30 : 0) + (c.capital ? 12 : 0) + (c.team === -1 ? 4 : 0);

  // ---- Capture units: destroyers + armor ----
  const reserved = new Map<number, number>();
  const capturers = mine
    .filter((u) => u.kind === "destroyer" || u.kind === "armor")
    .sort((a, b) => a.id - b.id);
  const moved = new Set<number>();
  for (const u of capturers) {
    const sitting = targets.find((c) => dist(u, xz(c.tile)) < 1.8);
    if (sitting && !reserved.has(sitting.tile)) {
      reserved.set(sitting.tile, u.id);
      moved.add(u.id); // stay and capture
      continue;
    }
    const pick = targets
      .filter((c) => !reserved.has(c.tile))
      .map((c) => ({ c, s: dist(u, xz(c.tile)) - cityValue(c) }))
      .sort((a, b) => a.s - b.s || a.c.tile - b.c.tile)[0];
    if (pick && (u.kind === "destroyer" || dist(u, xz(pick.c.tile)) < 40)) {
      reserved.set(pick.c.tile, u.id);
      out.push({ kind: "move", id: u.id, tile: pick.c.tile });
      moved.add(u.id);
    }
  }
  // Defend own star cities under threat with spare capturers.
  // Explore with remaining capture units.
  const usedFrontier = new Set<number>();
  const explore = (u: Unit) => {
    const f = frontier
      .filter((i) => !usedFrontier.has(i))
      .map((i) => {
        const p = xz(i);
        return { i, s: dist(u, p) + 0.35 * dist(p, front) };
      })
      .sort((a, b) => a.s - b.s || a.i - b.i)[0];
    if (!f) return false;
    usedFrontier.add(f.i);
    // Mark neighbours used so explorers spread out.
    for (const j of frontier) if (dist(xz(j), xz(f.i)) < 14) usedFrontier.add(j);
    out.push({ kind: "move", id: u.id, tile: f.i });
    return true;
  };
  for (const u of capturers) if (!moved.has(u.id)) explore(u);

  // ---- Warships: hunt visible enemies near our interests, else escort ----
  const ownStars = view.cities.filter((c) => c.team === team && c.star);
  const escortAnchors = [
    ...[...reserved.keys()].map(xz),
    ...ownStars.map((c) => xz(c.tile)),
  ];
  const warships = mine
    .filter((u) => ["cruiser", "submarine", "carrier"].includes(u.kind))
    .sort((a, b) => a.id - b.id);
  warships.forEach((u, k) => {
    if (u.own?.hold) out.push({ kind: "hold", id: u.id, on: false });
    const threat = foes
      .filter((f) => f.kind !== "armor")
      .map((f) => ({ f, d: dist(u, f) }))
      .sort((a, b) => a.d - b.d)[0];
    if (u.kind === "carrier") {
      // Carriers stay back, near the closest anchor to home, guard on.
      if (!u.own?.guard) out.push({ kind: "guard", id: u.id, on: true });
      const a = escortAnchors
        .slice()
        .sort((p, q) => dist(p, home) - dist(q, home))[0];
      if (a && dist(u, a) > 8) out.push({ kind: "move", id: u.id, tile: tileAt(a.x, a.z) });
      return;
    }
    if (threat && threat.d < 25) {
      out.push({ kind: "move", id: u.id, tile: tileAt(threat.f.x, threat.f.z) });
      return;
    }
    const a = escortAnchors.length ? escortAnchors[k % escortAnchors.length] : front;
    if (dist(u, a) > 5) out.push({ kind: "move", id: u.id, tile: tileAt(a.x, a.z) });
  });
  // Submarine blockade if near an enemy lane and nothing to hunt.
  for (const u of mine)
    if (u.kind === "submarine" && u.own?.canBlock && !u.own.blockade)
      out.push({ kind: "blockade", id: u.id, on: true });
  // Carrier boost (screen) when foes nearby.
  for (const u of mine)
    if (u.own?.boost && foes.some((f) => dist(u, f) < 12))
      out.push({ kind: "boost", id: u.id });

  // ---- Planes: scout frontier, AWACS patrol toward front ----
  const baseOf = (home: number) => {
    if (home < 0) return xz(-1 - home);
    const u = mine.find((v) => v.id === home);
    return u ? { x: u.x, z: u.z } : null;
  };
  const scoutTaken = new Set<number>();
  for (const p of view.planes) {
    if (!p.ready) continue;
    const home = baseOf(p.home), from = p.position ?? home;
    if (!from || !home) continue;
    const allowed = (i: number) => p.model !== "awacs" || dist(home, xz(i)) <= 28 * SQ3 + 1e-6;
    const range = 14 * SQ3 - 0.5;
    const cand = frontier
      .filter((i) => allowed(i) && !scoutTaken.has(i) && dist(from, xz(i)) <= range)
      .map((i) => ({ i, s: dist(xz(i), front) + (p.model === "awacs" ? 0 : 0.2 * dist(from, xz(i))) }))
      .sort((a, b) => a.s - b.s || a.i - b.i)[0];
    let tile = cand?.i;
    if (tile === undefined) {
      // Step toward the front within range.
      const d = dist(from, front);
      if (d < 1) continue;
      const k = Math.min(1, (range - 1) / d);
      tile = tileAt(from.x + (front.x - from.x) * k, from.z + (front.z - from.z) * k);
      if (!allowed(tile) || dist(from, xz(tile)) > range) continue;
    }
    for (const j of frontier) if (dist(xz(j), xz(tile)) < 10) scoutTaken.add(j);
    out.push({ kind: p.model === "awacs" ? "patrol" : "scout", id: p.id, tile });
  }

  // ---- Economy ----
  let cash = view.cash;
  const ownCities = view.cities
    .filter((c) => c.own)
    .sort((a, b) => Number(b.capital) - Number(a.capital) || a.tile - b.tile);
  const nDestroyers = mine.filter((u) => u.kind === "destroyer").length;
  const prefs = (c: City): string[] => {
    const b = c.own!.buildings;
    const p: string[] = [];
    if (!b.includes("market")) p.push("market");
    if (nDestroyers < 6) p.push("destroyer");
    if (c.star && !b.includes("walls")) p.push("walls");
    p.push("upgrade", "destroyer", "armor", "cruiser");
    return p;
  };
  for (const c of ownCities) {
    const own = c.own!;
    if (own.jobs.length) continue;
    for (const job of prefs(c)) {
      const offer = own.offers.find((o) => o.job === job);
      if (offer && offer.paid <= cash) {
        cash -= offer.paid;
        out.push({ kind: "buy", id: c.tile, job: offer.job });
        break;
      }
    }
  }
  return out.slice(0, 64);
}
