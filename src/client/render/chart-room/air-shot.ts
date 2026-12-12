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
