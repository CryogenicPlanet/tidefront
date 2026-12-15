import { portTargetId } from "../game/air";
import type { Participant } from "../game/damage-log";
import { jobs, type View } from "./duel";
import { buildQuote } from "../game/isles";
import { grid } from "../game/grid";

export const rules = `Simultaneous Domination. Own 2/3/4/5 supplied stars for 2/5/8/11 VP each turn. Win at 100 VP or hold enemy capital 3 turns. Destroyers and tanks capture after 2 turns (3 with walls). Moving to a city tile routes ships to its coast. Routes persist. Littoral subs cannot dive and are surface targets when spotted. Adjacent destroyers can spot deep subs and deal half damage. Ships spend 0.8 moves per ocean hex and 1.5 per littoral hex. Connected, open friendly trade routes reduce these costs to 0.6 and 1 respectively. blockade covers 1 hex covertly. area broadcasts your sub and closes routes within 3 unless an enemy surface ship contests. Echoes are approximate and cannot be targeted. Destroyers and subs can see a blockading sub within 2 hexes. Tanks spend 1 move per land hex and can traverse slopes up to 20 degrees between hex centers. Peaks are impassable. Ridges block surface sight and cut cruiser and city missile range by 40%. Aircraft see across ridges. Unknown terrain is navigable by destination, units auto-fire. Only visible enemies are addressable.
rebase PLANE BASE uses a signed ID from bases and takes one turn. stand UNIT stops a destroyer or tank in place with auto fire and no pursuit. move UNIT TILE, attack UNIT ENEMY, hold|boost|guard|sonar|emcon|dive|blockade|area UNIT (toggles require on except boost), buy CITY_TILE JOB, cancel CITY_TILE INDEX, air|battery CITY_TILE ENEMY, scout FIGHTER TILE, patrol AWACS TILE (also deploys). Ships may move and attack independently. Plan at most one course and one target per ship, one move or attack per tank, one purchase per city; use offered jobs and total cash. link UNIT CARRIER assigns an escort, unlink UNIT leaves. An emitting group closes opposing routes within 3 + escort count (within 3 of carrier). Choose one sensor order per ship. emcon UNIT on goes quiet (3 vision, no active sonar or boost), emcon UNIT off restores radar only. sonar UNIT on leaves quiet mode and also enables radar on a destroyer. Newly active sensors lock for a turn. Ship contact radius is 3 plus radar 3, active sonar 4, boost 2. City vision is 3 + level, plus 4 with a tower. Patrol within 14 of current position and 28 of home, scout within 14 of base, AWACS vision 13. Straight-line distance with odd rows offset right by half, rows spaced 0.866. Coordinates are (col,row). Tanks embark automatically on move across water. Capture needs 2 full turns on site, partial arrivals count. Only supplied ★ cities score, connected via open routes to the capital or using reserves. Offers show affordable items only. Prices and turns at first eligible level without buildings: ${jobs
  .filter((k) => k !== "upgrade")
  .map((k) => {
    const q = buildQuote({ level: 2, buildings: [] }, k);
    return k + " " + q.paid + "/" + Math.ceil(q.duration / 10) + "t";
  })
  .join(
    ", ",
  )}. Upgrades cost 12/24/40 for L2/3/4. Each level adds a building slot. For 2 turns after capture, unit orders cost 1 extra turn and carriers are locked. L2 enables submarines, cruisers, an airfield and supply forwarding. L3 unlocks carriers and 5% off units. L3 adds a second production slot, veteran ships at shipyards and 60 HP idle aircraft repair at aviation buildings. L4 gives 10% off units and ships take 1 turn less (minimum 1). L4 shipyards train nearby idle ships to veteran and aviation repairs fully. One new purchase per city per round. repairWalls restores 5 HP per credit (up to 25 HP), pausing while cut off or contested. Shipyard cuts ship time by 1 turn. Aviation adds a fifth combat slot, boosts idle repair, cuts all aircraft prices by a third and halves build time. Scout explores, attack with a carrier or air from a city to strike. boostReady means available. hold, dive and guard mean active. Cities use tile IDs. Negative site targets on visible enemy ports work with cruiser/carrier attack, city air and battery orders. Unit and plane IDs are separate. Home below 0 means city tile = -1-home. Destinations use integer tile IDs. Read the next turn after submitting. Failed indices are 1-based.`;
const coordinates = (() => {
  let cached: ReturnType<typeof grid> | undefined;
  return (v: View) => {
    if (!cached || cached.width !== v.width || cached.height !== v.height)
      cached = grid(v.width, v.height, () => false);
    return cached;
  };
})();
function participant(p: Participant | null) {
  if (!p) return "unknown";
  const side = p.own ? "own " : "enemy ";
  if (p.kind === "port") return side + p.name;
  if (p.kind === "defense") return side + "fleet defense";
  const id =
    p.id === undefined ? "" : (p.kind === "plane" ? "p" : "u") + p.id + " ";
  return side + id + p.model;
}

