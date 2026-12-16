import type { State, Unit } from "../game/isles";
import {
  contactRange,
  hasRadar,
  quietStealth,
  signalPoints,
  unitVision,
} from "../game/emissions";
import { acrossRidge, openWater } from "../game/grid";
import { visible } from "../game/missions";
import { surfaceUnits } from "../game/unit-spec";

function contacts(g: State, unit: Unit) {
  const ids = new Set<number>();
  const vision = unitVision(unit);
  const spec = surfaceUnits[unit.kind];
  const radarOn = hasRadar(unit) && !unit.radarOff && !unit.jammedUntil;

  for (const other of g.units) {
    if (other.team === unit.team || other.hp <= 0) continue;
    let reach = vision;
    if (g.op.contest && spec.sam === null && hasRadar(other)) {
      const emit = contactRange(g, other);
      const stealth = quietStealth(g, other);
      const active = radarOn
        ? Math.max(0, vision - stealth)
        : spec.submersible && !unit.jammedUntil
          ? emit > signalPoints.base
            ? vision
            : Math.max(0, vision - stealth)
          : 0;
      reach = Math.max(emit, active);
    }
    const range = reach * Math.sqrt(3) + 1e-6;
    if (
      Math.hypot(other.x - unit.x, other.z - unit.z) <= range &&
      !acrossRidge(g.grid, unit, other) &&
      (!surfaceUnits[other.kind].submersible ||
        openWater(g.grid, unit, other)) &&
      visible(g, other, unit.team)
    )
      ids.add(other.id);
  }
  return ids;
}

// Attention belongs to the local player. It never changes simulation orders.
export class UnitAlerts {
  private readonly watching = new Map<
    number,
    { hp: number; contacts: Set<number> }
  >();
  readonly pending = new Map<number, "Under attack" | "New contact">();

  active(id: number) {
    return this.watching.has(id);
  }

  toggle(g: State, u: Unit) {
    this.pending.delete(u.id);
    if (!this.watching.delete(u.id))
      this.watching.set(u.id, { hp: u.hp, contacts: contacts(g, u) });
  }

  update(g: State) {
    if (!this.watching.size && !this.pending.size) return;
    for (const id of this.pending.keys())
      if (!g.units.some((u) => u.id === id && u.hp > 0))
        this.pending.delete(id);
    for (const [id, watch] of this.watching) {
      const u = g.units.find((v) => v.id === id && v.hp > 0);
      if (!u) {
        this.watching.delete(id);
        continue;
      }
      if (
        u.hp < watch.hp ||
        g.shots.some((s) => s.to === id) ||
        g.air.rounds.some((r) => r.to === id) ||
        g.strikes.some((s) => s.to === id) ||
        g.air.saves.some((s) => s.target.id === id)
      ) {
        this.pending.set(id, "Under attack");
      } else {
        const nearby = contacts(g, u);
        for (const enemy of nearby)
          if (!watch.contacts.has(enemy)) {
            this.pending.set(id, "New contact");
            break;
          }
        watch.contacts = nearby;
        watch.hp = u.hp;
      }
      if (this.pending.has(id)) this.watching.delete(id);
    }
  }
}
