import { isWater, SHIP_STATS, type Ship, type GameState } from "./game";

export type Cell = { x: number; z: number };
// Offset even rows to match the ocean shader, including negative coordinates.
export function snap(x: number, z: number): Cell {
  const row = Math.round(z / 1.5);
  let best = { x: 0, z: 0 },
    distance = Infinity;
  for (let j = row - 1; j <= row + 1; j++) {
    const offset = j % 2 === 0 ? 0.5 : 0;
    const cx = (Math.round(x / Math.sqrt(3) - offset) + offset) * Math.sqrt(3);
    const d = Math.hypot(cx - x, j * 1.5 - z);
    if (d < distance) {
      best = { x: cx, z: j * 1.5 };
      distance = d;
    }
  }
  return best;
}
export const steps = (a: Cell, b: Cell) => {
  const rows = Math.abs(a.z - b.z) / 1.5;
  return Math.round(
    Math.max(rows, Math.abs(a.x - b.x) / Math.sqrt(3) + rows / 2),
  );
};
export const speed = (u: Ship) => Math.round(SHIP_STATS[u.kind].move / 1.6);
export function free(s: GameState, c: Cell, id?: string) {
  return (
    isWater(s, c.x, c.z) &&
    s.ships.every(
      (v) =>
        !v.alive ||
        v.id === id ||
        (steps(v, c) !== 0 &&
          (v.order?.kind !== "move" || steps(v.order, c) !== 0)),
    )
  );
}
export function courses(s: GameState, u: Ship, limit = speed(u)): Cell[] {
  if (!u.alive) return [];
  const cells: Cell[] = [];
  for (let j = -limit; j <= limit; j++) {
    const width = 2 * limit - Math.abs(j);
    for (let i = -width; i <= width; i += 2) {
      if (!i && !j) continue;
      const c = snap(u.x + (i * Math.sqrt(3)) / 2, u.z + j * 1.5);
      const samples = steps(u, c) * 4;
      let clear = true;
      for (let k = 1; k <= samples; k++) {
        const x = u.x + ((c.x - u.x) * k) / samples;
        const z = u.z + ((c.z - u.z) * k) / samples;
        if (!isWater(s, x, z) || !free(s, snap(x, z), u.id)) {
          clear = false;
          break;
        }
      }
      if (clear) cells.push(c);
    }
  }
  return cells;
}
