import { droneWear, sampleEnemyDrones, seatDroneState } from "./drone-replay";
import {
  droneHost,
  type Heli,
  type Drone,
  type Buoy,
} from "../game/ornithopter";
import { combatTime } from "../game/air";
import { seen, visible } from "../game/missions";
import type { State, Team } from "../game/isles";
import {
  flightHistory,
  sampleFlights,
  visibleLoss,
  type PlaneSample,
} from "./flight-replay";
import { sampleProjectiles, type ProjectileSample } from "./projectile-replay";

// One clock across the movement window and its combat tail, in 50 ms ticks.
// A visibility break ends a track. Never connect the dots through fog.
type Position = [x: number, z: number, y: number];
type Shot = {
  at: number;
  kind: ProjectileSample["kind"];
  warningOnly?: true;
  path: [...Position, ...([] | [number, number])][];
  outcome?: "hit" | "blocked" | "miss";
};
type Flight = {
  at: number;
  id: number;
  team: Team;
  model: PlaneSample["model"];
  wear?: [index: number, percent: number][];
  path: [
    ...Position,
    size: number,
    lift: number,
    ...([] | [x: number, z: number, left: number]),
  ][];
};
type DroneTrack = {
  at: number;
  wear?: [index: number, percent: number][];
  lost?: true;
  path: [x: number, z: number, lift: number][];
};
export type TurnReplay = {
  enemyDrones?: DroneTrack[];
  buoys?: { at: number; tile: number; expires: number }[];
  beams?: {
    at: number;
    source: number;
    from: number;
    to: number;
    pulse: boolean;
  }[];
  drones?: {
    at: number;
    droneId: number;
    home: number;
    state: Heli;
    hp: number;
    mission?: Drone["mission"];
  }[];
  sam?: {
    gun?: true;
    at: number;
    source?: number;
    plane?: number;
    from: { x: number; z: number };
    to: { x: number; z: number };
    missileHeight?: number;
    missed?: true;
  }[];
  ticks: number;
  losses: { at: number; id: number }[];
  shots: Shot[];
  flights: Flight[];
  effects: {
    at: number;
    x: number;
    z: number;
    kind: "hit" | "air" | "heavy";
  }[];
};

// Exhaustive check over every TurnReplay channel so adding a new replay stream
// cannot be silently skipped by the client playback gate.
const replayChannelKeys = {
  enemyDrones: true,
  buoys: true,
  beams: true,
  drones: true,
  sam: true,
  losses: true,
  shots: true,
  flights: true,
  effects: true,
} as const satisfies Record<keyof Omit<TurnReplay, "ticks">, true>;

export function hasReplayActivity(
  replay: TurnReplay | undefined,
  tracks: readonly unknown[] | undefined,
): boolean {
  if (tracks?.length) return true;
  if (!replay) return false;
  for (const key of Object.keys(replayChannelKeys) as Array<
    keyof typeof replayChannelKeys
  >) {
    if (replay[key]?.length) return true;
  }
  return false;
}
const round = (n: number) => Math.round(1000 * n) / 1000;

