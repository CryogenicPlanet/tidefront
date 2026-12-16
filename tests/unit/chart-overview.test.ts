import { expect, test } from "bun:test";
import { chartGroups, sailingEta } from "../../src/client/chart-overview";
import { route, splitRoute } from "../../src/game/isles";
import { buildStudioWorld } from "../../tools/studio/scenarios";

test("wide chart keeps opposing ships separate and bounds each group to its anchor", () => {
  const a = { team: 0, id: 1, x: 0, z: 0 } as const;
  const contacts = [
    a,
    { ...a, id: 2, x: 4 },
    { ...a, id: 3, x: 8 },
    { ...a, id: 4, team: 1 as const },
  ];
  const groups = chartGroups(contacts, 10);
  expect(groups.size).toBe(2);
  expect(groups.get(1)).toEqual({ anchor: a, count: 2, x: 2, z: 0 });
  expect(groups.get(2)).toBe(groups.get(1));
  expect(chartGroups(contacts, 14).size).toBe(0);
});

test("chart sailing estimate honors spent movement and conceals unknown terrain", () => {
  const { state: g } = buildStudioWorld("fleet");
  const ship = g.units.find((u) => u.kind === "destroyer")!;
  const path = g.grid.tiles
    .filter((t) => !t.land && Math.hypot(t.x - ship.x, t.z - ship.z) > 15)
    .map((t) => t.id);
  let course: number[] = [];
  for (const id of path) {
    course = route(ship, id, g);
    if (course.length > 10) break;
  }
  expect(course.length).toBeGreaterThan(10);
  const first = course.slice(0, 1);
  expect(sailingEta(g, ship, first)).toBe(1);
  expect(splitRoute(g, ship, course).later.length).toBeGreaterThan(0);
  expect(sailingEta(g, ship, course)).toBeGreaterThan(1);
  ship.remaining = 0;
  expect(sailingEta(g, ship, first)).toBe(2);
  expect(ship.remaining).toBe(0);
  g.op.seats[0].intel.chart.delete(course[0]);
  expect(sailingEta(g, ship, course)).toBeUndefined();
});
