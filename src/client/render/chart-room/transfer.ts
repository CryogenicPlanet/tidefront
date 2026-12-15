import { fieldRoll } from "./runway";
import { clamp01, smooth } from "../../../game/motion";
type Pose = { x: number; z: number; yaw: number };
type End = Pose & {
  park: number;
  lane: number;
  runway: number;
  height: number;
  edge: number;
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const tau = 2 * Math.PI;
const wrap = (a: number) => ((a % tau) + tau) % tau;
const offset = (p: Pose, d: number, lateral = 0) => ({
  x: p.x + Math.sin(p.yaw) * d + Math.cos(p.yaw) * lateral,
  z: p.z + Math.cos(p.yaw) * d - Math.sin(p.yaw) * lateral,
  yaw: p.yaw,
});
function arc(p: Pose, r: number, yaw: number) {
  return {
    x: p.x + r * (Math.cos(p.yaw) - Math.cos(yaw)),
    z: p.z + r * (Math.sin(yaw) - Math.sin(p.yaw)),
    yaw,
  };
}
// Find a shared tangent between departure and arrival turns. Distance
// along the two arcs and the straight is the animation clock, so there
// is no speed change at either seam.
function route(a: Pose, b: Pose) {
  const distance = Math.hypot(b.x - a.x, b.z - a.z);
  const radius = Math.min(1.84, Math.max(0.49, distance * 0.21));
  let best = Infinity;
  let sample = (d: number) => offset(a, d);
  for (const s of [-1, 1])
    for (const e of [-1, 1]) {
      const r = s * radius,
        h = e * radius;
      const c = offset(a, 0, r),
        q = offset(b, 0, h);
      const dx = q.x - c.x,
        dz = q.z - c.z,
        span = Math.hypot(dx, dz);
      if (span <= Math.abs(h - r) + 1e-6) continue;
      const yaw = Math.atan2(dx, dz) - Math.asin((h - r) / span);
      const first = wrap(s * (yaw - a.yaw)) * radius;
      const last = wrap(e * (b.yaw - yaw)) * radius;
      const straight = Math.sqrt(span * span - (h - r) ** 2);
      const length = first + straight + last;
      if (length >= best) continue;
      best = length;
      const join = arc(a, r, yaw);
      sample = (d: number) => {
        if (d < first) return arc(a, r, a.yaw + d / r);
        if (d < first + straight) return offset(join, d - first);
        return arc(b, h, b.yaw + (d - length) / h);
      };
    }
  return { sample, length: best };
}
type Trip = ReturnType<typeof route> & {
  a: Pose;
  b: Pose;
  altitude?: number | undefined;
};
const trips = new WeakMap<object, Trip>();
export function transfer(
  travel: { arrival: number },
  time: number,
  origin: End,
  destination: End,
  size: number,
  cruise: number,
  airborne?: Pose & { y: number },
  support = false,
) {
  // An off-station patrol is recalled to the same base. Start at its
  // last displayed point and tangent, never back at the launch end.
  let plan = trips.get(travel);
  const a =
      (plan ? (plan.altitude !== undefined ? plan.a : undefined) : airborne) ??
      offset(origin, origin.edge, origin.runway),
    b = offset(destination, destination.edge, destination.runway);
  if (!plan) {
    plan = { ...route(a, b), a, b, altitude: airborne?.y };
    trips.set(travel, plan);
  }
  const roll = (p: End) =>
    p.runway === 0 && p.lane !== 0 ? 2.7 : Math.abs(p.park - p.edge);
  const takeoff = plan.altitude !== undefined ? 0 : roll(origin),
    landing = roll(destination);
  const speed = (plan.length + 2 * (takeoff + landing)) / 10;
  const elapsed = clamp01(1 - (travel.arrival - time) / 10) * 10;
  const t0 = (2 * takeoff) / speed,
    t1 = (2 * landing) / speed;
  if ((t0 > 0 && elapsed <= t0) || elapsed >= 10 - t1) {
    const leaving = elapsed <= t0,
      end = leaving ? origin : destination;
    const u = leaving ? elapsed / t0 : (10 - elapsed) / t1;
    if (end.runway === 0 && end.lane !== 0) {
      const ground = fieldRoll(end.park, end.edge, u);
      return {
        ...offset(end, ground.forward, ground.lane),
        groundYaw: end.yaw + ground.yaw,
        y: end.height + 0.025 * smooth((ground.run - 0.67) / 0.33),
        lift: 0,
        size,
      };
    }
    const t = u * u;
    const p = offset(
      end,
      mix(end.park, end.edge, t),
      mix(
        end.lane,
        end.runway,
        smooth(
          t /
            (end.runway === 0
              ? 0.41
              : end.park < -0.5
                ? leaving
                  ? 0.19
                  : 1
                : 0.47),
        ),
      ),
    );
    return {
      ...p,
      y:
        end.height +
        0.025 * smooth((u - 0.8) * 5) -
        (support && end.runway !== 0 ? 0.13 * (1 - smooth(u / 0.47)) : 0),
      lift: 0,
      size,
    };
  }
  const d = (elapsed - t0) * speed;
  const p = plan.sample(d);
  const f = d / plan.length;
  // Keep a moving carrier attached without switching to a different turn.
  const u = smooth(f);
  const clearance = plan.altitude === undefined ? Math.min(f, 1 - f) : 1 - f;
  const lift = smooth(clearance / 0.381);
  const runway = (f < 0.5 ? origin : destination).runway === 0;
  const height = runway ? 0.32 * smooth(clearance / 0.12) + 0.68 * lift : lift;
  return {
    x: p.x + mix(a.x - plan.a.x, b.x - plan.b.x, u),
    z: p.z + mix(a.z - plan.a.z, b.z - plan.b.z, u),
    y:
      plan.altitude === undefined
        ? mix(origin.height, destination.height, u) + 0.025 + 2.33 * height
        : mix(destination.height + 0.025, plan.altitude, height),
    lift,
    size: mix(size, cruise, lift),
  };
}
