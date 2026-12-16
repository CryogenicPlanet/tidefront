import type { City, State, Team, Unit } from "./isles";
import { crownRules } from "./experiments";
import { rankOf, surfaceUnits } from "./unit-spec";

const turn = 10;
const rounded = (v: number) => Math.round(v * 1e6) / 1e6;
export const isolationTurns = (c: City) =>
  Math.floor((c.isolation ?? 0) / turn);
export const wallHP = (c: City) =>
  c.buildings.includes("walls") ? (c.wallHP ?? 100) : 0;

export function damageWalls(c: City, amount: number) {
  const before = wallHP(c);
  if (!before || !Number.isFinite(amount) || amount <= 0) return 0;
  c.wallHP = Math.max(0, before - amount);
  return before - c.wallHP;
}

export function captureResistance(c: City) {
  if (c.team === -1) return c.abandonedFor ? 75 : 150;
  const turns = Math.min(4, isolationTurns(c));
  const base = [300, 300, 200, 100, 75][turns];
  const walls = [200, 200, 200, 100, 25][turns];
  return base + (walls * wallHP(c)) / 100;
}

export function captureStrength(u: Unit) {
  const base = surfaceUnits[u.kind].capture;
  const rank = rankOf(u.xp);
  return rounded(
    base * (1 + rank / 10) * Math.max(0, Math.min(1, u.hp / u.max)),
  );
}

export function groupStrength(units: Unit[]) {
  return units
    .map(captureStrength)
    .sort((a, b) => b - a)
    .reduce(
      (sum, value, i) => sum + value * ([1, 0.6, 0.35, 0.2][i] ?? 0.1),
      0,
    );
}

const captureRangeSq = 1.85 * 1.85;
export const defendedCaptureRate = 0.25;

// Ships that cannot take a port can still defend their own harbor.
// A garrison slows an incoming claim once, regardless of its size.
export function portDefended(g: State, c: City) {
  if (c.team === -1 || isCrown(g, c)) return false;
  const p = g.grid.tiles[c.tile];
  return g.units.some((u) => {
    if (u.team !== c.team || u.hp <= 0 || u.submerged || u.crossing)
      return false;
    const dx = u.x - p.x,
      dz = u.z - p.z;
    if (dx * dx + dz * dz >= captureRangeSq) return false;
    return (
      surfaceUnits[u.kind].type !== "land" || g.grid.nearest(u.x, u.z).land
    );
  });
}

export function captureRate(g: State, c: City, team: Team) {
  return team !== c.team && portDefended(g, c) ? defendedCaptureRate : 1;
}

function contributions(g: State, c: City) {
  const p = g.grid.tiles[c.tile];
  const groups: [Unit[], Unit[]] = [[], []];
  const units = g.units;
  const px = p.x,
    pz = p.z;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.hp <= 0) continue;
    const dx = u.x - px,
      dz = u.z - pz;
    if (dx * dx + dz * dz >= captureRangeSq) continue;
    const spec = surfaceUnits[u.kind];
    if (spec.capture <= 0) continue;
    if (spec.type === "land" && (!g.grid.nearest(u.x, u.z).land || u.crossing))
      continue;
    groups[u.team].push(u);
  }
  return groups;
}

export function isCrown(g: State, c: City) {
  return g.op.contest.options.format === "crown" && c.star;
}

export function crownContested(g: State, c: City) {
  const groups = contributions(g, c);
  return c.team === -1
    ? !!(groups[0].length && groups[1].length)
    : groups[c.team === 0 ? 1 : 0].length > 0;
}

export function crownProgress(c: City, rules = crownRules) {
  return Math.min(
    1,
    c.team === -1
      ? (c.crownHold ?? 0) / (rules.captureTurns * turn)
      : (c.crownVacant ?? 0) / (rules.neutralTurns * turn),
  );
}

