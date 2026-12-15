import { wallHP } from "../game/capture";
import { seatDamage } from "../game/damage-log";
import { maxOrders } from "./protocol";
import { recordTurn, type TurnReplay } from "./turn-replay";
import { Schema, Option } from "effect";
import {
  blockadeRadius,
  contactRange,
  canSetSensors,
  sensorMode,
  type SensorMode,
  emissions,
  hasRadar,
  unitVision,
} from "../game/emissions";
import { canHit, inShallows } from "../game/matchups";
import { defaults, type MapOptions } from "../game/archipelago-map";
import {
  rush,
  rushCost,
  create,
  tick,
  order,
  engage,
  fleetPreview,
  queueSalvo,
  setStance,
  setLeader,
  standGround,
  canCapture,
  canBuy,
  buy,
  cancelBuild,
  quote,
  recoveryTurns,
  moveLimit,
  income,
  specialties,
  type Team,
  type State,
} from "../game/isles";
import {
  setGrounded,
  setOrbit,
  available,
  canRebase,
  rebase,
  capacity,
  slotCount,
  cityBase,
  airCoverCounts,
  portTarget,
  canPortAttack,
  orderPortAttack,
  runwayHP,
  runwayClosed,
  patrolIssue,
  canPatrol,
  cityReady,
  cityTarget,
  moveAwacs,
  orderCityStrike,
  setDefense,
} from "../game/air";
import { deploy, provider, canJoin, formation, stations } from "../game/fleet";
import {
  visible,
  seen,
  sources,
  cityVision,
  liveChart,
  setDive,
  setSensors,
  scout,
  scoutPosition,
  scoutRange,
  passiveContact,
} from "../game/missions";
import { echoes, signature } from "../game/submarine-search";
import {
  tradePartners,
  nearLane,
  setBlockade,
  supplied,
  tradeRoutes,
} from "../game/supply";
import { controlled } from "../game/domination";

export const jobs = [
  ...specialties,
  "repairWalls",
  "carrier",
  "destroyer",
  "submarine",
  "cruiser",
  "armor",
  "awacs",
  "fighter",
  "upgrade",
] as const;
const id = Schema.Int;
export const Order = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("link"), id, base: id }),
  Schema.Struct({ kind: Schema.Literal("rebase"), id, base: id }),
  Schema.Struct({
    kind: Schema.Literals(["move", "scout", "patrol"]),
    id,
    tile: id,
  }),
  Schema.Struct({
    kind: Schema.Literals(["attack", "salvo", "battery", "air"]),
    id,
    target: id,
  }),
  Schema.Struct({
    kind: Schema.Literals([
      "ground",
      "orbit",
      "cityGuard",
      "hold",
      "dive",
      "sonar",
      "emcon",
      "guard",
      "blockade",
      "area",
    ]),
    id,
    on: Schema.Boolean,
  }),
  Schema.Struct({
    kind: Schema.Literals(["stop", "boost", "stand", "unlink"]),
    id,
  }),
  Schema.Struct({
    kind: Schema.Literal("buy"),
    id,
    job: Schema.Literals(jobs),
  }),
  Schema.Struct({ kind: Schema.Literal("rush"), id, index: id }),
  Schema.Struct({ kind: Schema.Literal("cancel"), id, index: id }),
]);
export type Command = typeof Order.Type;
const Request = Schema.Union([
  Schema.Struct({ type: Schema.Literal("leave") }),
  Schema.Struct({
    type: Schema.Literal("resume"),
    code: Schema.String,
    token: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("host"),
    token: Schema.optional(Schema.String),
    map: Schema.optional(Schema.String),
    name: Schema.optional(Schema.String),
  }),
  Schema.Struct({
    type: Schema.Literal("join"),
    token: Schema.optional(Schema.String),
    name: Schema.optional(Schema.String),
    code: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("submit"),
    round: id,
    orders: Schema.Array(Order),
  }),
]);
const parse = Schema.decodeUnknownOption(Schema.fromJsonString(Request), {
  onExcessProperty: "error",
});
export const decodeDuel = (raw: string) => Option.getOrUndefined(parse(raw));
// Only sample pieces the seat could see at the start of this turn.
// Stop a track at loss of sight so playback cannot reveal travel through fog.
export type Track = {
  id: number;
  sunkAt?: number;
  samples: [[number, number, number], ...[number, number, number][]];
};
export type Reply =
  | { type: "invite"; code: string }
  | {
      type: "state";
      view: View;
      locked?: boolean;
      peerReady?: boolean;
      tracks?: Track[];
      replay?: TurnReplay;
      names: [string, string];
      failed: number[];
    }
  | { type: "away" | "returned" }
  | { type: "ready"; team: Team }
  | { type: "error" | "closed"; message: string };

