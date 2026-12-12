import { stations as offsets } from "./src/game/fleet";
import { order, setLeader, tick, type State } from "./src/game/isles";
import { intel } from "./src/game/missions";
import type { board } from "./src/client/render/archipelago";

export function convoy(
  g: State,
  b: ReturnType<typeof board>,
  name: string,
  pace = 1,
) {
  const linked = name.startsWith("convoy-fleet");
  const solo = name === "underway";
  g.units = g.units.filter((u) =>
    solo ? u.id === 1 : (linked ? [0, 1, 2, 4] : [0, 1, 4]).includes(u.id),
  );
  g.air.fighters = g.air.fighters.filter((f) => !solo && f.home === 0);
  const routes = new Map<number, number[]>();
  const carrier = g.units[0];
  if (linked) {
    const start = g.grid.nearest(-83.14, -3);
    carrier.x = start.x;
    carrier.z = start.z;
    for (const [i, escort] of g.units.slice(1).entries()) {
      const slot = offsets[[0, 1, 5][i]];
      escort.x = carrier.x + slot.x;
      escort.z = carrier.z + slot.z;
      if (!setLeader(g, escort, carrier)) throw Error("Unable to form fleet");
    }
  } else
    for (const u of g.units) {
      const stations =
        u.id === 0
          ? [
              [-87.47, -4.5],
              [-85.74, -4.5],
              [-84, -4.5],
              [-83.14, -6],
              [-81.4, -6],
            ]
          : u.id === 4
            ? [
                [-86.6, 3],
                [-84.87, 3],
                [-83.14, 3],
                [-82.27, 4.5],
                [-80.54, 4.5],
              ]
            : [
                [-86.6, 0],
                [-84.87, 0],
                [-84, -1.5],
                [-82.27, -1.5],
                [-81.41, 0],
                [-79.68, 0],
                [-78.81, -1.5],
              ];
      const [start, ...rest] = stations.map(([x, z]) => g.grid.nearest(x, z));
      u.x = start.x;
      u.z = start.z;
      u.path = [];
      u.stance = "hold";
      routes.set(
        u.id,
        rest.map((t) => t.id),
      );
    }
  intel(g);
  g.op!.visionVersion++;
  b.magnify(solo ? 4.43 : name === "convoy" ? 2.34 : 1);
  b.recenter(-82.7, -0.69);
  const tracking = name === "convoy-fleet-close";
  if (linked) {
    b.magnify(tracking ? 3.99 : 2.65);
    b.recenter(
      tracking ? carrier.x - 0.71 : -81.03,
      tracking ? carrier.z : -5.25,
    );
  }
  let ticks = 0;
  return (index: number) => {
    if (index === 24) {
      if (linked) {
        if (!order(g, carrier.id, g.grid.nearest(-77.08, -7.5).id))
          throw Error("Unable to move fleet");
      } else for (const u of g.units) u.path = routes.get(u.id)!;
    }
    const elapsed = Math.max(0, ((index - 62) * pace) / 60);
    while (ticks + 1 <= elapsed * 20 + 1e-7) {
      b.beforeStep();
      tick(g, 0.05, "turn");
      ticks++;
    }
    if (tracking) {
      const p = b.position(carrier);
      b.recenter(p.x - 0.71, p.z);
    }
    b.draw(3.2 + index / 60, 1 / 60, Math.max(0, elapsed - 0.05), index < 62);
  };
}