// Ownership lapses independently of the challenger's uninterrupted claim.
// Two empty turns followed by a new arrival must not grant an instant capture.
export function crownCapture(
  g: State,
  c: City,
  index: number,
  dt: number,
): City["team"] | null {
  const groups = contributions(g, c);
  const rules = g.op.contest.rules;
  const side = groups[0].length ? 0 : groups[1].length ? 1 : null;
  if (
    (c.team !== -1 && groups[c.team].length) ||
    (groups[0].length && groups[1].length)
  ) {
    c.progress = 0;
    c.crownVacant = 0;
    c.crownHold = 0;
    g.claimants[index] = null;
    return null;
  }
  c.crownHold =
    side === null
      ? 0
      : rounded((g.claimants[index] === side ? (c.crownHold ?? 0) : 0) + dt);
  g.claimants[index] = side;
  if (c.team !== -1) {
    c.crownVacant = rounded((c.crownVacant ?? 0) + dt);
    c.progress = crownProgress(c, rules);
    if (c.progress < 1 - 1e-8) return null;
    c.crownVacant = 0;
    c.progress = c.crownHold / (rules.captureTurns * turn);
    return -1;
  }
  c.progress = crownProgress(c, rules);
  if (side === null || c.progress < 1 - 1e-8) return null;
  for (const u of groups[side]) u.xp += 20;
  c.crownHold = 0;
  c.progress = 0;
  g.claimants[index] = null;
  return side;
}

export function capturePreview(g: State, c: City, team: Team = 0) {
  const groups = contributions(g, c);
  const resistance = captureResistance(c);
  const strength = rounded(
    groupStrength(groups[team]) - groupStrength(groups[team === 0 ? 1 : 0]),
  );
  const rate = captureRate(g, c, team);
  // A rival's partial claim must be cleared before building our own.
  const progress =
    g.claimants[g.cities.indexOf(c)] === team ? c.progress : -c.progress;
  return {
    strength,
    rate,
    resistance,
    turns:
      strength > 0 && c.team !== team
        ? Math.ceil(((1 - progress) * resistance) / (strength * rate) - 1e-8)
        : null,
  };
}

// Capture progress is a fraction. Changes to supply, walls or the occupying
// force only affect the next increment. Opposing forces cancel by strength.
export function trialCapture(
  g: State,
  c: City,
  index: number,
  dt: number,
): Team | null {
  const groups = contributions(g, c);
  if (!groups[0].length && !groups[1].length && !c.progress) return null;
  const net = rounded(groupStrength(groups[0]) - groupStrength(groups[1]));
  if (!net && groups[0].length) return null;
  const side = net > 0 ? 0 : 1;
  const pressure = Math.abs(net) || 75;
  const change = (pressure * dt) / turn / captureResistance(c);
  if (!net || side === c.team || (c.progress && g.claimants[index] !== side)) {
    c.progress = Math.max(0, c.progress - change);
    if (!c.progress) g.claimants[index] = null;
    return null;
  }
  g.claimants[index] = side;
  c.progress += change * captureRate(g, c, side);
  if (c.progress < 1 - 1e-8) return null;
  for (const u of groups[side]) u.xp += 20;
  return side;
}

export function productionRate(c: City) {
  const turns = isolationTurns(c);
  return turns < 2 ? 1 : turns === 2 ? 0.5 : 0;
}

// The lane reserve includes one normal turn plus any depot bonus. Only
// consume that bonus here, then count the first normal turn as isolation.
export function updateIsolation(g: State, c: City, dt: number) {
  if (c.team === -1) {
    if (c.abandonedFor)
      c.abandonedFor = Math.max(0, rounded(c.abandonedFor - dt));
    return false;
  }
  const lane = g.lanes.get(c.tile);
  if (lane && lane.blockedAt !== null) {
    const elapsed = Math.min(dt, turn - lane.reserve);
    if (elapsed > 0) c.isolation = rounded((c.isolation ?? 0) + elapsed);
  } else {
    if (c.isolation) c.isolation = Math.max(0, rounded(c.isolation - 2 * dt));
  }
  return isolationTurns(c) >= 5;
}
