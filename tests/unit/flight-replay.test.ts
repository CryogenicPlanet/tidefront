import { expect, test } from "bun:test";
import { basePosition } from "../../src/game/air";
import { world } from "../../src/multiplayer/duel";
import { flightHistory, sampleFlights } from "../../src/multiplayer/flight-replay";

const handle = (id: number) => id + 100;

test("flight replay shows both legs, hides remote airframes and omits private fields", () => {
  const g = world(178, 37);
  const f = g.air.fighters.find(
    (f) => f.team === 1 && f.home >= 0 && f.model === "multirole",
  )!;
  const home = basePosition(g, f.home)!;
  expect(sampleFlights(g, 1, 0, handle)).toEqual([]);
  g.air.flights.set(f.home, {
    leg: 2,
    start: 0,
    role: "strike",
    ids: [f.id],
    target: 999,
    aim: { x: home.x - 4, z: home.z },
  });
  const [out] = sampleFlights(g, 1, 1, handle);
  const [back] = sampleFlights(g, 1, 3, handle);
  expect(out).toMatchObject({
    id: handle(f.id),
    team: 0,
    model: f.model,
    lift: 1,
  });
  expect(back).not.toEqual(out);
  expect(Object.keys(out!).sort()).toEqual([
    "id",
    "lift",
    "model",
    "size",
    "team",
    "x",
    "y",
    "z",
  ]);
  expect(
    sampleFlights(g, 0, 1, () => {
      throw Error("allocated hidden handle");
    }),
  ).toEqual([]);
  const carrier = g.units.find((u) => u.id === f.home)!;
  const friendly = g.units.find((u) => u.team === 0 && u.kind === "carrier")!;
  carrier.x = friendly.x;
  carrier.z = friendly.z;
  g.air.flights.get(f.home)!.aim = { x: carrier.x + 1, z: carrier.z };
  expect(sampleFlights(g, 0, 1.5, handle)).toMatchObject([
    { team: 1, id: handle(f.id) },
  ]);
});

test("replay includes patrol, scouting, transfer and interception", () => {
  const g = world(178, 37);
  const own = g.air.fighters.filter((f) => f.team === 0);
  const radar = own.find((f) => f.model === "awacs")!;
  const [a, b, c] = own.filter((f) => f.model === "multirole" && f.home >= 0);
  const home = basePosition(g, radar.home)!;
  radar.orbit = { start: 0, challenged: -1, origin: home, patrol: null };
  a!.scout = {
    start: 0,
    challenged: false,
    returning: null,
    x: home.x + 8,
    z: home.z,
  };
  b!.transit = {
    to: own.find((f) => f.home < 0)!.home,
    arrival: 10,
    from: home,
  };
  g.air.flights.set(c!.home, {
    leg: 2,
    start: 0,
    role: "intercept",
    ids: [c!.id],
    target: 99,
    aim: { x: home.x + 4, z: home.z },
  });
  const frames = sampleFlights(g, 0, 1.8, handle);
  expect(frames).toHaveLength(4);
  expect(
    frames.every((p) => p.lift > 0 && Number.isFinite(p.x + p.y + p.z)),
  ).toBe(true);
  expect(frames.some((p) => p.model === "awacs")).toBe(true);
});

test("a strike casualty preserves both possible survivors' positions and outbound tangents", () => {
  const g = world(178, 37);
  const [a, b] = g.air.fighters.filter(
    (f) => f.team === 0 && f.home >= 0 && f.model === "multirole",
  );
  const base = basePosition(g, a.home)!;
  const ids = [a.id, b.id];
  const flight = {
    role: "strike" as const,
    start: 0,
    leg: 3.2,
    ids,
    target: 999,
    aim: { x: base.x + 19, z: base.z },
  };
  g.air.flights.set(a.home, flight);
  const history = flightHistory();
  const poses = (id: number) =>
    [3.2, 3.24, 3.6, 4.3].map((t) =>
      sampleFlights(g, 0, t, handle, undefined, history).find((p) => p.id === handle(id)),
    );
  for (const id of ids) {
    flight.ids = ids;
    const before = poses(id);
    expect(before.every(Boolean)).toBeTrue();
    flight.ids = [id];
    const roster = g.air.fighters;
    g.air.fighters = roster.filter((f) => !ids.includes(f.id) || f.id === id);
    expect(poses(id)).toEqual(before);
    g.air.fighters = roster;
  }
});
