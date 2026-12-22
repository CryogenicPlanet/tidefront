import { seatDrones, visibleDrones } from "./drone-replay";
import {
  executeCommand,
  planOrders,
  type IdResolver,
  type PlannedStep,
} from "../game/planner";
import { wallHP } from "../game/capture";
import { seatDamage } from "../game/damage-log";
import { decodeDuel, jobs, maxOrders, type Command } from "../schema";
export { decodeDuel, jobs, type Command };
import { recordTurn, type TurnReplay } from "./turn-replay";
import {
  blockadeRadius,
  canSetSensors,
  contactRange,
  emissions,
  hasRadar,
  unitVision,
} from "../game/emissions";
import { isSupportAir } from "../game/unit-spec";
import { inShallows } from "../game/matchups";
import { defaults, type MapOptions } from "../game/archipelago-map";
import {
  create,
  tick,
  canBuy,
  quote,
  recoveryTurns,
  moveLimit,
  income,
  type Kind,
  type Team,
  type State,
} from "../game/isles";
import {
  available,
  canRebase,
  cityBase,
  airCoverCounts,
  portTarget,
  runwayHP,
  runwayClosed,
  canPatrol,
  cityReady,
  cityTarget,
} from "../game/air";
import { provider, canJoin, formation, stations } from "../game/fleet";
import {
  visible,
  seen,
  sources,
  cityVision,
  controllerOf,
  intelOf,
  liveChart,
  scoutPosition,
  passiveContact,
} from "../game/missions";
import { echoes, signature } from "../game/submarine-search";
import {
  shippingLanes,
  tradePartners,
  nearLane,
  supplied,
  tradeRoutes,
} from "../game/supply";
import { controlled, turnIncome } from "../game/domination";