export function world(
  seed: number,
  dice: number,
  opponent: "human" | "computer" = "human",
  options: MapOptions = defaults,
) {
  const g = create("domination", 13, { ...options, seed }, opponent);
  g.dice = dice;
  return g;
}
// Stable seat-local handles avoid revealing production through gaps in global IDs.
function handles(saved: number[] = []) {
  const ids = new Map<number, number>();
  const reverse = new Map<number, number>();
  saved.forEach((id, i) => {
    ids.set(id, i + 1);
    reverse.set(i + 1, id);
  });
  return {
    keys: () => [...ids.keys()],
    public: (id: number) => {
      if (!ids.has(id)) {
        const key = ids.size + 1;
        ids.set(id, key);
        reverse.set(key, id);
      }
      return ids.get(id)!;
    },
    internal: (key: number) => reverse.get(key),
  };
}
type Keys = { units: number[]; planes: number[] };
function seat(saved?: Keys) {
  return { units: handles(saved?.units), planes: handles(saved?.planes) };
}
type Seat = ReturnType<typeof seat>;
// `final` lifts the fog for the post-match board. Only `match().view` calls it,
// and only once a winner is decided.
function project(g: State, team: Team, s: Seat, final = false) {
  const op = g.op!,
    d = op.contest!,
    intel = team ? op.eastIntel! : op;
  const { tiles, width, height } = g.grid;
  const chart = final ? new Set(tiles.map((t) => t.id)) : intel.chart;
  const ports = final
    ? new Map(g.cities.map((c) => [c.tile, { team: c.team, level: c.level }]))
    : intel.ports;
  const contacts = g.units.filter((u) => final || visible(g, u, team));
  const publicTarget = (id: number | null) => {
    if (id === null) return null;
    if (id >= 0)
      return contacts.some((v) => v.id === id) ? s.units.public(id) : null;
    const port = portTarget(g, id);
    return port &&
      chart.has(port.city.tile) &&
      (final || seen(g, tiles[port.city.tile], team))
      ? id
      : null;
  };
  const units = contacts.map((u) => ({
    id: s.units.public(u.id),
    team: u.team,
    x: u.x,
    z: u.z,
    kind: u.kind,
    hp: u.hp,
    max: u.max,
    area: u.blockading === "area",
    depth:
      u.kind !== "submarine"
        ? null
        : u.submerged
          ? "deep"
          : inShallows(u)
            ? "shallow"
            : "normal",
    own:
      u.team === team
        ? {
            detected:
              u.kind === "submarine" && visible(g, u, team === 0 ? 1 : 0),
            target: publicTarget(u.target),
            targetMode: u.targetMode,
            xp: u.xp,
            station: u.station,
            screenReady: u.screenReady,
            radarReady: u.radarReady,
            reloadAt: u.reloadAt,
            sonarUntil: u.sonarUntil,
            moves: moveLimit(u),
            hold: u.stance === "hold",
            blocked: u.blocked,
            sonar: u.sonar,
            vision: unitVision(u),
            leader: u.leader === null ? null : s.units.public(u.leader),
            carriers:
              u.kind === "destroyer" || u.kind === "cruiser"
                ? g.units
                    .filter(
                      (c) =>
                        canJoin(u, c) &&
                        formation(g, c).length < stations.length,
                    )
                    .map((c) => s.units.public(c.id))
                : [],
            signal: hasRadar(u)
              ? {
                  ...emissions(g, u),
                  range: contactRange(g, u),
                  zone: blockadeRadius(g, u),
                  locked: !u.radarOff && !canSetSensors(g, [u], "quiet", team),
                }
              : null,
            canPing: g.time >= u.sonarUntil,
            warning: passiveContact(g, u),
            dive: u.submerged,
            guard: g.air.defense.has(u.id),
            boost: provider(u) && !u.radarOff && u.screenReady <= g.time,
            blockade: !!u.blockading,
            signature: u.search
              ? { ...signature(u), lastNoise: u.search.lastNoise }
              : null,
            canBlock: nearLane(g, u),
            // A path computed on the full map could disclose uncharted coastlines.
            waypoint: u.waypoint,
          }
        : null,
  }));
  const cities = g.cities.flatMap((c, i) => {
    const memory = ports.get(c.tile);
    if (!memory || !chart.has(c.tile)) return [];
    const live = final || seen(g, tiles[c.tile], team);
    const lane = g.lanes?.get(c.tile);
    return [
      {
        tile: c.tile,
        name: c.name,
        team: memory.team,
        level: memory.level,
        live,
        infrastructure: live
          ? {
              wallHP: wallHP(c),
              runwayHP: runwayHP(c),
              runwayCratered: runwayClosed(c),
              buildings: c.buildings.filter(
                (kind) =>
                  kind === "aviation" || kind === "walls" || kind === "tower",
              ),
            }
          : null,
        star: d.objectives.includes(c),
        capital: d.capitals.includes(c),
        homeCapital: c === d.capitals[team],
        progress: live ? c.progress : null,
        claimant: live && c.progress > 0 ? g.claimants[i] : null,
        own:
          c.team === team
            ? {
                supplied: supplied(g, c),
                guardOnly: d.guardOnly.has(cityBase(c.tile)),
                partners: tradePartners(g, c),
                lane: lane
                  ? {
                      source: lane.source,
                      reserve: lane.reserve,
                    }
                  : null,
                vision: cityVision(c, true),
                recovery: recoveryTurns(g, c),
                buildings: [...c.buildings],
                jobs: c.jobs.map(({ kind, remaining, paid, duration }) => ({
                  paid,
                  duration,
                  kind,
                  remaining,
                })),
                offers: jobs
                  .filter((k) => canBuy(g, team, c, k))
                  .map((job) => ({ job, ...quote(g, c, job) })),
                air: cityReady(g, c, "air"),
                battery: cityReady(g, c, "battery"),
                batteryTargets: c.buildings.includes("battery")
                  ? g.units
                      .filter((u) => cityTarget(g, c, "battery", u))
                      .map((u) => s.units.public(u.id))
                  : [],
              }
            : null,
      },
    ];
  });
  // Enemy readiness is aggregated at visible bases. Never expose plane ids or orders.
  const airCover = [
    ...contacts
      .filter((u) => u.team !== team && u.kind === "carrier")
      .map((u) => ({
        base: s.units.public(u.id),
        ...airCoverCounts(g, u.id),
      })),
    ...cities
      .filter((c) => c.live && c.team !== -1 && c.team !== team && c.level >= 2)
      .map((c) => ({
        base: cityBase(c.tile),
        ...airCoverCounts(g, cityBase(c.tile)),
      })),
  ];
  const bases = [
    ...cities.filter((c) => c.own && c.level >= 2).map((c) => cityBase(c.tile)),
    ...g.units
      .filter((u) => u.team === team && u.kind === "carrier")
      .map((u) => u.id),
  ];
  const planes = g.air.fighters
    .filter((f) => final || f.team === team)
    .map((f) => {
      const pos = scoutPosition(g, f);
      const own = f.team === team;
      return {
        id: s.planes.public(f.id),
        team: f.team,
        model: f.model,
        grounded: f.grounded,
        bases: own
          ? bases
              .filter((b) => canRebase(g, f.id, b, team))
              .map((b) => (b < 0 ? b : s.units.public(b)))
          : [],
        hp: f.hp,
        destination: f.transit
          ? f.transit.to < 0
            ? f.transit.to
            : s.units.public(f.transit.to)
          : null,
        home: f.home < 0 ? f.home : s.units.public(f.home),
        ready:
          own &&
          (f.model === "awacs"
            ? canPatrol(g, f, team)
            : available(g, f.home).includes(f)),
        position: pos ? { x: pos.x, z: pos.z } : null,
      };
    });
  return {
    team,
    width,
    height,
    round: d.round,
    damage: seatDamage(
      g.damageLog?.[team] ?? [],
      s.units.public,
      s.planes.public,
    ),
    time: g.time,
    routes: [...tradeRoutes(g)]
      .filter((r) => r.team === team)
      .map((r) => ({
        port: r.port,
        source: r.source,
        blocked: r.blockedAt !== null,
        path: r.path.filter((i) => chart.has(i)),
      })),
    points: [...d.points],
    occupation: [...d.occupation],
    winner: g.winner,
    ...(g.winner === null ? {} : { history: d.history.turns }),
    controlled: controlled(g, d, team),
    cash: g.cash[team],
    income: income(g, team),
    units,
    cities,
    airCover,
    planes,
    sight: sources(g, team).map(({ x, z, radius }) => ({ x, z, radius })),
    lit: final
      ? [...chart]
      : [...liveChart(g, team)].filter((i) => chart.has(i)),
    elevations: [...chart].flatMap((id) => {
      const t = tiles[id];
      return t.elevation === undefined ? [] : [[id, t.elevation] as const];
    }),
    mountains: [...chart].filter((i) => tiles[i].mountain),
    littoral: [...chart].filter((i) => tiles[i].littoral),
    land: [...chart].filter((i) => tiles[i].land),
    chart: [...chart],
    echoes: final ? [] : echoes(g, team),
    blockades: [...tradeRoutes(g)]
      .filter((r) => r.team === team && r.blockedAt !== null)
      .map((r) => ({
        source: r.source,
        port: r.port,
        path: r.path.filter((i) => chart.has(i)),
      })),
    lanes: [
      ...new Set(
        [...tradeRoutes(g)]
          .filter((r) => r.team === team)
          .flatMap((r) => r.path.filter((i) => chart.has(i))),
      ),
    ],
  };
}
/** The fog-limited board one seat sees. */
export type Board = ReturnType<typeof project>;
/** A seat's view. `reveal`, the whole final board, exists only after the match ends. */
export type View = Board & { reveal?: Board };

