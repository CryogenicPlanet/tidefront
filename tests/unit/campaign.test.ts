import { expect, test } from "bun:test";
import { create, income, tick } from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import { experiment } from "../../src/game/experiments";
import { resolveDomination } from "../../src/game/domination";
import { intel, setSonar, visible } from "../../src/game/missions";
import { updateSupply } from "../../src/game/supply";

for (const format of ["expedition", "annihilation"] as const) {
  test(format + " works on public solo links", () => {
    const params = new URLSearchParams({ format });
    expect(experiment(params, "tidefront.localhost").format).toBe(format);
    expect(experiment(params, "tidefront.example").format).toBe(format);
  });
}

test("expedition starts with balanced, supplied detachments on navigable tiles", () => {
  const starts = { carrier: new Set(), frigate: new Set(), hunter: new Set() };
  for (const seed of [
    1081941732, 1, 13, 178, 325, 2147483646, 7, 12, 19, 42, 99, 100, 101,
  ]) {
    const g = create("domination", 13, {
      ...defaults,
      seed,
      format: "expedition",
    });
    const d = g.op!.contest!;
    expect(g.grid.width).toBe(145);
    expect(g.grid.height).toBe(145);
    expect(g.units).toHaveLength(24);
    for (const team of [0, 1] as const) {
      const own = g.units.filter((u) => u.team === team);
      expect(d.capitals[team].level).toBe(4);
      expect(g.cities.filter((c) => c.team === team)).toHaveLength(4);
      expect(income(g, team)).toBe(23);
      expect(income(g, team)).toBe(income(g, 0));
      const home = g.grid.tiles[d.capitals[team].tile];
      const meridian = g.grid.tiles[d.objectives[0].tile];
      const ahead = own.filter((u) => (u.x - meridian.x) * (team ? -1 : 1) > 0);
      expect(ahead).toHaveLength(1);
      const hunter = ahead[0];
      expect(hunter.kind).toBe("submarine");
      expect(g.grid.nearest(hunter.x, hunter.z).littoral).toBeFalsy();
      expect(visible(g, hunter, team ? 0 : 1)).toBeFalse();
      const rear = own.filter(
        (u) => Math.hypot(u.x - home.x, u.z - home.z) < 10 * Math.sqrt(3),
      );
      expect(rear.map((u) => u.kind).sort()).toEqual([
        "armor",
        "destroyer",
        "frigate",
        "submarine",
      ]);
      expect(own.filter((u) => !rear.includes(u) && u !== hunter)).toHaveLength(
        7,
      );
      expect(own.map((u) => u.kind).sort()).toEqual(
        g.units
          .filter((u) => u.team !== team)
          .map((u) => u.kind)
          .sort(),
      );
      expect(
        g.units.some(
          (v) =>
            v.team !== team &&
            Math.abs(v.x + hunter.x) < 1e-6 &&
            Math.abs(v.z + hunter.z) < 1e-6,
        ),
      ).toBeFalse();
      if (!team) {
        starts.carrier.add(own.find((u) => u.kind === "carrier")!.z);
        starts.frigate.add(rear.find((u) => u.kind === "frigate")!.z);
        starts.hunter.add(Math.round(hunter.z / (34 * 1.5)));
      }
    }
    expect(d.objectives).toHaveLength(1);
    expect(g.cities.filter((c) => c.name === "Meridian")).toHaveLength(1);
    const occupied = new Set();
    for (const u of g.units) {
      const tile = g.grid.nearest(u.x, u.z);
      expect(tile.land).toBe(u.kind === "armor");
      expect(occupied.has(tile.id)).toBeFalse();
      occupied.add(tile.id);
      if (u.kind === "carrier")
        expect(
          Math.abs(u.x - g.grid.tiles[d.capitals[u.team].tile].x),
        ).toBeGreaterThanOrEqual(43 * Math.sqrt(3) - 1e-6);
    }
    for (const c of g.cities.filter((c) => c.team !== -1))
      expect(d.network.connected.has(c.tile)).toBeTrue();
  }
  expect(starts.carrier.size).toBeGreaterThan(2);
  expect(starts.frigate.size).toBeGreaterThan(1);
  expect(starts.hunter.size).toBe(3);
});

