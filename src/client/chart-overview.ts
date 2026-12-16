import { surfaceUnits } from "../game/unit-spec";
import { moveLimit, splitRoute, type State, type Unit } from "../game/isles";

type Contact = Pick<Unit, "id" | "team" | "x" | "z">;
type Group = { anchor: Contact; count: number; x: number; z: number };

// Only pass contacts this seat can see. Anchor each cluster to one contact so a
// long chain of nearby ships cannot collapse a whole coastline into one badge.
export function chartGroups(contacts: Iterable<Contact>, scale: number) {
  const groups: Group[] = [];
  const members = new Map<number, Group>();
  for (const ship of contacts) {
    const group = groups.find(
      ({ anchor }) =>
        anchor.team === ship.team &&
        Math.hypot(anchor.x - ship.x, (anchor.z - ship.z) * 0.8) * scale < 48,
    );
    if (!group) {
      groups.push({ anchor: ship, count: 1, x: ship.x, z: ship.z });
      continue;
    }
    group.count++;
    group.x += (ship.x - group.x) / group.count;
    group.z += (ship.z - group.z) / group.count;
    members.set(group.anchor.id, group);
    members.set(ship.id, group);
  }
  return members;
}

// Estimate only charted sailing routes. Future traffic and changes in supply
// can delay arrival. Embarkation has its own transition rules and labels.
export function sailingEta(g: State, ship: Unit, path: number[]) {
  if (
    !path.length ||
    ship.crossing ||
    surfaceUnits[ship.kind].type === "land" ||
    path.some((id) => !g.op.seats[0].intel.chart.has(id))
  )
    return;
  const preview = { ...ship };
  let route = path;
  for (let turn = 1; turn <= 20; turn++) {
    const { later } = splitRoute(g, preview, route);
    if (!later.length) return turn;
    const stop = later[0];
    if (turn > 1 && stop.x === preview.x && stop.z === preview.z) return;
    preview.x = stop.x;
    preview.z = stop.z;
    preview.remaining = moveLimit(g, preview);
    route = route.slice(1 - later.length);
  }
}