export function recordTurn(
  g: State,
  team: Team,
  planeId: (id: number) => number,
  unitId?: (id: number) => number,
) {
  const replay: TurnReplay = {
    ticks: 200,
    losses: [],
    shots: [],
    flights: [],
    effects: [],
  };
  const history = flightHistory();
  const flights = new Map<number, Flight>();
  const shown = new Map<number, number>();
  const bands = new Map<number, number>();
  const releasing = new Set<number>();
  const ids = new Map<object, number>();
  const shots = new Map<number, Shot>();
  const tracks = new WeakMap<Drone, DroneTrack>();
  const activeTracks = new Map<Drone, DroneTrack>();
  const buoys = new WeakSet<Buoy>();
  const droneStates = new Map<
    number,
    { state: Heli; home: number; hp: number }
  >();
  const recordedBeams = new WeakSet<object>();
  function id(round: object) {
    if (!ids.has(round)) ids.set(round, ids.size + 1);
    return ids.get(round)!;
  }
  function sample(at: number) {
    const now = combatTime(g);
    const seenEnemy = new Set<Drone>();
    sampleEnemyDrones(g, team, (drone, x, z, lift) => {
      seenEnemy.add(drone);
      let track = tracks.get(drone);
      if (!track || track.at + track.path.length !== at) {
        track = { at, path: [] };
        tracks.set(drone, track);
        (replay.enemyDrones ??= []).push(track);
      }
      activeTracks.set(drone, track);
      const wear = droneWear(drone);
      if ((track.wear?.at(-1)?.[1] ?? 0) !== wear)
        (track.wear ??= []).push([track.path.length, wear]);
      track.path.push([round(x), round(z), round(lift)]);
    });
    for (const [drone, track] of activeTracks) {
      if (seenEnemy.has(drone)) continue;
      if (
        at > 0 &&
        track.at + track.path.length === at &&
        drone.state.mode === "lost"
      )
        track.lost = true;
      activeTracks.delete(drone);
    }
    for (const buoy of g.buoys ?? []) {
      if (buoy.team !== team || buoys.has(buoy)) continue;
      buoys.add(buoy);
      if (at)
        (replay.buoys ??= []).push({
          at,
          tile: buoy.tile,
          expires: buoy.expires,
        });
    }
    // Only own transitions are private replay data. A rival's destination and
    // slot count must never be sent, even if their destroyer is visible.
    if (unitId) {
      const liveIds = new Set<number>();
      for (const d of g.air.drones) {
        if (d.team !== team || !droneHost(g, d.home)) continue;
        liveIds.add(d.id);
        const pubHome = d.home < 0 ? d.home : unitId(d.home);
        const prev = droneStates.get(d.id);
        // Damage, repairs, or rebasing can change HP/home without changing state identity.
        if (
          prev &&
          prev.state === d.state &&
          prev.home === pubHome &&
          prev.hp === d.hp
        )
          continue;
        droneStates.set(d.id, { state: d.state, home: pubHome, hp: d.hp });
        if (at)
          (replay.drones ??= []).push({
            at,
            droneId: planeId(d.id),
            home: pubHome,
            state: seatDroneState(d.state, unitId),
            hp: d.hp,
            ...(d.mission ? { mission: d.mission } : {}),
          });
      }
      for (const [idKey, prev] of droneStates.entries()) {
        if (liveIds.has(idKey)) continue;
        droneStates.delete(idKey);
        if (at)
          (replay.drones ??= []).push({
            at,
            droneId: planeId(idKey),
            home: prev.home,
            state: { mode: "lost" },
            hp: 0,
          });
      }
    }
    // Emit once at release. Never serialize world IDs, hidden hits or terrain cells.
    if (unitId && at > 0)
      for (const flash of g.flashes ?? []) {
        if (flash.time !== g.time || recordedBeams.has(flash)) continue;
        recordedBeams.add(flash);
        const source = g.units.find((u) => u.id === flash.source);
        if (
          !source ||
          (source.team !== team &&
            (!visible(g, source, team) ||
              !seen(g, g.grid.tiles[flash.to], team)))
        )
          continue;
        (replay.beams ??= []).push({
          at,
          source: unitId(source.id),
          from: flash.from,
          to: flash.to,
          pulse: flash.pulse,
        });
      }
    if (at % 2 === 0) {
      for (const p of sampleFlights(
        g,
        team,
        now,
        planeId,
        (internal, handle, wear) => {
          shown.set(internal, handle);
          bands.set(handle, wear);
        },
        history,
      )) {
        let f = flights.get(p.id);
        if (!f || f.at + 2 * f.path.length !== at) {
          f = { at, id: p.id, team: p.team, model: p.model, path: [] };
          flights.set(p.id, f);
          replay.flights.push(f);
        }
        const wear = bands.get(p.id) ?? 0;
        if ((f.wear?.at(-1)?.[1] ?? 0) !== wear)
          (f.wear ??= []).push([f.path.length, wear]);
        const pose: [...Position, number, number] = [
          round(p.x),
          round(p.z),
          round(p.y),
          round(p.size),
          round(p.lift),
        ];
        // Never restart the same pass if the aircraft or aim went dark.
        if (
          p.release &&
          (!releasing.has(p.id) || f.path.at(-1)?.length === 8)
        ) {
          const { x, z, left } = p.release;
          f.path.push([...pose, round(x), round(z), round(left)]);
          releasing.add(p.id);
        } else f.path.push(pose);
        replay.ticks = Math.max(replay.ticks, at + 2);
      }
    }
    for (const effect of g.samEffects ?? []) {
      if (!at || effect.time !== now) continue;
      const source = g.units.find((u) => u.id === effect.source);
      if (!source || !visible(g, source, team)) continue;
      if (
        source.team !== team &&
        (!seen(g, effect.from, team) || !seen(g, effect.to, team))
      )
        continue;
      // A plane could have disappeared into fog since the last pass. Only
      // attach handles already visible in this frame's sampled track.
      const handle =
        effect.plane === undefined ? undefined : shown.get(effect.plane);
      const flight = handle === undefined ? undefined : flights.get(handle);
      replay.ticks = Math.max(replay.ticks, at + 18);
      (replay.sam ??= []).push({
        at,
        ...(effect.missed ? { missed: true as const } : {}),
        ...(effect.gun ? { gun: true as const } : {}),
        from: effect.from,
        to: effect.to,
        ...(effect.missileHeight !== undefined
          ? { missileHeight: effect.missileHeight }
          : {}),
        ...(unitId ? { source: unitId(source.id) } : {}),
        ...(flight &&
        (at < flight.at + 2 * flight.path.length ||
          (at === flight.at + 2 * flight.path.length &&
            g.air.losses.some((f) => f.id === effect.plane)))
          ? { plane: flight.id }
          : {}),
      });
    }
    for (const p of sampleProjectiles(g, team, now, id)) {
      let s = shots.get(p.id);
      if (
        !s ||
        s.at + s.path.length !== at ||
        s.warningOnly !== p.warningOnly
      ) {
        s = {
          at,
          kind: p.kind,
          ...(p.warningOnly ? { warningOnly: true as const } : {}),
          path: [],
        };
        shots.set(p.id, s);
        replay.shots.push(s);
      }
      const pos: Position = [round(p.x), round(p.z), round(p.y)];
      s.path.push(
        p.warning ? [...pos, round(p.warning[0]), round(p.warning[1])] : pos,
      );
      replay.ticks = Math.max(replay.ticks, at + 1);
    }
    if (!at) return;
    for (const f of g.air.losses) {
      // Never allocate a handle or report an unseen enemy loss.
      const id = f.team === team ? planeId(f.id) : shown.get(f.id);
      if (id === undefined) continue;
      if (f.team !== team) {
        const flight = flights.get(id);
        const last = flight?.path.at(-1);
        if (
          !flight ||
          !last ||
          flight.at + flight.path.length * 2 < at ||
          !visibleLoss(g, f, team, now, history)
        )
          continue;
      }
      replay.losses.push({ at, id });
      replay.ticks = Math.max(replay.ticks, at + 1);
    }
    for (const [r, result] of g.air.outcomes ?? []) {
      const s = shots.get(ids.get(r) ?? -1);
      if (!s || s.at + s.path.length !== at) continue;
      if (s.warningOnly && result !== "blocked") continue;
      s.outcome = result;
      replay.ticks = Math.max(replay.ticks, at + 1);
    }
    for (const [kind, events] of [
      ["hit", g.air.impacts],
      ["air", g.air.events],
    ] as const) {
      for (const p of events) {
        if (
          !seen(g, p, team) &&
          !(kind === "hit" && "team" in p && p.team === team)
        )
          continue;
        replay.effects.push({
          at,
          x: p.x,
          z: p.z,
          kind: "heavy" in p && p.heavy ? "heavy" : kind,
        });
        replay.ticks = Math.max(replay.ticks, at + 1);
      }
    }
  }
  return { replay, sample };
}