// Validate against the frozen planning state. No probes of uncharted terrain,
// no mutations or visibility changes until both plans have been sealed.
function prepare(g: State, t: Team, s: Seat, orders: readonly Command[]) {
  if (orders.length > maxOrders) return;
  const used = new Set<string>();
  let budget = g.cash[t];
  const actions: (() => boolean)[] = [];
  const attacks: (() => boolean)[] = [];
  // City strikes reserve every remaining ready fighter in submission order.
  const departing = new Set<number>();
  const cityWings = new Set<number>();
  const carrierStrikes = new Set<number>();
  const hasWing = (base: number) =>
    available(g, base).some((f) => !departing.has(f.id));
  function detach(plane: { home: number; id: number }) {
    if (
      cityWings.has(plane.home) &&
      available(g, plane.home).some((f) => f.id === plane.id)
    )
      return false;
    departing.add(plane.id);
    return !carrierStrikes.has(plane.home) || hasWing(plane.home);
  }
  const arrivals = new Map<number, number>();
  const support = new Set<number>();
  function reserve(base: number, awacs: boolean) {
    if (awacs) {
      if (support.has(base)) return false;
      support.add(base);
      return true;
    }
    const count = (arrivals.get(base) ?? 0) + 1;
    if (slotCount(g, base) + count > capacity(base, g)) return false;
    arrivals.set(base, count);
    return true;
  }
  const joining = new Map<number, number>();
  const plannedBlockade = new Map<number, boolean>();
  const plannedMode = new Map<number, SensorMode>();
  const plannedDepth = new Map<number, boolean>();
  for (const m of orders) {
    const u = g.units.find(
      (v) => v.id === s.units.internal(m.id) && v.team === t,
    );
    const c = g.cities.find((v) => v.tile === m.id && v.team === t);
    const target =
      "target" in m && m.target >= 0
        ? g.units.find(
            (v) =>
              v.id === s.units.internal(m.target) &&
              v.team !== t &&
              visible(g, v, t),
          )
        : undefined;
    const key =
      (m.kind === "orbit" ||
      m.kind === "ground" ||
      m.kind === "rebase" ||
      m.kind === "scout" ||
      m.kind === "patrol"
        ? "plane"
        : m.kind === "attack" || m.kind === "salvo"
          ? "target"
          : m.kind === "move" || m.kind === "stand" || m.kind === "stop"
            ? "course"
            : m.kind === "link" || m.kind === "unlink"
              ? "membership"
              : m.kind === "rush" || m.kind === "cancel"
                ? "buy"
                : m.kind === "area"
                  ? "blockade"
                  : m.kind) +
      ":" +
      m.id;
    if (used.has(key) || ("tile" in m && !g.grid.tiles[m.tile])) return;
    // Ship courses and individual targets are independent. Armor, a stop
    // order and a salvo by a linked escort still consume both slots.
    const paired =
      m.kind === "stop" ||
      m.kind === "stand" ||
      (m.kind === "salvo" && u?.kind !== "carrier") ||
      (m.kind === "attack" && u?.kind === "armor");
    if (paired) {
      const other = (key === "course:" + m.id ? "target:" : "course:") + m.id;
      if (used.has(other)) return;
      used.add(other);
    }
    used.add(key);
    switch (m.kind) {
      case "orbit":
      case "ground": {
        const f = g.air.fighters.find(
          (f) => f.team === t && f.id === s.planes.internal(m.id),
        );
        if (!f || f.transit || f.scout) return;
        if (
          m.kind === "orbit"
            ? !canPatrol(g, f, t) || !!f.orbit === m.on
            : !!f.orbit || (m.on && f.hp >= 100)
        )
          return;
        actions.push(() =>
          m.kind === "orbit"
            ? setOrbit(g, f, m.on, t)
            : setGrounded(g, f.id, m.on, t),
        );
        break;
      }
      case "cityGuard": {
        const guards = g.op?.contest?.guardOnly;
        if (!c || c.level < 2 || !guards) return;
        const base = cityBase(c.tile);
        actions.push(() => {
          if (m.on) guards.add(base);
          else guards.delete(base);
          return true;
        });
        break;
      }
      case "rush":
        if (
          !c ||
          !c.jobs[m.index]?.remaining ||
          (c.jobs[m.index].kind === "repairWalls" && c.progress > 0) ||
          !supplied(g, c) ||
          (budget -= rushCost(c.jobs[m.index])) < 0
        )
          return;
        actions.push(() => rush(g, c, m.index, t));
        break;
      case "rebase": {
        const f = g.air.fighters.find(
          (a) => a.team === t && a.id === s.planes.internal(m.id),
        );
        const base = m.base < 0 ? m.base : s.units.internal(m.base);
        if (
          !f ||
          base === undefined ||
          !canRebase(g, f.id, base, t) ||
          !reserve(base, f.model === "awacs") ||
          !detach(f)
        )
          return;
        actions.push(() => rebase(g, f.id, base, t));
        break;
      }
      case "buy":
        if (
          !c ||
          !canBuy(g, t, c, m.job) ||
          ((m.job === "fighter" || m.job === "awacs") &&
            !reserve(cityBase(c.tile), m.job === "awacs")) ||
          (budget -= quote(g, c, m.job).paid) < 0
        )
          return;
        actions.push(() => buy(g, c.tile, m.job, t));
        break;
      case "cancel":
        if (!c || !c.jobs[m.index]) return;
        actions.push(() => cancelBuild(g, c.tile, m.index, t));
        break;
      case "air":
      case "battery": {
        if (!c) return;
        const destination =
          m.target < 0
            ? canPortAttack(g, c, m.target, m.kind)
              ? m.target
              : undefined
            : target &&
                cityReady(g, c, m.kind) &&
                cityTarget(g, c, m.kind, target)
              ? target.id
              : undefined;
        if (destination === undefined) return;
        if (m.kind === "air") {
          const base = cityBase(c.tile);
          if (!hasWing(base)) return;
          cityWings.add(base);
        }
        const kind = m.kind;
        actions.push(() => orderCityStrike(g, c, kind, destination, t));
        break;
      }
      case "scout":
      case "patrol": {
        const f = g.air.fighters.find(
          (a) => a.team === t && a.id === s.planes.internal(m.id),
        );
        if (
          !f ||
          f.transit ||
          f.grounded ||
          (m.kind === "scout"
            ? !available(g, f.home).includes(f)
            : !canPatrol(g, f, t))
        )
          return;
        if (m.kind === "scout" && !detach(f)) return;
        const p = g.grid.tiles[m.tile],
          base =
            f.home < 0
              ? g.grid.tiles[-1 - f.home]
              : g.units.find((v) => v.id === f.home);
        const from = scoutPosition(g, f) ?? base;
        if (
          !from ||
          !base ||
          (m.kind === "patrol"
            ? patrolIssue(from, base, p)
            : Math.hypot(from.x - p.x, from.z - p.z) >
              scoutRange * Math.sqrt(3) + 1e-6)
        )
          return;
        actions.push(() =>
          m.kind === "scout"
            ? scout(g, f.id, m.tile, t)
            : moveAwacs(g, f, m.tile, t),
        );
        break;
      }
      default:
        if (!u) return;
        switch (m.kind) {
          case "link": {
            const carrier = g.units.find(
              (v) => v.team === t && v.id === s.units.internal(m.base),
            );
            if (!carrier || !canJoin(u, carrier)) return;
            const size =
              (joining.get(carrier.id) ?? formation(g, carrier).length) + 1;
            if (size > stations.length) return;
            joining.set(carrier.id, size);
            actions.push(() => setLeader(g, u, carrier, t));
            break;
          }
          case "unlink":
            if (u.leader === null) return;
            actions.push(() => setLeader(g, u, null, t));
            break;
          case "move":
            actions.push(() => order(g, u.id, m.tile, t));
            break;
          case "salvo":
          case "attack":
            if (m.target < 0) {
              if (
                m.kind !== "attack" ||
                !canPortAttack(g, u, m.target) ||
                (u.kind === "carrier" && !hasWing(u.id))
              )
                return;
              if (u.kind === "carrier") carrierStrikes.add(u.id);
              attacks.push(() => orderPortAttack(g, u, m.target, t));
              break;
            }
            if (
              !target ||
              !canHit(
                plannedDepth.has(u.id)
                  ? { ...u, submerged: plannedDepth.get(u.id)! }
                  : u,
                target,
              ) ||
              (u.kind === "carrier" && !hasWing(u.id))
            )
              return;
            if (u.kind === "carrier") carrierStrikes.add(u.id);
            if (m.kind === "salvo") {
              actions.push(
                () =>
                  fleetPreview(g, u, target, t).ships.includes(u) &&
                  queueSalvo(g, u, target),
              );
            } else attacks.push(() => engage(g, u.id, target.id, t));
            break;
          case "stop":
            actions.push(() => {
              u.path = [];
              u.target = null;
              u.waypoint = null;
              u.blocked = false;
              return true;
            });
            break;
          case "stand":
            if (!canCapture(u) || u.leader !== null) return;
            actions.push(() => standGround(g, u));
            break;
          case "boost":
            if (
              !provider(u) ||
              u.screenReady > g.time ||
              (plannedMode.get(u.id) ?? sensorMode(u)) === "quiet"
            )
              return;
            actions.push(() => deploy(g, u));
            break;
          case "hold":
            actions.push(() => setStance(g, u.id, m.on ? "hold" : "auto", t));
            break;
          case "guard":
            if (u.kind !== "carrier") return;
            actions.push(() => setDefense(g, u, m.on, t));
            break;
          case "emcon":
          case "sonar": {
            if (plannedMode.has(u.id)) return;
            if (
              m.kind === "emcon"
                ? !hasRadar(u)
                : (u.kind !== "destroyer" && u.kind !== "submarine") ||
                  u.sonar === m.on
            )
              return;
            const mode: SensorMode =
              m.kind === "emcon"
                ? m.on
                  ? "quiet"
                  : "radar"
                : m.on
                  ? "active"
                  : hasRadar(u)
                    ? "radar"
                    : "quiet";
            if (
              sensorMode(u) === mode ||
              !canSetSensors(g, [u], mode, t) ||
              (mode === "quiet" && used.has("boost:" + m.id))
            )
              return;
            plannedMode.set(u.id, mode);
            actions.push(() => setSensors(g, [u], mode, t));
            break;
          }
          case "dive":
            if (
              u.kind !== "submarine" ||
              m.on === u.submerged ||
              (m.on && inShallows(u)) ||
              (m.on && (plannedBlockade.get(u.id) ?? u.blockading))
            )
              return;
            plannedDepth.set(u.id, m.on);
            actions.push(() => setDive(g, u.id, m.on, t));
            break;
          case "area":
          case "blockade":
            if (
              u.kind !== "submarine" ||
              (m.on &&
                (u.submerged ||
                  (m.kind === "blockade" && !nearLane(g, u)) ||
                  plannedDepth.get(u.id)))
            )
              return;
            plannedBlockade.set(u.id, m.on);
            actions.push(() =>
              setBlockade(
                g,
                u.id,
                m.on,
                t,
                m.kind === "area" ? "area" : "covert",
              ),
            );
            break;
        }
    }
  }
  // Resolve individual targets after course, depth and stance changes in either input order.
  return actions.concat(attacks);
}
export type PlanResult =
  | { readonly _tag: "Waiting" }
  | { readonly _tag: "Resolved"; readonly failed: number[][] }
  | { readonly _tag: "Timeout" }
  | { readonly _tag: "Rejected"; readonly message: string };

