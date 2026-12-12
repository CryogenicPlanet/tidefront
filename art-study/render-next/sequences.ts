import type { board } from "./src/client/render/archipelago";
import type { State } from "./src/game/isles";
import { intel } from "./src/game/missions";
import {
  advanceAir,
  commission,
  moveAwacs,
  setOrbit,
  launchSurface,
  rebase,
  refreshBases,
} from "./src/game/air";
export const scenes = [
  "patrol",
  "outbound",
  "inbound",
  "defend",
  "screen",
  "launch",
  "land",
  "land3",
  "mount",
  "hatch",
  "pair",
  "trio",
  "solo",
  "combat",
  "airwing",
  "scout",
  "combat-play",
  "recovery",
  "deck",
  "intercept",
];
export function prepare(g: State, b: ReturnType<typeof board>, name: string) {
  const at = (i: number, x: number, z: number) =>
    Object.assign(g.units[i], { x, z, revealedUntil: 30 });
  for (let j = 0; j < g.units.length; j++) at(j, -75 + j, 9);
  if (name === "patrol") {
    at(0, -85.68, 1.27);
    commission(g, 0, 0, "awacs");
    b.magnify(2.59);
    b.recenter(-82.7, -1.24);
  } else if (name === "outbound" || name === "inbound") {
    at(0, -84.39, -1.74);
    g.cities[0].buildings = ["aviation", "walls"];
    g.cities[0].level = 3;
    g.air.fighters = g.air.fighters.filter((f) => f.id === 1 || f.id === 4);
    b.magnify(name === "outbound" ? 4.03 : 3.31);
    b.recenter(name === "outbound" ? -88.45 : -87.98, -0.38);
  } else if (name === "mount" || name === "hatch") {
    at(name === "mount" ? 1 : 4, -82, 0);
    at(7, name === "mount" ? -84.65 : -80.79, -3.87);
    b.magnify(name === "mount" ? 15.81 : 29.8);
    b.recenter(
      name === "mount" ? -82 : -81.73,
      name === "mount" ? -0.16 : -0.09,
    );
  } else if (name.startsWith("combat") || name === "screen") {
    at(4, -85.76, -1.25);
    at(3, -86.16, 2.08);
    at(10, -79.82, 2.34);
    at(7, -79.59, -1.31);
    at(1, -83.51, 3.96);
    b.magnify(name === "screen" ? 5.26 : name === "combat" ? 3.37 : 1);
    b.recenter(-82.93, 0.044);
  } else {
    at(0, -85.68, 1.27);
    if (
      name === "airwing" ||
      name === "intercept" ||
      name === "defend" ||
      ["pair", "trio", "solo", "launch", "land", "land3"].includes(name)
    ) {
      at(7, -79.24, 0.01);
      at(6, -77.71, -2.58);
      if (name === "defend") {
        at(10, -80.08, 1.47);
        at(6, -76.96, -1.34);
        at(3, -79.06, -8.44);
      }
      if (["pair", "trio", "solo", "launch", "land", "land3"].includes(name)) {
        const n =
          name === "solo" ? 1 : name === "trio" || name === "land3" ? 3 : 2;
        g.air.fighters = g.air.fighters.filter(
          (f) => f.team === 0 && f.id <= n,
        );
        g.units[6].x = -71;
        g.units[6].z = 7;
        b.magnify(name === "launch" || name.startsWith("land") ? 10.87 : 3.86);
        b.recenter(-83.03, 0.12);
        intel(g);
        g.op!.visionVersion++;
        return;
      }
      b.magnify(name === "defend" ? 3.91 : name === "intercept" ? 4.17 : 3.47);
      b.recenter(
        name === "defend" ? -80.96 : -81.74,
        name === "defend" ? -1.43 : -1.14,
      );
    } else {
      b.magnify(name === "scout" ? 3.29 : 7.13);
      b.recenter(
        name === "scout" ? -82.54 : -85.68,
        name === "scout" ? -0.1 : 1.05,
      );
    }
  }
  intel(g);
  g.op!.visionVersion++;
}
export function sceneFrame(
  g: State,
  b: ReturnType<typeof board>,
  name: string,
  index: number,
) {
  const t =
    name === "screen"
      ? index / 60
      : name === "defend"
        ? index / 45
        : name === "launch"
          ? index / 60
          : name.startsWith("land")
            ? 3.94 + index / 60
            : index / 30 + (name === "recovery" ? 7.5 : 0);
  g.time = t;
  if (name === "patrol") {
    const f = g.air.fighters.at(-1)!;
    if (index === 18 && !moveAwacs(g, f, g.grid.nearest(-79, 2).id))
      throw Error("Patrol declined");
    if (index === 216 && !setOrbit(g, f, false)) throw Error("Recall declined");
    refreshBases(g);
  } else if (name === "outbound" || name === "inbound") {
    const outbound = name === "outbound";
    if (
      index === 14 &&
      !rebase(g, outbound ? 4 : 1, outbound ? 0 : -g.cities[0].tile - 1)
    )
      throw Error("Transfer rejected");
    refreshBases(g);
  } else if (name === "mount" || name === "hatch") {
    g.time = t * (name === "mount" ? 0.262 : 0.308);
    if (name === "mount" && index === 20) g.units[1].target = 7;
    if (index === (name === "mount" ? 87 : 25)) {
      const a = g.units[name === "mount" ? 1 : 4],
        u = g.units[7];
      b.shot(a, u);
      launchSurface(g, a, u);
    }
    advanceAir(g);
  } else if (name.startsWith("combat") || name === "screen") {
    const cruiser = g.units[4],
      sub = g.units[3],
      enemy = g.units[7],
      other = g.units[10],
      escort = g.units[1];
    if (name === "screen") {
      b.recenter(-81.66, -2.61);
      g.air.roll = () => 0;
      if (index === 21) launchSurface(g, cruiser, enemy);
      advanceAir(g);
      return;
    }
    g.air.roll = () => 0.999;
    if (index === 14) launchSurface(g, cruiser, enemy);
    if (index === 88) launchSurface(g, sub, other);
    if (index === 151) {
      b.shot(escort, other);
      launchSurface(g, escort, other);
    }
    advanceAir(g);
    for (const hit of g.air.impacts) b.burst(hit.x, hit.z, false);
  } else {
    const base = g.units[0];
    base.x = -85.68 + t * 0.109;
    base.z = 1.27 + t * 0.043;
    if (
      name === "airwing" ||
      name === "intercept" ||
      name === "defend" ||
      ["pair", "trio", "solo", "launch", "land", "land3"].includes(name)
    ) {
      const target = g.units[7];
      if (
        index === (name.startsWith("land") ? 0 : name === "launch" ? 24 : 11)
      ) {
        g.air.flights.set(0, {
          role: "strike",
          ids:
            name === "solo"
              ? [1]
              : name === "trio" || name === "land3"
                ? [1, 2, 3]
                : [1, 2],
          target: 7,
          leg: 3.2,
          start: name.startsWith("land") ? 0.4 : t,
          aim: { x: target.x, z: target.z },
        });
        g.strikes.push({ from: 0, to: 7, arrival: t + 3.2 });
        if (name === "airwing" || name === "intercept" || name === "defend")
          g.air.flights.set(6, {
            role: "intercept",
            ids: [6],
            target: 0,
            leg: 3.2,
            start: t,
            aim: { x: target.x + 0.61, z: target.z - 1.13 },
          });
      }
      g.air.roll = () => 0;
      advanceAir(g);
      for (const hit of g.air.impacts) b.burst(hit.x, hit.z, false);
      for (const ev of g.air.events) b.burst(ev.x, ev.z, true);
      if (["pair", "trio", "solo", "launch", "land", "land3"].includes(name)) {
        const follow = Math.min(
          1,
          Math.max(0, (t - 1.12) / 2),
          Math.max(0, (5.82 - t) / 1.93),
        );
        const v = follow * follow * (3 - 2 * follow);
        if (name === "launch") b.recenter(base.x + 0.62, base.z - 0.28);
        else if (name.startsWith("land"))
          b.recenter(base.x - 0.48, base.z - 0.42);
        else b.recenter(base.x + 0.27 + 4.89 * v, base.z - 0.83 - 1.47 * v);
      }
      if (name === "intercept")
        b.recenter(-81.15 + Math.min(t, 4) * 0.41, -1.09);
    } else {
      const f = g.air.fighters[0];
      f.scout = {
        x: -78.49,
        z: 2.15,
        start: 0.41,
        challenged: true,
        returning: null,
      };
      if (name !== "scout") b.recenter(base.x, base.z - 0.19);
    }
  }
}