// Record visible pieces as they move, including contacts that enter sight mid-turn.
// Stop a track at loss of sight so playback cannot reveal travel through fog.
export type Track = {
  id: number;
  at?: number;
  team?: Team;
  kind?: Kind;
  max?: number;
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
      peerAway?: boolean;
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
    next: () => ids.size + 1,
    clone: () => handles([...ids.keys()]),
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
function seatResolver(s: Seat): IdResolver {
  return {
    unit: s.units.internal,
    plane: s.planes.internal,
    registerUnit: (id) => {
      s.units.public(id);
    },
    registerPlane: (id) => {
      s.planes.public(id);
    },
  };
}
// `final` lifts the fog for the post-match board. Only `match().view` calls it,
// and only once a winner is decided.
function project(g: State, team: Team, s: Seat, final = false) {
  const op = g.op,
    d = op.contest,
    intel = intelOf(g, team);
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
            ...seatDrones(g, u.id, s.units.public, s.planes.public),
            resumeSonar: u.resumeSonar,
            crossing: u.crossing && { ...u.crossing },
            station: u.station,
            screenReady: u.screenReady,
            radarReady: u.radarReady,
            ...(u.movedUntil !== undefined && u.movedUntil > g.time
              ? { movedUntil: u.movedUntil }
              : {}),
            ...(u.firedUntil !== undefined && u.firedUntil > g.time
              ? { firedUntil: u.firedUntil }
              : {}),
            reloadAt: u.reloadAt,
            sonarUntil: u.sonarUntil,
            moves: moveLimit(g, u),
            hold: u.stance === "hold",
            blocked: u.blocked,
            sonar: u.sonar,
            vision: unitVision(u),
            leader: u.leader === null ? null : s.units.public(u.leader),
            carriers: g.units
              .filter(
                (c) =>
                  canJoin(u, c) && formation(g, c).length < stations.length,
              )
              .map((c) => s.units.public(c.id)),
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
    const lane = g.lanes.get(c.tile);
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
        abandonedFor:
          live && c.team === -1 && c.abandonedFor ? c.abandonedFor : undefined,
        own:
          c.team === team
            ? {
                ...seatDrones(
                  g,
                  cityBase(c.tile),
                  s.units.public,
                  s.planes.public,
                ),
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
  // Enemy readiness is aggregated at visible bases without leaking private stance or orders.
  const airCover = [
    ...contacts
      .filter((u) => u.team !== team && u.kind === "carrier")
      .map((u) => ({
        base: s.units.public(u.id),
        ...airCoverCounts(g, u.id, true),
      })),
    ...cities
      .filter((c) => c.live && c.team !== -1 && c.team !== team && c.level >= 2)
      .map((c) => ({
        base: cityBase(c.tile),
        ...airCoverCounts(g, cityBase(c.tile), true),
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
          (isSupportAir(f.model)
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
    nextUnitId: s.units.next(),
    nextPlaneId: s.planes.next(),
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

// Delegate order validation and scheduling to the single shared game planner
// using cloned seat handles so rejected or pending plans never mutate live state.
function prepare(g: State, t: Team, s: Seat, orders: readonly Command[]) {
  const draftSeat: Seat = {
    units: s.units.clone(),
    planes: s.planes.clone(),
  };
  return planOrders(g, t, orders, seatResolver(draftSeat));
}
function isConcealingOrder(
  command: Command,
  plan: readonly PlannedStep[],
): boolean {
  if (
    (command.kind === "emcon" && command.on) ||
    (command.kind === "sonar" && !command.on) ||
    (command.kind === "dive" && command.on)
  )
    return true;
  // Defer turning off blockade only if this unit has no other order in the same
  // plan (e.g. [area off, attack] must run in validated order so attack pursues).
  if ((command.kind === "area" || command.kind === "blockade") && !command.on) {
    return !plan.some(
      (s) =>
        s.command !== command &&
        "id" in s.command &&
        s.command.id === command.id &&
        !(
          (s.command.kind === "dive" && s.command.on) ||
          (s.command.kind === "emcon" && s.command.on)
        ),
    );
  }
  return false;
}
// Solo playback advances through the normal client ticks. Seal seat orders
// before local edits, then apply the prepared actions without advancing time.
export function soloRival(g: State, plan: (view: View) => readonly Command[]) {
  const rival = seat();
  const contest = g.op.contest;
  if (controllerOf(g, 1) !== "computer" || g.remote)
    throw new Error("Expected a local solo contest");
  g.op.seats[1].controller = "admiral";
  let plannedRound = -1;
  let actions: PlannedStep[] = [];
  let humanStart = new Map<
    number,
    {
      radarOff: boolean;
      sonar: boolean;
      submerged: boolean;
      blockading: false | "covert" | "area";
    }
  >();
  const prepareTurn = () => {
    if (g.winner !== null || plannedRound === contest.round) return;
    humanStart = new Map(
      g.units
        .filter((u) => u.team === 0)
        .map((u) => [
          u.id,
          {
            radarOff: u.radarOff,
            sonar: u.sonar,
            submerged: u.submerged,
            blockading: u.blockading,
          },
        ]),
    );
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
      const ids = seatResolver(rival);
      // Match multiplayer phase parity: human concealing sensor changes made
      // during planning do not retroactively cancel pre-planned rival attacks.
      const saved: Array<{
        u: State["units"][number];
        radarOff: boolean;
        sonar: boolean;
        submerged: boolean;
        blockading: false | "covert" | "area";
      }> = [];
      for (const u of g.units) {
        if (u.team !== 0) continue;
        const start = humanStart.get(u.id);
        if (!start) continue;
        const hidRadar = !start.radarOff && u.radarOff;
        const hidSonar = start.sonar && !u.sonar;
        const hidDive = !start.submerged && u.submerged;
        const hidBlockade = !!start.blockading && !u.blockading;
        if (!hidRadar && !hidSonar && !hidDive && !hidBlockade) continue;
        saved.push({
          u,
          radarOff: u.radarOff,
          sonar: u.sonar,
          submerged: u.submerged,
          blockading: u.blockading,
        });
        if (hidRadar) u.radarOff = start.radarOff;
        if (hidSonar) u.sonar = start.sonar;
        if (hidDive) u.submerged = start.submerged;
        if (hidBlockade) u.blockading = start.blockading;
      }
      for (const action of actions)
        if (!isConcealingOrder(action.command, actions))
          executeCommand(g, 1, ids, action.command, "execute");
      for (const item of saved) {
        item.u.radarOff = item.radarOff;
        item.u.sonar = item.sonar;
        item.u.submerged = item.submerged;
        item.u.blockading = item.blockading;
      }
      for (const action of actions)
        if (isConcealingOrder(action.command, actions))
          executeCommand(g, 1, ids, action.command, "execute");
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
  const plans: (PlannedStep[] | undefined)[] = [];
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
    const d = g.op.contest;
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
    // Synchronize simultaneous commit phases across both seats: execute all
    // non-concealing orders first so one seat going quiet/diving cannot cancel
    // the opponent's legal turn-start targeting orders on initiative parity.
    const failed: number[][] = [[], []];
    const order: readonly Team[] = round % 2 === 0 ? [0, 1] : [1, 0];
    for (const concealing of [false, true] as const) {
      for (const t of order) {
        const seatPlan = plans[t];
        if (!seatPlan) continue;
        const ids = seatResolver(seats[t]);
        for (const step of seatPlan) {
          if (isConcealingOrder(step.command, seatPlan) !== concealing)
            continue;
          if (!executeCommand(g, t, ids, step.command, "execute"))
            failed[t].push(step.index + 1);
        }
      }
    }
    for (const t of order) failed[t].sort((a, b) => a - b);
    plans.length = 0;
    const tracked: [Set<number>, Set<number>] = [new Set(), new Set()];
    const following = record
      ? ([0, 1] as const).flatMap((team) => {
          tracks[team] = [];
          return g.units
            .filter((u) => visible(g, u, team))
            .map((u) => {
              tracked[team].add(u.id);
              const track: Track = {
                id: seats[team].units.public(u.id),
                samples: [[u.x, u.z, u.hp]],
              };
              tracks[team].push(track);
              return { u, team, track, ended: false };
            });
        })
      : [];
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
          if (u.hp > 0) tracked[team].delete(u.id);
          continue;
        }
        if (samplePosition) track.samples.push([u.x, u.z, Math.max(0, u.hp)]);
        if (u.hp <= 0) {
          track.sunkAt = n + 1;
          item.ended = true;
        }
      }
      if (samplePosition) {
        const slot = (n + 1) / 10;
        for (const team of [0, 1] as const) {
          for (const u of g.units) {
            if (tracked[team].has(u.id) || !visible(g, u, team)) continue;
            tracked[team].add(u.id);
            const sunk = u.hp <= 0;
            const track: Track = {
              id: seats[team].units.public(u.id),
              at: slot,
              team: u.team,
              kind: u.kind,
              max: u.max,
              ...(sunk ? { sunkAt: n + 1 } : {}),
              samples: [[u.x, u.z, Math.max(0, u.hp)]],
            };
            tracks[team].push(track);
            following.push({ u, team, track, ended: sunk });
          }
        }
      }
    }
    for (const team of [0, 1])
      tracks[team] = tracks[team].filter(
        ({ at, samples, sunkAt }) =>
          at !== undefined ||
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
