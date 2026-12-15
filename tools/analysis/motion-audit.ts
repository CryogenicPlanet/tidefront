// bun tools/analysis/motion-audit.ts [--strict]
// Deterministic pose audit at the overview zoom in intercept-scene.ts.
// Seconds are simulation time. No browser, camera tracking, combat or replay seeks.
import { create, stats } from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import {
  bomberLeg,
  cityBase,
  commission,
  setOrbit,
  type Fighter,
} from "../../src/game/air";
import { angleDelta, type Point } from "../../src/game/motion";
import { flightPoint } from "../../src/multiplayer/flight-replay";
import {
  stand,
  taxiway,
  apron,
  parking,
  parkedSize,
  deckRun,
  deckHeading,
} from "../../src/client/render/chart-room/deck";
import { sailing } from "../../src/client/render/chart-room/sailing";

const hz = 60,
  scale = 53,
  dt = 1 / hz;
const g = create("domination", 13, { ...defaults, trials: true });
const carrier = g.units.find((u) => !u.team && u.kind === "carrier")!;
type Pose = Point & { y: number; yaw: number; lift: number; bank: number };
const degrees = 180 / Math.PI;
const round = (n: number) => +n.toFixed(3);
let failures = 0;
function check(ok: boolean, message: string) {
  if (!ok) {
    failures++;
    console.log("  !", message);
  }
}
function summarize(name: string, frames: Pose[], ship = false) {
  const samples = frames.slice(1).map((p, i) => {
    const q = frames[i],
      dx = p.x - q.x,
      dz = p.z - q.z,
      dy = p.y - q.y;
    const speed = Math.hypot(dx, dz) * hz;
    const screen = scale * Math.hypot(dx, 0.8 * dz - 0.6 * dy);
    const slip = Math.abs(angleDelta(p.yaw, Math.atan2(dx, dz))) * degrees;
    return { t: (i + 1) / hz, speed, screen, slip, lift: p.lift };
  });
  if (!samples.every((p) => Object.values(p).every(Number.isFinite)))
    throw Error(name);
  const air = samples.filter((p) => p.lift > 0.8);
  const moving = air.filter((p) => p.speed > 0.6);
  const peak = (key: "speed" | "screen" | "slip", data = air, min = false) => {
    const at = data.reduce((a, b) =>
      (min ? b[key] < a[key] : b[key] > a[key]) ? b : a,
    );
    return { value: at[key], label: round(at[key]) + "@" + round(at.t) };
  };
  const low = peak("speed", air, true),
    high = peak("speed"),
    slip = peak("slip", moving),
    step = peak("screen", samples),
    slow = peak("screen", air, true);
  console.log(
    name,
    "world/s",
    low.label,
    high.label,
    "px/frame",
    slow.label,
    step.label,
    "slip°",
    slip.label,
  );
  if (!ship) {
    const bank = air.reduce(
      (m, p) => Math.max(m, Math.abs(frames[Math.round(p.t * hz)].bank)),
      0,
    );
    console.log("  peak bank°", round(bank * degrees));
    check(low.value > 0.35, "airborne stall");
    check(slow.value > 0.35, "projected stall");
    const deck = samples.filter((p) => p.lift < 0.05 && p.speed > 0.6);
    if (deck.length) console.log("  deck slip°", peak("slip", deck).label);
    const pivot = air.filter(
      (p) => Math.abs(p.t - frames.length / (2 * hz)) < 0.15,
    );
    if (pivot.length)
      console.log("  mid-flight speed", peak("speed", pivot, true).label);
  }
  check(slip.value < 45, "heading diverges from motion");
  check(step.value < 20, "large screen step");
}
function wing(
  model: "bomber" | "multirole" | "awacs",
  x: number,
  z: number,
  partner?: "multirole" | "interceptor",
  drift = 0,
) {
  const field = model === "bomber",
    base = field ? cityBase(g.cities[0].tile) : carrier.id;
  const home = { x: 0, z: 0, yaw: 0 };
  g.air.fighters = [];
  g.air.flights.clear();
  g.time = 0;
  commission(g, 0, base, model);
  if (partner) commission(g, 0, base, partner);
  const [lead, mate] = g.air.fighters;
  const leg = field ? bomberLeg(Math.hypot(x, z) / Math.sqrt(3)) : 3.2;
  const duration = model === "awacs" ? 12 : leg * 2;
  if (model === "awacs") {
    if (!setOrbit(g, lead, true)) throw Error("orbit");
    if (x || z)
      lead.orbit!.patrol = {
        from: { x: 0, z: 0 },
        to: { x, z },
        start: 0,
        duration: Math.max(1, (10 * Math.hypot(x, z)) / Math.sqrt(3) / 14),
      };
  } else {
    if (partner === "interceptor") mate.escort = field ? "bomber" : "air";
    g.air.flights.set(base, {
      start: 0,
      leg,
      role: "strike",
      ids: g.air.fighters.map((f) => f.id),
      target: 66,
      aim: { x, z },
      ...(mate?.escort ? { escorts: [mate.id] } : {}),
    });
  }
  const tracks = g.air.fighters.map(() => new Array<Pose>());
  let airborne: Pose | undefined;
  function locate(f: Fighter, time: number): ReturnType<typeof deckRun> {
    const slot = f.model === "awacs" ? 4 : g.air.fighters.indexOf(f);
    const raw = (t: number) =>
      flightPoint(
        g,
        f,
        t,
        { slot, origin: slot },
        (_, i, _clock, p) =>
          field
            ? {
                x: p.x + taxiway(i),
                z: p.z + stand(i),
                y: 0.359,
                size: parkedSize,
              }
            : {
                x: p.x + apron(i),
                z: p.z + parking(i),
                y: 0.195,
                size: parkedSize,
              },
        () => home,
      );
    return deckRun(
      g,
      f,
      time,
      raw(time)!,
      slot,
      () => home,
      scale,
      raw,
      slot,
      slot,
      airborne,
      locate,
    );
  }
  let end = duration;
  for (let i = 0; i <= Math.round(end * hz); i++) {
    const t = (g.time = i / hz);
    home.x = drift * t;
    if (model === "awacs" && i === duration * hz) {
      airborne = tracks[0].at(-1);
      if (!setOrbit(g, lead, false)) throw Error("recall");
      check(
        !!lead.transit,
        "recall removed visible aircraft without a landing",
      );
      if (!lead.transit) break;
      end = lead.transit.arrival;
    }
    g.air.fighters.forEach((f, j) => {
      const p = locate(f, t),
        a = locate(f, t - 0.045),
        b = locate(f, t + 0.045);
      const dx = b.x - a.x,
        dz = b.z - a.z,
        speed = Math.hypot(dx, dz);
      const steering =
        "groundYaw" in p && typeof p.groundYaw === "number"
          ? p.groundYaw
          : undefined;
      const heading =
        steering ??
        deckHeading(
          home.yaw,
          speed > 0.0001 ? Math.atan2(dx, dz) : home.yaw,
          speed,
          p.lift,
          f.model === "bomber" || f.model === "interceptor",
        );
      // Mirror drawPlane's position and yaw response. Pose derivatives include deck travel.
      const last = tracks[j].at(-1) ?? { ...p, yaw: heading, bank: 0 };
      const wheelsDown = steering !== undefined && p.lift < 0.001;
      const ease = wheelsDown ? 1 : 1 - Math.exp(-dt * 26);
      const yaw = wheelsDown
        ? steering
        : last.yaw +
          Math.max(
            -6 * dt,
            Math.min(
              6 * dt,
              angleDelta(last.yaw, heading) * (1 - Math.exp(-dt * 18)),
            ),
          );
      const [limit, gain] =
        f.model === "bomber"
          ? [0.41, 0.61]
          : f.model === "interceptor"
            ? [1.09, 1.63]
            : [0.98, 1.45];
      const target =
        Math.max(
          -limit,
          Math.min(limit, -angleDelta(last.yaw, heading) * gain),
        ) * p.lift;
      const bank = last.bank + (target - last.bank) * (1 - Math.exp(-dt * 10));
      tracks[j].push({
        bank,
        x: last.x + (p.x - last.x) * ease,
        z: last.z + (p.z - last.z) * ease,
        y: last.y + (p.y - last.y) * ease,
        lift: p.lift,
        yaw,
      });
    });
  }
  const label = [model, partner, x, z, drift].join("/");
  tracks.forEach((track, j) => {
    summarize(
      label + " #" + j,
      track.slice(0, Math.round(duration * hz) + (end > duration ? 0 : 1)),
    );
    if (end > duration)
      summarize(label + " recall", track.slice(duration * hz));
  });
  if (partner === "multirole") {
    // refreshBases prunes lost ids at impact. Compare poses at identical time.
    const mission = g.air.flights.get(base)!;
    const ids = mission.ids;
    for (const survivor of [lead, mate]) {
      const before = locate(survivor, leg);
      const next = locate(survivor, leg + 0.04);
      mission.ids = [survivor.id];
      const after = locate(survivor, leg);
      const future = locate(survivor, leg + 0.04);
      mission.ids = ids;
      const turn =
        degrees *
        Math.abs(
          angleDelta(
            Math.atan2(next.x - before.x, next.z - before.z),
            Math.atan2(future.x - after.x, future.z - after.z),
          ),
        );
      check(
        turn < 30,
        "loss rotates survivor tangent by " + round(turn) + "° at " + leg + "s",
      );
      const jump =
        scale *
        Math.hypot(
          after.x - before.x,
          0.8 * (after.z - before.z) - 0.6 * (after.y - before.y),
        );
      check(
        jump < 1,
        "loss shifts survivor " +
          survivor.id +
          " by " +
          round(jump) +
          "px at " +
          leg +
          "s",
      );
    }
  }
  if (mate) {
    const last = tracks.map((track) =>
      track.reduce((t, p, i) => (p.lift > 0.05 ? i / hz : t), 0),
    );
    const gap = tracks[0]
      .map((p, i) => {
        const q = tracks[1][i];
        return {
          t: i / hz,
          d: Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z),
          lift: Math.min(p.lift, q.lift),
        };
      })
      .filter((p) => p.lift > 0.8);
    const near = gap.reduce((a, b) => (a.d < b.d ? a : b));
    console.log(
      "  airborne separation",
      round(near.d),
      "at",
      round(near.t),
      "last lift >5%",
      last.map(round),
    );
    check(near.d > 0.3, "formation overlap");
    if (mate.escort) check(last[1] > last[0], "escort did not recover last");
  }
}
function hull(kind: "carrier" | "destroyer", angle: number, bend = false) {
  const { grid } = g;
  const start = grid.tiles[grid.id(31, 10)];
  const path = bend
    ? [grid.id(32, 10), grid.id(32, 11), grid.id(33, 12)]
    : [1, 2, 3].map((i) => grid.id(31 + i, 10));
  const points = [start, ...path.map((id) => grid.tiles[id])];
  if ([start.id, ...path].some((id) => grid.tiles[id].land))
    throw Error("land");
  const u = { ...carrier, kind, path, remaining: 3, x: start.x, z: start.z };
  const pose = { x: u.x, z: u.z, yaw: Math.PI / 2 + angle };
  const motion = sailing(),
    frames: Pose[] = [];
  for (let i = 0; i <= hz * 4; i++) {
    const d = Math.min(3 * Math.sqrt(3), (i / hz) * stats[kind].speed);
    const progress = d / Math.sqrt(3);
    const index = Math.min(2, Math.floor(progress));
    const a = points[index],
      b = points[index + 1];
    u.x = a.x + (b.x - a.x) * (progress - index);
    u.z = a.z + (b.z - a.z) * (progress - index);
    u.remaining = Math.max(0, 3 - progress);
    while (path.length && progress >= 4 - path.length - 1e-6) path.shift();
    const { y } = motion.move(u, pose, { x: u.x, z: u.z }, dt, i / hz);
    frames.push({ ...pose, y, lift: 1, bank: 0 });
  }
  summarize(
    kind + (bend ? " bend 60°" : " departure " + round(angle * degrees) + "°"),
    frames,
    true,
  );
}
wing("bomber", 5, -3.2);
wing("bomber", 5, -3.2, "interceptor");
wing("bomber", 30, 0, "interceptor");
wing("multirole", 19.65, 0.35, "multirole");
wing("multirole", 19.65, 0.35, "interceptor");
wing("multirole", 5, -3.2, undefined, 0.34);
wing("multirole", 1.732, 0, "multirole");
wing("awacs", 0, 0);
wing("awacs", 12, 0);
for (const kind of ["carrier", "destroyer"] as const) {
  hull(kind, 0, true);
  for (const angle of [0, Math.PI / 2, Math.PI]) hull(kind, angle);
}
console.log(failures, "flags");
if (failures && process.argv.includes("--strict")) process.exitCode = 1;