test("Expedition can reinforce Meridian after losing the opening group", () => {
  const g = create("domination", 13, {
    ...defaults,
    format: "expedition",
    seed: 1081941732,
  });
  const d = g.op!.contest!;
  const objective = d.objectives[0];
  const home = g.grid.tiles[d.capitals[1].tile];
  const group = g.units.filter(
    (u) =>
      u.team === 1 &&
      u.x > 0 &&
      Math.hypot(u.x - home.x, u.z - home.z) > 10 * Math.sqrt(3),
  );
  expect(group).toHaveLength(7);
  for (const u of group) u.hp = 0;
  objective.team = 0;
  // Let normal income, purchases and travel run against a passive holder.
  for (let turn = 0; turn < 9; turn++) {
    for (let i = 0; i < 200; i++) tick(g, 0.05, "turn");
    if (!turn) expect(d.occupation[0]).toBe(10);
    expect(g.cash[1]).toBeGreaterThanOrEqual(0);
  }
  expect(d.occupation[0]).toBe(0);
  for (const kind of ["carrier", "cruiser", "destroyer"])
    expect(
      g.units.some(
        (u) => u.team === 1 && u.kind === kind && !group.includes(u),
      ),
    ).toBeTrue();
});

test("raid the rear to break Meridian control, then restore the route to win", () => {
  const g = create("domination", 13, { ...defaults, format: "expedition" });
  const d = g.op!.contest!;
  const objective = d.objectives[0];
  const raider = g.units.find((u) => u.team && u.kind === "destroyer")!;
  g.units = [raider];
  objective.team = 0;
  const sync = () => updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  sync();
  expect(d.network.connected.has(objective.tile)).toBeTrue();
  expect(
    d.network.routes.some(
      (r) => r.source === d.capitals[0].tile && r.port === objective.tile,
    ),
  ).toBeFalse();
  resolveDomination(g, d, 99);
  expect(d.occupation[0]).toBe(99);
  expect(g.winner).toBeNull();
  const route = g.lanes!.get(g.cities[1].tile)!;
  const mid = g.grid.tiles[route.path[Math.floor(route.path.length / 2)]];
  raider.x = mid.x;
  raider.z = mid.z;
  expect(setSonar(g, raider.id, true, 1)).toBeTrue();
  // A single cut on the main crossing leaves a route via a home port.
  sync();
  expect(d.network.connected.has(objective.tile)).toBeTrue();
  // Cutting the common final approach still resets the clock.
  const lastLeg = d.network.routes.find(
    (r) => r.port === objective.tile && r.team === 0,
  )!;
  const choke = g.grid.tiles[lastLeg.path[Math.floor(lastLeg.path.length / 2)]];
  raider.x = choke.x;
  raider.z = choke.z;
  sync();
  resolveDomination(g, d, 1);
  expect(d.occupation[0]).toBe(0);
  expect(g.winner).toBeNull();
  g.units = [];
  sync();
  resolveDomination(g, d, 99);
  expect(g.winner).toBeNull();
  resolveDomination(g, d, 1);
  expect(g.winner).toBe(0);
});

test("Annihilation hides opening capitals and reveals only a rival's last port after expansion", () => {
  const g = create("domination", 13, {
    ...defaults,
    seed: 344404553,
    size: "vast",
    ports: 35,
    format: "annihilation",
    trials: true,
    markers: false,
  });
  const op = g.op!;
  const observers = [op.seats[0].intel, op.seats[1].intel];
  const capitals = op.contest!.capitals;
  for (const team of [0, 1] as const) {
    const observer = observers[1 - team];
    const home = capitals[team];
    expect(observer.ports.has(home.tile)).toBeFalse();
    const outpost = g.cities.find(
      (c) => c.team === -1 && !observer.ports.has(c.tile),
    )!;
    outpost.team = team;
    intel(g);
    expect(observer.ports.has(home.tile)).toBeFalse();
    expect(observer.ports.has(outpost.tile)).toBeFalse();
    home.team = -1;
    intel(g);
    expect(observer.ports.get(outpost.tile)?.team).toBe(team);
    expect(observer.chart.has(outpost.tile)).toBeFalse();
    expect(observer.ports.has(home.tile)).toBeFalse();
  }
});

test("annihilation needs both ports and surviving units gone", () => {
  const g = create("domination", 13, { ...defaults, format: "annihilation" });
  const d = g.op!.contest!;
  d.points[0] = 120;
  const sub = g.units.find((u) => u.team && u.kind === "submarine")!;
  g.units = g.units.filter((u) => !u.team);
  resolveDomination(g, d, 31);
  expect(g.winner).toBeNull();
  g.units.push(sub);
  sub.submerged = true;
  d.capitals[1].team = 0;
  resolveDomination(g, d, 31);
  expect(visible(g, sub)).toBeTrue();
  expect(sub.submerged).toBeFalse();
  expect(g.winner).toBeNull();
  g.units = g.units.filter((u) => !u.team);
  resolveDomination(g, d, 0.05);
  expect(g.winner).toBe(0);
});
