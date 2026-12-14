import { combatTime } from "../game/air";
import type { State } from "../game/isles";
import { visible } from "../game/missions";
import type { MusicContext, MusicPhase } from "./music-engine";

// Build music intensity strictly from information already visible to team 0,
// so the score never leaks fog-of-war contacts.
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

  let spottedEnemies = 0;
  let capitalThreat = false;
  for (const u of g.units) {
    if (!u.team || u.hp <= 0 || !visible(g, u)) continue;
    spottedEnemies++;
    if (u.kind === "carrier" || u.kind === "battleship") capitalThreat = true;
  }

  let contestedCities = 0;
  for (let i = 0; i < g.cities.length; i++) {
    const c = g.cities[i];
    if (c.progress > 0 && (c.team === 0 || g.claimants[i] === 0)) {
      contestedCities++;
    }
  }

  const now = combatTime(g);
  let activeFlights = 0;
  let activeShots = 0;
  let heavyCombat = false;

  if (g.remote) {
    const planes = g.remote.planes ?? [];
    activeFlights = planes.length;
    const projectiles = g.remote.projectiles ?? [];
    activeShots = projectiles.length;
    if (
      projectiles.some((p) => p.kind === "missile" || p.kind === "torpedo") &&
      (projectiles.length >= 3 || planes.length >= 2)
    ) {
      heavyCombat = true;
    }
  } else {
    for (const strike of g.strikes) {
      if (strike.arrival > now) activeFlights++;
    }
    for (const r of g.air.rounds) {
      if (r.team === 0 || r.missile || r.torpedo) activeShots++;
      if ((r.missile || r.torpedo) && r.team === 1) heavyCombat = true;
    }
    activeShots += g.shots.length;
    for (const flash of g.flashes ?? []) {
      if (now - flash.time <= 1.2 && flash.contacts.length) {
        heavyCombat = true;
      }
    }
    if (
      g.air.impacts.some((h) => h.heavy) ||
      (capitalThreat && activeShots >= 2)
    ) {
      heavyCombat = true;
    }
  }

  return {
    phase,
    turn,
    spottedEnemies,
    contestedCities,
    activeFlights,
    activeShots,
    heavyCombat,
    recentCombat: 0,
  };
}
