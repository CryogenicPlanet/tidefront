// Local to the visible hull. The spray obscures the initial lift, so let
// the hull swing back once after the plume clears. Never move the game pose.
export function hullImpact(
  age: number,
  force: number,
  yaw: number,
  direction: number | undefined,
  side: number,
) {
  const cross = direction === undefined ? side : Math.cos(direction + yaw);
  const along = direction === undefined ? 0 : Math.sin(direction + yaw);
  const envelope =
    force * Math.exp(-age * 1.57) * Math.min(1, Math.max(0, (2 - age) * 3));
  const shove = envelope * Math.sin(age * 8.4);
  const heel =
    envelope * (0.25 * Math.sin(age * 8.4) + 0.065 * Math.sin(age * 21));
  const sideways = 0.19 * shove * cross,
    forward = 0.125 * shove * along;
  return {
    x: sideways * Math.cos(yaw) + forward * Math.sin(yaw),
    z: -sideways * Math.sin(yaw) + forward * Math.cos(yaw),
    y: envelope * 0.104 * Math.sin(age * 11),
    roll: -cross * heel,
    pitch:
      envelope * (0.075 * Math.abs(cross) + 0.13 * along) * Math.sin(age * 9),
  };
}
