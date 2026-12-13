import { Vector3, type Object3D } from "three";

// Presentation only. Use the rendered aircraft transform, including bank,
// pitch and scale. Never draw a backwards launch after a missed pass.
export function releaseJetShot(jet: Object3D, target: Vector3, time: number) {
  const forward = jet.getWorldDirection(new Vector3());
  const origin = jet.localToWorld(new Vector3(0, -0.07, 0.57));
  const delta = target.clone().sub(origin);
  const distance = delta.length();
  if (distance < 0.8 || delta.dot(forward) < 0.76 * distance) return;
  return {
    forward,
    origin,
    head: origin.clone(),
    last: time,
    speed: Math.max(16, distance * 3.4),
    trail: [origin],
    finished: false,
  };
}
export type JetShot = NonNullable<ReturnType<typeof releaseJetShot>>;
export function advanceJetShot(shot: JetShot, target: Vector3, time: number) {
  if (shot.finished || time <= shot.last) return false;
  const dt = time - shot.last;
  shot.last = time;
  const direction = target.clone().sub(shot.head);
  const gap = direction.length();
  const travel = dt * shot.speed;
  // A crossing jet can leave the animated path between frames. End the
  // streak there instead of bending it back onto its own trail.
  if (direction.dot(shot.forward) <= 0) {
    shot.finished = true;
    return gap < 0.45;
  }
  if (gap <= travel + 0.12) {
    shot.finished = true;
    return true;
  }
  const turn = shot.forward.angleTo(direction);
  if (turn > 0) {
    const axis = shot.forward.clone().cross(direction).normalize();
    shot.forward.applyAxisAngle(axis, Math.min(turn, dt * 6));
  }
  shot.head.addScaledVector(shot.forward, travel);
  shot.trail.push(shot.head.clone());
  if (shot.trail.length > 12) shot.trail.shift();
  return false;
}

// Start the graphic on the aircraft's tangent before it banks away. The
// oblique camera can project a descending path backwards even when its
// ground track is forward, particularly when flying towards the top edge.
export function surfacePass(
  jet: Object3D,
  aim: { x: number; z: number },
  start: number,
) {
  const origin = jet.localToWorld(new Vector3(0, -0.075, 0.25));
  const forward = jet.getWorldDirection(new Vector3());
  const end = new Vector3(aim.x, 0.19, aim.z);
  const delta = end.clone().sub(origin);
  const screenY = (v: Vector3) => 0.6 * v.y - 0.8 * v.z;
  const span = Math.hypot(delta.x, screenY(delta));
  const pitch = Math.hypot(forward.x, screenY(forward));
  const alignment = delta.x * forward.x + screenY(delta) * screenY(forward);
  if (
    span < 0.65 ||
    pitch < 0.25 ||
    alignment < 0.35 * span * pitch ||
    delta.x * forward.x + delta.z * forward.z <= 0
  )
    return;

  // Ease into the descent along one continuous curve. Limit its handle
  // in both projections so the tip can't loop on a foreshortened pass.
  const reach = Math.min(
    (0.49 * span) / pitch,
    0.55 * Math.hypot(delta.x, delta.z),
  );
  const control = origin.clone().addScaledVector(forward, reach);
  const at = (t: number) =>
    origin
      .clone()
      .multiplyScalar((1 - t) ** 2)
      .addScaledVector(control, 2 * t * (1 - t))
      .addScaledVector(end.set(aim.x, 0.19, aim.z), t * t);
  return { start, at };
}