export function match(g: State, record = false, saved?: Keys[]) {
  const tracks: Track[][] = [[], []];
  const replays: TurnReplay[] = [];
  if (record) g.air.outcomes = new Map();
  const seats = [seat(saved?.[0]), seat(saved?.[1])];
  const plans: ((() => boolean)[] | undefined)[] = [];
  const view = (t: Team): View => {
    const live = project(g, t, seats[t]);
    if (g.winner === null) return live;
    // Copy the handles so the final board never renumbers the seat's IDs.
    const keys = {
      units: seats[t].units.keys(),
      planes: seats[t].planes.keys(),
    };
    return { ...live, reveal: project(g, t, seat(keys), true) };
  };
  const submitPlan = (
    team: Team,
    round: number,
    orders: readonly Command[],
  ): PlanResult => {
    const d = g.op?.contest;
    if (!d || g.winner !== null || round !== d.round || plans[team])
      return { _tag: "Rejected", message: "Turn unavailable" };
    const plan = prepare(g, team, seats[team], orders);
    if (!plan) {
      if (orders.length > maxOrders)
        return {
          _tag: "Rejected",
          message: `Invalid plan. Maximum ${maxOrders} orders.`,
        };
      // Planning only appends actions. The first invalid prefix identifies
      // the offending order without executing or probing the opposing plan.
      let lo = 1,
        hi = orders.length;
      while (lo < hi) {
        const n = Math.floor((lo + hi) / 2);
        if (prepare(g, team, seats[team], orders.slice(0, n))) lo = n + 1;
        else hi = n;
      }
      return {
        _tag: "Rejected",
        message:
          "Invalid order " +
          lo +
          " (" +
          orders[lo - 1].kind +
          "). Check duplicate orders, range, availability, funds and ownership. Nothing committed.",
      };
    }
    plans[team] = plan;
    if (!plans[0] || !plans[1]) return { _tag: "Waiting" };
    g.damageLog = [[], []];
    const following = record
      ? ([0, 1] as const).flatMap((team) => {
          tracks[team] = [];
          return g.units
            .filter((u) => visible(g, u, team))
            .map((u) => {
              const track: Track = {
                id: seats[team].units.public(u.id),
                samples: [[u.x, u.z, u.hp]],
              };
              tracks[team].push(track);
              return { u, team, track, ended: false };
            });
        })
      : [];
    // Fixed initiative alternates by round, independent of packet arrival.
    const failed: number[][] = [[], []];
    for (const t of [round % 2, 1 - (round % 2)]) {
      const seatPlan = plans[t];
      if (!seatPlan) continue;
      seatPlan.forEach((act, i) => {
        if (!act()) failed[t].push(i + 1);
      });
    }
    plans.length = 0;
    const cameras = record
      ? ([0, 1] as const).map((team) => {
          const camera = recordTurn(g, team, seats[team].planes.public);
          replays[team] = camera.replay;
          camera.sample(0);
          return camera;
        })
      : [];
    for (let n = 0; n < 1200 && g.winner === null && d.round === round; n++) {
      tick(g, 0.05, "turn");
      for (const camera of cameras) camera.sample(n + 1);
      if (!record) continue;
      const samplePosition = n < 200 && n % 10 === 9;
      if (!samplePosition && !g.air.impacts.length) continue;
      for (const item of following) {
        const { u, team, track } = item;
        if (item.ended || (!samplePosition && u.hp > 0)) continue;
        if (!visible(g, u, team)) {
          item.ended = true;
          continue;
        }
        if (samplePosition) track.samples.push([u.x, u.z, Math.max(0, u.hp)]);
        if (u.hp <= 0) {
          track.sunkAt = n + 1;
          item.ended = true;
        }
      }
    }
    for (const team of [0, 1])
      tracks[team] = tracks[team].filter(
        ({ samples, sunkAt }) =>
          sunkAt !== undefined ||
          samples.some(
            ([x, z, hp]) =>
              x !== samples[0][0] ||
              z !== samples[0][1] ||
              hp !== samples[0][2],
          ),
      );
    if (g.winner === null && d.round === round) return { _tag: "Timeout" };
    return { _tag: "Resolved", failed };
  };
  /** @deprecated Prefer `submitPlan` for typed `PlanResult` handling. */
  const submit = (team: Team, round: number, orders: readonly Command[]) => {
    const result = submitPlan(team, round, orders);
    switch (result._tag) {
      case "Waiting":
        return "waiting" as const;
      case "Timeout":
        return "timeout" as const;
      case "Rejected":
        return result.message;
      case "Resolved":
        return result.failed;
    }
  };
  return {
    view,
    submit,
    submitPlan,
    tracks,
    replays,
    checkpoint: () => ({
      state: g,
      keys: seats.map((s) => ({
        units: s.units.keys(),
        planes: s.planes.keys(),
      })),
    }),
  };
}
