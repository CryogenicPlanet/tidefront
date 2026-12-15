import { portTargetId } from "../../src/game/air";
import { expect, test } from "bun:test";
import { defaults } from "../../src/game/archipelago-map";
import { create } from "../../src/game/isles";
import { runOperationComputerTurn } from "../../src/game/computer-ai";
import { updateSupply } from "../../src/game/supply";
import { buildSlots } from "../../src/game/production";

function scenario(trials = true) {
  const g = create("domination", 13, {
    ...defaults,
    layout: "canal",
    format: "annihilation",
    seed: 2129625299,
    ports: 35,
    size: "vast",
    trials,
  });
  const ports = g.cities.slice(-19);
  for (const c of ports) {
    c.team = 1;
    c.level = 1;
  }
  ports.at(-1)!.level = 4;
  ports.at(-2)!.level = 4;
  g.units = g.units.filter(
    (u) => u.team !== 1 || u.kind === "destroyer" || u.kind === "frigate",
  );
  g.air.fighters = g.air.fighters.filter((f) => f.team !== 1);
  g.cash[1] = 473;
  updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  const op = g.op!;
  const exposed = ports[0];
  op.computerIntel!.contacts.set(999, {
    ...g.grid.tiles[exposed.tile],
    kind: "cruiser",
    seen: g.time,
  });
  const run = () => runOperationComputerTurn(g, op, () => false);
  return { g, ports, exposed, run, jobs: () => ports.flatMap((c) => c.jobs) };
}

test("Locks: a wealthy Annihilation AI can rebuild a carrier and escorts in parallel", () => {
  const { g, ports, exposed, run, jobs } = scenario();
  run();
  const kinds = jobs().map((j) => j.kind);
  expect(kinds).toContain("carrier");
  expect(kinds).toContain("interceptor");
  expect(kinds).toContain("cruiser");
  expect(kinds.filter((k) => k === "destroyer").length).toBeGreaterThanOrEqual(
    2,
  );
  expect(exposed.jobs).toHaveLength(0);
  expect(ports.filter((c) => c.jobs.length > 0).length).toBeGreaterThanOrEqual(
    3,
  );
  expect(g.cash[1]).toBe(473 - jobs().reduce((n, j) => n + j.paid, 0));
  run();
  expect(jobs().filter((j) => j.kind === "carrier")).toHaveLength(1);
  for (const c of ports)
    expect(c.jobs.length).toBeLessThanOrEqual(buildSlots(c));
});
test("Annihilation replacement orders respect Fleet trials and affordability", () => {
  const { g, run, jobs } = scenario(false);
  g.cash[1] = 75;
  run();
  expect(jobs().length).toBeGreaterThan(0);
  expect(
    jobs().some((j) => j.kind === "interceptor" || j.kind === "carrier"),
  ).toBe(false);
  expect(g.cash[1]).toBeGreaterThanOrEqual(0);
});

test("The AI relocates production for a reported contact, not a hidden unit", () => {
  const { g, ports, run } = scenario();
  const intel = g.op!.computerIntel!;
  intel.contacts.clear();
  run();
  const yard = ports.find((c) => c.jobs.some((j) => j.kind === "destroyer"))!;
  const plannedAt = (reported: boolean) => {
    const next = scenario();
    const op = next.g.op!;
    const threat = next.g.units.find(
      (u) => u.team === 0 && u.kind === "cruiser",
    )!;
    const { x, z } = next.g.grid.tiles[yard.tile];
    threat.x = x;
    threat.z = z;
    op.computerIntel!.contacts.clear();
    if (reported)
      op.computerIntel!.contacts.set(threat.id, {
        x,
        z,
        kind: "cruiser",
        seen: next.g.time,
      });
    next.run();
    return next.ports
      .find((c) => c.tile === yard.tile)!
      .jobs.some((j) => j.kind === "destroyer");
  };
  expect(plannedAt(false)).toBe(true);
  expect(plannedAt(true)).toBe(false);
});

test("Annihilation cruisers use spare volleys on visible airfields and prefer a ship in contact", () => {
  for (const contact of [true, false]) {
    const g = create("domination", 13, {
      ...defaults,
      format: "annihilation",
      seed: 178,
      trials: true,
    });
    const home = g.cities[0];
    const ship = g.units.find((u) => u.team === 1 && u.kind === "cruiser")!;
    const enemy = g.units.find((u) => !u.team && u.kind === "destroyer")!;
    g.units = contact ? [ship, enemy] : [ship];
    const coast = g.grid.neighbors[home.tile]
      .map((i) => g.grid.tiles[i])
      .find((t) => !t.land)!;
    ship.x = coast.x;
    ship.z = coast.z;
    enemy.x = coast.x + 2;
    enemy.z = coast.z;
    runOperationComputerTurn(g, g.op!, () => false);
    expect(ship.target).toBe(
      contact ? null : portTargetId(home.tile, "runway"),
    );
  }
});
