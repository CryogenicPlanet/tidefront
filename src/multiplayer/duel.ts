import { seatDrones, visibleDrones } from "./drone-replay";
import {
  buyDrone,
  canBuyDrone,
  canOrderDrone,
  droneCost,
  droneHost,
  droneSpace,
  findDrone,
  orderDrone,
} from "../game/ornithopter";
import { availableGold } from "../game/production";
import { wallHP } from "../game/capture";
import { seatDamage } from "../game/damage-log";
import {
  decodeDuel,
  isAirSlotJob,
  jobs,
  maxOrders,
  Order,
  orderCommandsByPhase,
  orderPairedKey,
  orderSlotKey,
  type Command,
} from "../schema";
export { decodeDuel, jobs, Order, type Command };
import { recordTurn, type TurnReplay } from "./turn-replay";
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
  canRush,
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
  type Team,
  type State,
} from "../game/isles";
import { queueRail, railReach } from "../game/rail";
import {
  aircraftHP,
  setGrounded,
  setEscort,
  flightFor,
  setOrbit,
  available,
  interceptors,
  canRebase,
  rebase,
  capacity,
  slotCount,
  supportFull,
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
  scoutHexes,
  scoutPosition,
  passiveContact,
} from "../game/missions";
import { echoes, signature } from "../game/submarine-search";
import {
  shippingLanes,
  tradePartners,
  nearLane,
  setBlockade,
  supplied,
  tradeRoutes,
} from "../game/supply";
import { controlled, turnIncome } from "../game/domination";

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
    intel = team ? (op.eastIntel ?? op.computerIntel)! : op;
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
  // Assign fighter handles before drone handles so opening plane IDs stay stable.
  for (const f of g.air.fighters)
    if (final || f.team === team) s.planes.public(f.id);
  const units = contacts.map((u) => ({
    id: s.units.public(u.id),
    team: u.team,
    x: u.x,
    z: u.z,
    kind: u.kind,
    hp: u.hp,
    max: u.max,
    jammedUntil: u.jammedUntil,
    area: u.blockading === "area",
    depth:
      u.kind !== "submarine"
        ? null
        : u.submerged
          ? ("deep" as const)
          : inShallows(u)
            ? ("shallow" as const)
            : ("normal" as const),
    own:
      u.team === team
        ? {
            detected:
              u.kind === "submarine" && visible(g, u, team === 0 ? 1 : 0),
            target: publicTarget(u.target),
            targetMode: u.targetMode,
            xp: u.xp,
            railTarget: u.railTarget,
            ...seatDrones(u, s.units.public, s.planes.public),
            resumeSonar: u.resumeSonar,
            crossing: u.crossing && { ...u.crossing },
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
            canBlock: nearLane(g, u, true),
            // A path computed on the full map could disclose uncharted coastlines.
            waypoint: u.waypoint,
          }
        : null,
  }));
  const cities = g.cities.flatMap((c, i) => {
    const memory = ports.get(c.tile);
    // The final remaining port in Annihilation is announced even if its
    // surrounding terrain has never been charted.
    if (!memory || (!chart.has(c.tile) && d.options.format !== "annihilation"))
      return [];
    const live = final || seen(g, tiles[c.tile], team);
    const lane = g.lanes?.get(c.tile);
    return [
      {
        tile: c.tile,
        name: c.name,
        team: c.canal ? c.team : memory.team,
        canal: c.canal,
        crownVacant: live ? c.crownVacant : undefined,
        crownHold: live ? c.crownHold : undefined,
        level: c.team === team ? c.level : memory.level,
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
                ...seatDrones(c, s.units.public, s.planes.public),
                supplied: supplied(g, c),
                connected: d.network.connected.has(c.tile),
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
                bomber: cityReady(g, c, "bomber"),
                isolation: c.isolation,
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
        escort: own ? f.escort : undefined,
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
            : f.model === "interceptor"
              ? !f.grounded && !f.transit && !f.scout
              : available(
                  g,
                  f.home,
                  f.model === "bomber" ? "bomber" : "air",
                ).includes(f)),
        position: pos ? { x: pos.x, z: pos.z } : null,
      };
    });
  return {
    team,
    width,
    height,
    format: d.options.format ?? "domination",
    layout: d.options.layout,
    trials: !!d.options.trials,
    rail: d.options.rail ?? "standard",
    vpRate: turnIncome(g, d, team),
    // Trade publishes the possible corridors, including the ones that pass
    // through fog. A seat's partial grid cannot reproduce these paths.
    shippingLanes:
      d.options.format === "trade"
        ? [
            ...shippingLanes(
              team,
              d.capitals[team].tile,
              new Set(
                g.cities
                  .filter((c) => c !== d.capitals[team])
                  .map((c) => c.tile),
              ),
              tiles,
              g.grid.neighbors,
            ),
          ]
        : undefined,
    unitCounts:
      d.options.format === "annihilation"
        ? [0, 1].map((t) => g.units.filter((u) => u.team === t).length)
        : undefined,
    // Locations announced by the scenario never reveal ownership, level,
    // sight or terrain. Twin Locks is the one public ownership indicator.
    markers: g.cities.flatMap((c) => {
      if (
        !c.canal &&
        d.options.format !== "annihilation" &&
        d.options.format !== "trade" &&
        !(
          (d.options.format === "crown" || d.options.format === "expedition") &&
          c.star
        )
      )
        return [];
      return [
        {
          tile: c.tile,
          name: c.name,
          star: !!c.star,
          capital: d.capitals.includes(c),
          homeCapital: d.capitals[team] === c,
          lockOwner: c.canal ? c.team : undefined,
        },
      ];
    }),
    locks:
      d.options.layout === "canal"
        ? tiles.filter((t) => t.lock).map((t) => t.id)
        : [],
    crownPartners:
      d.options.format === "crown" && d.objectives[0]?.team === team
        ? [...d.network.crownPartners]
        : [],
    round: d.round,
    damage: seatDamage(
      g.damageLog?.[team] ?? [],
      s.units.public,
      s.planes.public,
    ),
    time: g.time,
    enemyDrones: visibleDrones(g, team, final),
    buoys: g.buoys
      ?.filter((b) => b.team === team && b.expires > g.time)
      .map(({ tile, expires }) => ({ tile, expires })),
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
    ...(g.winner === null
      ? {}
      : { history: d.history.turns, reason: d.reason }),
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

type PreparedStep = {
  readonly index: number;
  readonly command: Command;
  readonly run: () => boolean;
};

type PrepareResult =
  | { readonly ok: true; readonly steps: PreparedStep[] }
  | { readonly ok: false; readonly failedIndex: number };

// Validate against the frozen planning state in canonical phase order so
// refunds and state changes precede spends and attacks for every client.
function prepare(
  g: State,
  t: Team,
  s: Seat,
  orders: readonly Command[],
): PrepareResult {
  if (orders.length > maxOrders) return { ok: false, failedIndex: maxOrders };
  const used = new Set<string>();
  let budget = availableGold(g, t);
  const planned: PreparedStep[] = [];
  // Phase-ordered validation checks all departures and resumes before strikes.
  const departing = new Set<number>();
  const plannedReady = new Set<number>();
  const hasWing = (base: number, kind: "air" | "bomber" = "air") =>
    available(g, base, kind, plannedReady).some((f) => !departing.has(f.id));
  function detach(plane: { home: number; id: number }) {
    departing.add(plane.id);
    return true;
  }
  const arrivals = new Map<number, number>();
  const freedAirSlots = new Map<number, number>();
  const support = new Set<number>();
  const freedSupport = new Set<number>();
  function reserve(base: number, awacs: boolean) {
    if (awacs) {
      if (support.has(base)) return false;
      if (supportFull(g, base) && !freedSupport.has(base)) return false;
      support.add(base);
      return true;
    }
    const count = (arrivals.get(base) ?? 0) + 1;
    const freed = freedAirSlots.get(base) ?? 0;
    if (slotCount(g, base) - freed + count > capacity(base, g)) return false;
    arrivals.set(base, count);
    return true;
  }
  const incomingDrones = new Map<number, number>();
  const hostId = (base: number) => (base < 0 ? base : s.units.internal(base));
  const joining = new Map<number, number>();
  const plannedBlockade = new Map<number, boolean>();
  const plannedMode = new Map<number, SensorMode>();
  const plannedDepth = new Map<number, boolean>();
  const plannedGuard = new Set<number>();
  const validate = (m: Command): (() => boolean) | undefined => {
    let scheduled: (() => boolean) | undefined;
    const schedule = (run: () => boolean) => {
      scheduled = run;
    };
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
    const key = orderSlotKey(m);
    if (used.has(key) || ("tile" in m && !g.grid.tiles[m.tile])) return;
    const other = orderPairedKey(m, u?.kind);
    if (other) {
      if (used.has(other)) return;
      used.add(other);
    }
    used.add(key);
    switch (m.kind) {
      case "buyDrone": {
        if (!c) return;
        const base = cityBase(c.tile);
        const host = droneHost(g, base);
        if (!host || !canBuyDrone(g, host, t, budget)) return;
        if ((budget -= droneCost) < 0) return;
        const count = (incomingDrones.get(base) ?? 0) + 1;
        if (!droneSpace(g, host, count)) return;
        incomingDrones.set(base, count);
        schedule(() => buyDrone(g, host, t));
        break;
      }
      case "buoy":
      case "torpedo":
      case "return": {
        const found = findDrone(g, s.planes.internal(m.id));
        if (!found || found.host.team !== t) return;
        const order =
          m.kind === "return"
            ? ({ kind: "return" } as const)
            : ({ kind: m.kind, tile: "tile" in m ? m.tile : -1 } as const);
        if (!canOrderDrone(g, found.host, order, t, found.slot)) return;
        schedule(() => orderDrone(g, found.host, order, t, found.slot));
        break;
      }
      case "orbit":
      case "ground": {
        const f = g.air.fighters.find(
          (f) => f.team === t && f.id === s.planes.internal(m.id),
        );
        if (!f || f.transit || f.scout) return;
        if (
          m.kind === "orbit"
            ? !canPatrol(g, f, t) || !!f.orbit === m.on
            : !!f.orbit ||
              !!flightFor(g, f) ||
              (m.on && (f.hp >= aircraftHP || !detach(f)))
        )
          return;
        if (m.kind === "ground" && !m.on && f.grounded) plannedReady.add(f.id);
        schedule(() =>
          m.kind === "orbit"
            ? setOrbit(g, f, m.on, t)
            : setGrounded(g, f.id, m.on, t),
        );
        break;
      }
      case "escort": {
        const f = g.air.fighters.find(
          (a) => a.team === t && a.id === s.planes.internal(m.id),
        );
        if (
          !g.op?.contest?.options.trials ||
          !f ||
          f.model !== "interceptor" ||
          f.transit ||
          f.scout ||
          f.grounded ||
          flightFor(g, f) ||
          departing.has(f.id)
        )
          return;
        schedule(() =>
          setEscort(g, f.id, m.role === "defense" ? undefined : m.role, t),
        );
        break;
      }
      case "cityGuard": {
        const guards = g.op?.contest?.guardOnly;
        if (!c || c.level < 2 || !guards) return;
        const base = cityBase(c.tile);
        schedule(() => {
          if (m.on) guards.add(base);
          else guards.delete(base);
          return true;
        });
        break;
      }
      case "rush":
        if (!c || !canRush(g, c, m.index, t, budget)) return;
        budget -= rushCost(c.jobs[m.index]);
        schedule(() => rush(g, c, m.index, t));
        break;
      case "rebase": {
        const internal = s.planes.internal(m.id);
        const base = hostId(m.base);
        if (base === undefined) return;
        const f = g.air.fighters.find((a) => a.team === t && a.id === internal);
        if (f) {
          if (
            !canRebase(g, f.id, base, t, true) ||
            !reserve(base, f.model === "awacs") ||
            !detach(f)
          )
            return;
          schedule(() => rebase(g, f.id, base, t));
          break;
        }
        const found = findDrone(g, internal);
        const arrival = droneHost(g, base);
        if (
          !found ||
          found.host.team !== t ||
          !arrival ||
          arrival.team !== t ||
          !canOrderDrone(g, found.host, { kind: "rebase", base }, t, found.slot)
        )
          return;
        const count = (incomingDrones.get(base) ?? 0) + 1;
        if (!droneSpace(g, arrival, count)) return;
        incomingDrones.set(base, count);
        schedule(() =>
          orderDrone(g, found.host, { kind: "rebase", base }, t, found.slot),
        );
        break;
      }
      case "buy":
        if (
          !c ||
          !canBuy(g, t, c, m.job, budget, { ignoreAirSlots: true }) ||
          ((m.job === "awacs" || isAirSlotJob(m.job)) &&
            !reserve(cityBase(c.tile), m.job === "awacs")) ||
          (budget -= quote(g, c, m.job).paid) < 0
        )
          return;
        schedule(() => buy(g, c.tile, m.job, t));
        break;
      case "cancel": {
        const job = c?.jobs[m.index];
        if (!c || !job) return;
        budget += job.paid;
        const base = cityBase(c.tile);
        if (job.kind === "awacs") freedSupport.add(base);
        else if (isAirSlotJob(job.kind))
          freedAirSlots.set(base, (freedAirSlots.get(base) ?? 0) + 1);
        schedule(() => cancelBuild(g, c.tile, m.index, t));
        break;
      }
      case "air":
      case "bomber":
      case "battery": {
        if (!c) return;
        const destination =
          m.target < 0
            ? canPortAttack(g, c, m.target, m.kind, plannedReady)
              ? m.target
              : undefined
            : target &&
                cityReady(g, c, m.kind, plannedReady) &&
                cityTarget(g, c, m.kind, target)
              ? target.id
              : undefined;
        if (destination === undefined) return;
        if (m.kind !== "battery") {
          const base = cityBase(c.tile);
          if (!hasWing(base, m.kind)) return;
        }
        const kind = m.kind;
        schedule(() => orderCityStrike(g, c, kind, destination, t));
        break;
      }
      case "scout":
      case "patrol": {
        const internal = s.planes.internal(m.id);
        const f = g.air.fighters.find((a) => a.team === t && a.id === internal);
        if (!f && m.kind === "patrol") {
          const found = findDrone(g, internal);
          if (
            !found ||
            found.host.team !== t ||
            !canOrderDrone(
              g,
              found.host,
              { kind: "patrol", tile: m.tile },
              t,
              found.slot,
            )
          )
            return;
          schedule(() =>
            orderDrone(
              g,
              found.host,
              { kind: "patrol", tile: m.tile },
              t,
              found.slot,
            ),
          );
          break;
        }
        if (
          !f ||
          f.transit ||
          f.grounded ||
          (m.kind === "scout"
            ? !interceptors(g, f.home).includes(f)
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
              scoutHexes(f) * Math.sqrt(3) + 1e-6)
        )
          return;
        schedule(() =>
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
            schedule(() => setLeader(g, u, carrier, t));
            break;
          }
          case "unlink":
            if (u.leader === null) return;
            schedule(() => setLeader(g, u, null, t));
            break;
          case "move":
            schedule(() => order(g, u.id, m.tile, t));
            break;
          case "rail": {
            const tile = g.grid.tiles[m.tile];
            const origin = g.grid.nearest(u.x, u.z);
            // Reject invalid inputs using observable information only. Hidden
            // ridges along the path are checked by queueRail at resolution.
            if (
              !g.op?.contest?.options.trials ||
              u.kind !== "battleship" ||
              u.hp <= 0 ||
              u.reloadAt > (Math.floor(g.time / 10) + 1) * 10 ||
              origin === tile ||
              Math.hypot(tile.x - origin.x, tile.z - origin.z) >
                railReach(u) * Math.sqrt(3) + 1e-6 ||
              !seen(g, tile, t)
            )
              return;
            schedule(() => queueRail(g, u, tile));
            break;
          }
          case "salvo":
          case "attack":
            if (u.kind === "armor") return;
            if (m.target < 0) {
              if (
                m.kind !== "attack" ||
                !canPortAttack(g, u, m.target, "air", plannedReady) ||
                (u.kind === "carrier" &&
                  (plannedGuard.has(u.id) || !hasWing(u.id)))
              )
                return;
              schedule(() => orderPortAttack(g, u, m.target, t));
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
              (u.kind === "carrier" &&
                (plannedGuard.has(u.id) || !hasWing(u.id)))
            )
              return;
            if (m.kind === "salvo") {
              schedule(
                () =>
                  fleetPreview(g, u, target, t).ships.includes(u) &&
                  queueSalvo(g, u, target),
              );
            } else schedule(() => engage(g, u.id, target.id, t));
            break;
          case "stop":
            schedule(() => {
              u.path = [];
              u.target = null;
              u.waypoint = null;
              u.blocked = false;
              return true;
            });
            break;
          case "stand":
            if (!canCapture(u) || u.leader !== null) return;
            schedule(() => standGround(g, u));
            break;
          case "boost":
            if (
              !provider(u) ||
              u.screenReady > g.time ||
              (plannedMode.get(u.id) ?? sensorMode(u)) === "quiet"
            )
              return;
            schedule(() => deploy(g, u));
            break;
          case "hold":
            schedule(() => setStance(g, u.id, m.on ? "hold" : "auto", t));
            break;
          case "guard":
            if (u.kind !== "carrier") return;
            if (m.on) plannedGuard.add(u.id);
            else plannedGuard.delete(u.id);
            schedule(() => setDefense(g, u, m.on, t));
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
            schedule(() => setSensors(g, [u], mode, t));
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
            schedule(() => setDive(g, u.id, m.on, t));
            break;
          case "area":
          case "blockade": {
            const submerged = plannedDepth.get(u.id) ?? u.submerged;
            if (
              u.kind !== "submarine" ||
              (m.on &&
                (submerged ||
                  (m.kind === "blockade" &&
                    !nearLane(g, u, plannedDepth.get(u.id) === false))))
            )
              return;
            plannedBlockade.set(u.id, m.on);
            schedule(() =>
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
    return scheduled;
  };
  const indexed = orderCommandsByPhase(
    orders.map((command, index) => ({ command, index })),
    (entry) => entry.command,
  );
  for (const { command, index } of indexed) {
    const run = validate(command);
    if (!run) return { ok: false, failedIndex: index };
    planned.push({ index, command, run });
  }
  return { ok: true, steps: planned };
}
// Solo playback advances through the normal client ticks. Seal seat orders
// before local edits, then apply the prepared actions without advancing time.
export function soloRival(g: State, plan: (view: View) => readonly Command[]) {
  const rival = seat();
  const contest = g.op?.contest;
  if (!contest || !g.op?.computerIntel || g.op.eastIntel || g.remote)
    throw new Error("Expected a local solo contest");
  g.op.admiral = true;
  let plannedRound = -1;
  let actions: PreparedStep[] = [];
  const prepareTurn = () => {
    if (g.winner !== null || plannedRound === contest.round) return;
    const commands = plan(project(g, 1, rival));
    const prepared = prepare(g, 1, rival, commands);
    if (prepared.ok) actions = prepared.steps;
    else {
      // A rejected command must not stall playback or discard unrelated orders.
      const valid: Command[] = [];
      actions = [];
      for (const command of commands) {
        const next = prepare(g, 1, rival, [...valid, command]);
        if (next.ok) {
          valid.push(command);
          actions = next.steps;
        }
      }
    }
    plannedRound = contest.round;
  };
  prepareTurn();
  return {
    prepareTurn,
    commit() {
      if (g.winner !== null || plannedRound !== contest.round) return;
      for (const action of actions) action.run();
      actions = [];
    },
  };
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
  const plans: (PreparedStep[] | undefined)[] = [];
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
    if (orders.length > maxOrders)
      return {
        _tag: "Rejected",
        message: `Invalid plan. Maximum ${maxOrders} orders.`,
      };
    const plan = prepare(g, team, seats[team], orders);
    if (!plan.ok) {
      return {
        _tag: "Rejected",
        message:
          "Invalid order " +
          (plan.failedIndex + 1) +
          " (" +
          orders[plan.failedIndex].kind +
          "). Check duplicate orders, range, availability, funds and ownership. Nothing committed.",
      };
    }
    plans[team] = plan.steps;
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
      for (const step of seatPlan) {
        if (!step.run()) failed[t].push(step.index + 1);
      }
      failed[t].sort((a, b) => a - b);
    }
    plans.length = 0;
    const cameras = record
      ? ([0, 1] as const).map((team) => {
          const camera = recordTurn(
            g,
            team,
            seats[team].planes.public,
            seats[team].units.public,
          );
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
  return {
    view,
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