export function brief(v: View, previous?: View) {
  const lost = [
    ...(previous?.units ?? [])
      .filter((u) => u.own && !v.units.some((n) => n.own && n.id === u.id))
      .map((u) => "u" + u.id + " " + u.kind),
    ...(previous?.planes ?? [])
      .filter((p) => !v.planes.some((n) => n.id === p.id))
      .map((p) => "p" + p.id + " " + p.model),
  ];
  const stars = v.cities.filter((c) => c.star);

  const g = coordinates(v);
  const loc = (p: { x: number; z: number }) => g.nearest(p.x, p.z).id;
  const xy = (t: number) =>
    t + "(" + (t % v.width) + "," + Math.floor(t / v.width) + ")";
  const enemies = v.units.filter((u) => !u.own);
  const cityTargets = (c: View["cities"][number], range: number) =>
    enemies
      .filter(
        (u) =>
          (u.kind !== "submarine" || u.depth === "shallow") &&
          Math.hypot(u.x - g.tiles[c.tile].x, u.z - g.tiles[c.tile].z) <=
            Math.sqrt(3) * range + 1e-6,
      )
      .map((u) => u.id)
      .join(",");
  return [
    `R${v.round} seat ${v.team} VP ${v.points.join("/")} stars ${v.controlled} cash ${v.cash} (+${v.income}/turn) winner ${v.winner ?? "-"} · tile=row*${v.width}+col (${v.width}×${v.height}, odd rows right)`,
    ...v.echoes.map(
      (e) => e.strength + " noise near " + xy(e.tile) + " ±" + e.radius,
    ),
    ...v.blockades.map((r) => "Blocked route " + r.source + " ↔ " + r.port),
    "★ " +
      stars
        .map(
          (c) =>
            c.name +
            " " +
            (c.own
              ? c.own.supplied
                ? "ours"
                : "cut"
              : c.team < 0
                ? "neutral"
                : "enemy") +
            (c.live ? "" : " (last seen)"),
        )
        .concat(Array(Math.max(0, 5 - stars.length)).fill("?"))
        .join(" · "),
    ...(v.damage ?? []).map(
      (hit) =>
        participant(hit.source) +
        (hit.method ? " " + hit.method : "") +
        " → " +
        participant(hit.target) +
        " −" +
        hit.amount +
        " HP" +
        (hit.destroyed ? " destroyed" : ""),
    ),
    ...(lost.length ? ["Lost last turn: " + lost.join(", ")] : []),
    ...v.cities.map(
      (c) =>
        `${c.star ? "★" : c.capital ? "♛" : ""}${c.name} ${xy(c.tile)} L${c.level} ${c.own ? (c.own.supplied ? "own" : "cut") + " vision " + c.own.vision + (c.own.recovery ? " recovering " + c.own.recovery + "t" : "") + " " + c.own.buildings.join(",") + " " + c.own.jobs.map((j) => j.kind + "~" + Math.ceil(j.remaining / 10)).join(",") + " buy " + c.own.offers.map((o) => o.job + o.paid + "~" + o.duration / 10 + "t").join(",") + (c.own.air ? " air:" + cityTargets(c, 13) : "") + (c.own.battery ? " battery:" + c.own.batteryTargets.join(",") : "") : (c.team < 0 ? "neutral" : "enemy") + (c.live ? "" : " last seen")}${c.progress ? " capture " + (c.claimant === v.team ? "ours " : c.claimant == null ? "" : "enemy ") + Math.round(c.progress * 100) + "%" : ""}`,
    ),
    ...v.cities.flatMap((c) => {
      const site = c.infrastructure;
      if (!site || c.team < 0) return [];
      if (c.own)
        return c.own.buildings.includes("walls")
          ? [c.name + " walls " + site.wallHP + "/100 HP"]
          : [];
      const options = [];
      if (site.wallHP)
        options.push(
          "walls " +
            site.wallHP +
            " HP target " +
            portTargetId(c.tile, "walls"),
        );
      if (c.level >= 2)
        options.push(
          "runway " +
            site.runwayHP +
            " HP" +
            (site.runwayCratered ? " closed" : "") +
            (site.runwayHP ? " target " + portTargetId(c.tile, "runway") : ""),
        );
      return options.length ? [c.name + " " + options.join(", ")] : [];
    }),
    ...v.units.map(
      (u) =>
        `${u.own ? "u" : "enemy"}${u.id} ${u.kind}${u.depth ? " " + u.depth : ""} ${xy(loc(u))} hp${Math.ceil(u.hp)}${u.area ? " PUBLIC BLOCKADE" : ""}${u.own?.signature ? " noise " + u.own.signature.lastNoise + " stealth " + u.own.signature.stealth : ""}${
          u.own
            ? [
                u.own.leader !== null ? "fleet" + u.own.leader : "",
                u.own.carriers.length ? "join:" + u.own.carriers.join(",") : "",
                u.own.signal?.zone ? "blockadeRange" + u.own.signal.zone : "",
                u.own.signal
                  ? `vision${u.own.vision} radar${u.own.signal.radar ? "On" : "Off"}${u.own.signal.locked ? "Locked" : ""} signalRange${u.own.signal.range}`
                  : "",
                u.own.waypoint != null ? "→" + u.own.waypoint : "",
                ...Object.entries(u.own)
                  .filter(
                    ([k, x]) =>
                      x === true &&
                      (k !== "canPing" ||
                        u.kind === "destroyer" ||
                        u.kind === "submarine"),
                  )
                  .map(([k]) => (k === "boost" ? "boostReady" : k)),
              ].join(" ")
            : ""
        }`,
    ),
    ...v.planes.map(
      (f) =>
        `p${f.id} ${f.model} hp${f.hp}${f.grounded ? " grounded" : ""} ${f.home < 0 ? "city" + (-1 - f.home) : "u" + f.home} ${f.ready ? "ready" : "busy"} ${f.destination != null ? "transferring to " + f.destination : f.position ? xy(loc(f.position)) : "aboard"} bases [${f.bases.join(",")}]`,
    ),
  ].join("\n");
}
