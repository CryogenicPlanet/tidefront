import { moveLimit, startingHP, type State } from "../../src/game/isles";

// Keep the same berths and unit IDs for staged combat tests and offline clips.
export function stageBattleships(g: State): void {
  for (const ship of g.units) {
    if (ship.kind !== "cruiser") continue;
    ship.kind = "battleship";
    ship.hp = ship.max = startingHP(ship.kind, g.rules.trials);
    ship.remaining = moveLimit(g, ship);
  }
}
