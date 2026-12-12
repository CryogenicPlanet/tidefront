import { test, expect } from "bun:test";
import { UnitAlerts } from "../../src/client/alerts";
import { create } from "../../src/game/isles";
test("Alert ignores an existing contact and wakes once on re-entry", () => {
  const g = create("domination"),
    alerts = new UnitAlerts();
  const ship = g.units[0],
    enemy = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  enemy.x = ship.x + 3;
  enemy.z = ship.z;
  alerts.toggle(g, ship);
  alerts.update(g);
  expect(alerts.active(ship.id)).toBeTrue();
  enemy.x += 30;
  alerts.update(g);
  expect(alerts.active(ship.id)).toBeTrue();
  enemy.x -= 30;
  alerts.update(g);
  expect(alerts.pending.get(ship.id)).toBe("New contact");
  expect(alerts.active(ship.id)).toBeFalse();
  alerts.pending.delete(ship.id);
  alerts.update(g);
  expect(alerts.pending.size).toBe(0);
});
test("Alert respects hidden enemies and wakes even on a blocked attack", () => {
  const g = create("domination"),
    alerts = new UnitAlerts();
  const ship = g.units[0],
    enemy = g.units.find((u) => u.team === 1 && u.kind === "submarine")!;
  g.units = [ship, enemy];
  alerts.toggle(g, ship);
  enemy.x = ship.x + 3;
  enemy.z = ship.z;
  alerts.update(g);
  expect(alerts.active(ship.id)).toBeTrue();
  g.air.saves.push({ target: ship, threat: "missile" });
  alerts.update(g);
  expect(alerts.pending.get(ship.id)).toBe("Under attack");
  g.units = [enemy];
  alerts.update(g);
  expect(alerts.pending.size).toBe(0);
});

test("a new signal wakes an alert beyond the ship's terrain vision", () => {
  const g = create("domination"),
    alerts = new UnitAlerts();
  const ship = g.units[4],
    enemy = g.units[7];
  g.units = [ship, enemy];
  ship.x = g.grid.tiles[20].x;
  ship.z = g.grid.tiles[20].z;
  enemy.x = g.grid.tiles[29].x;
  enemy.z = ship.z;
  alerts.toggle(g, ship);
  enemy.sonar = true;
  alerts.update(g);
  expect(alerts.pending.get(ship.id)).toBe("New contact");
});
