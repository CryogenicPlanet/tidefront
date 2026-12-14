import { combatTime } from "../game/air";
import type { State } from "../game/isles";
import { visible } from "../game/missions";
import type { MusicContext, MusicPhase } from "./music-engine";

// Derive music state strictly from visible team-0 hostilities so peaceful
// scouting, neutral captures, and hidden fog-of-war contacts never escalate the score.
export function sampleMusicContext(
  g: State,
  resolving: boolean,
  turn: number,
): MusicContext {
  const phase: MusicPhase =
    g.winner === 0
      ? "victory"
      : g.winner === 1
        ? "defeat"
        : g.winner === -1
          ? "draw"
          : resolving
            ? "resolving"
            : "planning";

  const visibleEnemies: typeof g.units = [];
  let capitalThreat = false;
  for (const u of g.units) {
    if (!u.team || u.hp <= 0 || !visible(g, u)) continue;
    visibleEnemies.push(u);
    if (u.kind === "carrier" || u.kind === "battleship") capitalThreat = true;
  }

  let threatenedPort = false;
  for (let i = 0; i < g.cities.length; i++) {
    const c = g.cities[i];
    if (c.team !== 0) continue;
    if (c.progress > 0 && g.claimants[i] === 1) {
      threatenedPort = true;
      break;
    }
    const tile = g.grid.tiles[c.tile];
    if (
      tile &&
      visibleEnemies.some((e) => Math.hypot(e.x - tile.x, e.z - tile.z) <= 6)
    ) {
      threatenedPort = true;
      break;
    }
  }

  const now = combatTime(g);
  let visibleAttacks = 0;
  let heavyCombat = false;

  if (resolving) {
    if (g.remote) {
      const projectiles = g.remote.projectiles ?? [];
      visibleAttacks = projectiles.length;
      if (
        projectiles.some((p) => p.kind === "missile" || p.kind === "torpedo") &&
        projectiles.length >= 3
      ) {
        heavyCombat = true;
      }
    } else {
      for (const shot of g.shots) {
        const a = g.units.find((u) => u.id === shot.from);
        const b = g.units.find((u) => u.id === shot.to);
        if (a && b && visible(g, a) && visible(g, b)) visibleAttacks++;
      }
      for (const r of g.air.rounds) {
        if (r.missile || r.torpedo) visibleAttacks++;
      }
      for (const hit of g.air.impacts) {
        visibleAttacks++;
        if (hit.heavy) heavyCombat = true;
      }
      for (const flash of g.flashes ?? []) {
        if (now - flash.time <= 1.2 && flash.contacts.length) {
          visibleAttacks++;
          heavyCombat = true;
        }
      }
      if (capitalThreat && visibleAttacks >= 3) heavyCombat = true;
    }
  }

  return {
    phase,
    turn,
    spottedEnemies: visibleEnemies.length,
    threatenedPort,
    visibleAttacks,
    heavyCombat,
  };
}
