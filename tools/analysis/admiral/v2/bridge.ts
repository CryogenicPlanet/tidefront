// Batch protocol for the offline Torch learner. Only seat projections enter features.
import {
  match,
  world,
  type View,
  type Command,
} from "../../../../src/multiplayer/duel";
import { diceForSeed, mapOptionsForPreset } from "../env";
import { createAdmiralAgent } from "../policy";
import { INITIAL_GENOME, type AdmiralGenome, validateGenome } from "../genome";

const position = (v: View, tile: number) => {
  const r = Math.floor(tile / v.width);
  return {
    x: Math.sqrt(3) * ((tile % v.width) + 0.5 * (r % 2) - (v.width - 1) / 2),
    z: 1.5 * (r - (v.height - 1) / 2),
  };
};
type Point = { x: number; z: number };
const distance = (a: Point, b: Point) =>
  Math.hypot(a.x - b.x, a.z - b.z) / Math.sqrt(3);
export function observe(v: View) {
  const t = v.team;
  const ships = v.units.filter((u) => u.team === t);
  const free = ships.filter(
    (u) =>
      u.kind === "destroyer" &&
      u.own?.leader === null &&
      !v.cities.some(
        (c) => c.team !== t && distance(u, position(v, c.tile)) < 1.07,
      ),
  );
  const ports = v.cities.map((c) => {
    const p = position(v, c.tile);
    const nearby = v.units.filter((u) => distance(u, p) < 8);
    const friends = nearby.filter((u) => u.team === t).length;
    return {
      tile: c.tile,
      p,
      fields: [
        +c.star,
        +c.capital,
        +(c.team === t),
        +(c.team === -1),
        +c.live,
        c.level / 4,
        c.progress ?? 0,
        +(c.claimant === t),
        friends / 5,
        (nearby.length - friends) / 5,
        +!!c.own?.supplied,
      ],
    };
  });
  const global = [
    v.round / 40,
    v.points[t] / 100,
    v.points[1 - t] / 100,
    v.occupation[t] / 30,
    v.occupation[1 - t] / 30,
    v.income / 30,
    v.cash / 100,
    v.controlled / 4,
    ships.length / 12,
    (v.units.length - ships.length) / 12,
    v.chart.length / (v.width * v.height),
    v.cities.filter((c) => c.own).length / 13,
  ];
  return {
    global,
    ids: free.map((u) => u.id),
    fixed: ports.map((c) =>
      ships.some(
        (u) =>
          ["armor", "frigate", "destroyer"].includes(u.kind) &&
          distance(u, c.p) < 1.07,
      ),
    ),
    held: ports.map((c) =>
      ships.some((u) => u.kind === "destroyer" && distance(u, c.p) < 1.07),
    ),
    tiles: ports.map((c) => c.tile),
    pairs: free.map((u) =>
      ports.map((c) => {
        const d = distance(u, c.p);
        return [
          ...c.fields,
          d / 40,
          1 / (1 + d),
          +(d < 6),
          +(u.own?.waypoint === c.tile),
          u.hp / u.max,
          +!!u.own?.blocked,
          free.filter((other) => distance(other, c.p) < d).length / 6,
        ];
      }),
    ),
  };
}
type Frame = ReturnType<typeof observe>;
export function redirect(plan: Command[], obs: Frame, choices: number[]) {
  if (choices.length !== obs.ids.length) throw Error("Mismatched fleet");
  return plan.map((cmd) => {
    if (cmd.kind !== "move") return cmd;
    const option = choices[obs.ids.indexOf(cmd.id)];
    if (!option) return cmd; // 0 delegates to existing scouting / movement.
    const tile = obs.tiles[option - 1];
    if (tile === undefined) throw Error("Unknown port");
    return { ...cmd, tile };
  });
}
type Opponent = "veteran" | "standard" | "self" | "initial" | "frozen";
function episode(
  seed: number,
  enemy: Opponent,
  genome: AdmiralGenome,
  seat: 0 | 1,
  roll: number,
  coordinated?: (genome: AdmiralGenome) => { plan(v: View): Command[] },
) {
  const native = enemy === "veteran" || enemy === "standard";
  if (native && seat) throw Error("CPU requires the second seat");
  const g = world(
    seed,
    diceForSeed(seed + roll),
    native ? "computer" : "human",
    {
      ...mapOptionsForPreset("compact", seed),
      variedStarts: true,
    },
  );
  const op = g.op!;
  if (enemy === "veteran") op.policy = "rules";
  const d = op.contest!,
    m = match(g, false);
  const agents = ([0, 1] as const).map((t) =>
    ((t === seat || enemy === "self") && coordinated
      ? coordinated
      : createAdmiralAgent)(
      t !== seat && enemy === "initial" ? INITIAL_GENOME : genome,
    ),
  );
  const prepare = (t: 0 | 1) => {
    // Project the CPU's pre-turn information for imitation only. Restore CPU control before tick.
    if (t && native && op.computerIntel) op.eastIntel = op.computerIntel;
    const v = m.view(t);
    if (t && native) delete op.eastIntel;
    const plan = t && native ? [] : agents[t].plan(v);
    return { obs: observe(v), plan };
  };
  const frame = () => [prepare(0), prepare(1)];
  let current = frame();
  return {
    read: () =>
      current.map(({ obs, plan }) => ({
        ...obs,
        defaults: obs.ids.map((id) => {
          const order = plan.find((c) => c.kind === "move" && c.id === id);
          return order?.kind === "move" ? obs.tiles.indexOf(order.tile) + 1 : 0;
        }),
        occupied: obs.tiles.map(
          (tile, i) =>
            obs.fixed[i] ||
            plan.some(
              (c) =>
                c.kind === "move" && c.tile === tile && !obs.ids.includes(c.id),
            ),
        ),
        reserved: obs.tiles.map(
          (tile, i) =>
            plan.some(
              (c) =>
                c.kind === "move" && c.tile === tile && obs.ids.includes(c.id),
            ) || obs.held[i],
        ),
        eligible: obs.ids.map((id) =>
          plan.some((c) => c.kind === "move" && c.id === id),
        ),
      })),
    step(choices: number[][]) {
      const keys = m.checkpoint().keys[1].units;
      // Retain unit references even when the simulation removes sunk ships.
      const teachers = native
        ? current[1].obs.ids.map((id) =>
            g.units.find((x) => x.id === keys[id - 1]),
          )
        : [];
      const plans = current.map(({ obs, plan }, t) =>
        t === seat || enemy === "self" ? redirect(plan, obs, choices[t]) : plan,
      );
      const round = d.round;
      const a = m.submitPlan(0, round, plans[0]);
      if (a._tag !== "Waiting") throw Error(JSON.stringify(a));
      const b = m.submitPlan(1, round, plans[1]);
      if (b._tag !== "Resolved") throw Error(JSON.stringify(b));
      // Weak route labels. Ignore unobserved ports and ships without a clear destination.
      const teacher = current[1].obs;
      const labels = native
        ? teachers.map((u) => {
            if (!u) return -1;
            const tile = u.waypoint ?? g.grid.nearest(u.x, u.z).id;
            const i = teacher.tiles.indexOf(tile);
            return i >= 0 ? i + 1 : u.waypoint !== null ? 0 : -1;
          })
        : [];
      const done = g.winner !== null || d.round >= 55;
      if (!done) current = frame();
      return {
        done,
        winner: g.winner,
        labels,
        // prepare() defers individual attacks until after the other commands.
        failedKinds: b.failed.map((indices, t) => {
          const ordered = [
            ...plans[t].filter((c) => c.kind !== "attack"),
            ...plans[t].filter((c) => c.kind === "attack"),
          ];
          return indices.map((i) => ordered[i - 1].kind);
        }),
        failed: b.failed.map((f) => f.length),
        round: d.round,
        points: d.points,
        ports: [0, 1].map((t) => g.cities.filter((c) => c.team === t).length),
      };
    },
  };
}
if (import.meta.main) {
  const genome: AdmiralGenome = process.argv[2]
    ? (await Bun.file(process.argv[2]).json()).genome
    : INITIAL_GENOME;
  if (!validateGenome(genome)) throw Error("Invalid backbone");
  let games: ReturnType<typeof episode>[] = [];
  for await (const line of console) {
    if (!line.trim()) continue;
    const request = JSON.parse(line);
    if (request.start) {
      const coordinated = request.coordinated
        ? (await import("./coordinated")).createCoordinatedAgent
        : undefined;
      games = request.start.map(
        ([seed, enemy, seat]: [number, Opponent, 0 | 1]) =>
          episode(seed, enemy, genome, seat, request.roll ?? 0, coordinated),
      );
      console.log(JSON.stringify(games.map((game) => game.read())));
    } else {
      const out = games.map((game, i) => {
        const result = game.step(request.actions[i]);
        return { result, next: result.done ? null : game.read() };
      });
      games = games.filter((_, i) => !out[i].result.done);
      console.log(JSON.stringify(out));
    }
  }
}
