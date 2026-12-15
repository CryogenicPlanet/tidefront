import { combatTime } from "../game/air";
import { seen } from "../game/missions";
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
export type TurnReplay = {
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
const round = (n: number) => Math.round(1000 * n) / 1000;

export function recordTurn(
  g: State,
  team: Team,
  planeId: (id: number) => number,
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
  function id(round: object) {
    if (!ids.has(round)) ids.set(round, ids.size + 1);
    return ids.get(round)!;
  }
  function sample(at: number) {
    const now = combatTime(g);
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
      if (!s || s.at + s.path.length !== at || s.warningOnly) continue;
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
