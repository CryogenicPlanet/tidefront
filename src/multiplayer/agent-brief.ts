import { defendedCaptureRate } from "../game/capture";
import { formats, victoryTarget } from "../game/experiments";
import {
  cityBase,
  cityTileOfBase,
  bomberRange,
  portTargetId,
} from "../game/air";
import type { Participant } from "../game/damage-log";
import { jobs, type View } from "./duel";
import { buildQuote } from "../game/isles";
import { droneCost, droneHP, type Drone } from "../game/ornithopter";
import { droneSpec, hasActiveSonar, surfaceUnits } from "../game/unit-spec";
import { grid } from "../game/grid";

export function formatRules(overrides?: {
  readonly dronePrice?: number;
  readonly upgradePrices?: readonly [number, number, number];
}) {
  const dronePrice = overrides?.dronePrice ?? droneCost;
  const upgradePrices =
    overrides?.upgradePrices ??
    ([1, 2, 3] as const).map(
      (level) => buildQuote({ level, buildings: [] }, "upgrade").paid,
    );
  return `Simultaneous turns. Use the current brief for mode and victory rules. Destroyers, frigates and landed Mobile AA capture ports. Fleet trials use net strength against resistance. Otherwise hold for 2 turns (3 with walls). An owner’s surface ship or landed Mobile AA within one hex slows incoming capture to ${defendedCaptureRate * 100}% speed except at the Crown. Moving to a city tile routes ships to its coast. Routes persist. Littoral subs cannot dive and are surface targets when spotted. Adjacent destroyers spot submarines at any depth across open water and deal half damage to deep subs. Ships spend 0.8 moves per ocean hex and 1.5 per littoral hex. Connected, open friendly trade routes reduce these costs to 0.6 and 1 respectively. blockade covers 1 hex covertly. area broadcasts your sub and closes routes within 3 unless an enemy surface ship contests. Echoes are approximate and cannot be targeted. Destroyers and subs can see a blockading sub within 2 hexes. Mobile AA units spend 1 move per land hex and can traverse slopes up to 20 degrees between hex centers. Peaks are impassable. Ridges block surface sight, ship surface and air-search radar, Mobile AA lasers and low-hover ASW drones, and cut cruiser and city missile range by 40%. High-altitude AWACS and aircraft see across ridges. Sonar fixes and passive sonar require open water (blocked by islands). Unknown terrain is navigable by destination, units auto-fire. Only visible enemies are addressable.
rebase PLANE_OR_DRONE BASE uses a signed ID from bases and takes one turn. stand UNIT stops a destroyer, frigate or mobile AA in place without pursuit. move UNIT TILE, attack UNIT ENEMY, hold|boost|guard|sonar|emcon|dive|blockade|area UNIT (toggles require on except boost), buy CITY_TILE JOB, buyDrone CITY_TILE, cancel CITY_TILE INDEX, air|battery CITY_TILE ENEMY, scout FIGHTER TILE, patrol AWACS_OR_DRONE TILE (also deploys). Ships may move and attack independently. ASW drones have their own IDs (shown as drone#ID) and take top-level orders: patrol, buoy, or torpedo with a tile, return without a tile, or rebase with a destination base ID. Buy one drone per working port runway per turn for ${dronePrice} with {"kind":"buyDrone","id":CITY_TILE}. Ports hold ${droneSpec.portSlots}. Destroyers hold one drone, cruisers hold 2/3/4 with experience. Drones hover until recalled. ${droneSpec.hp} HP; idle deck drones repair each turn (${droneSpec.repair.deck} ship, ${droneSpec.repair.suppliedDeck} supplied ship or port, ${droneSpec.repair.airworks.join("/")} aviation). Hostile air cover deals ${droneSpec.defense.airDamage} HP and enemy warships within 2 deal ${droneSpec.defense.shipDamage} HP per half-second. Move within ${droneSpec.moves} of current position and ${droneSpec.limit} of home. Vision ${droneSpec.sight}. Drone torpedoes hit visible ships and submarines within ${droneSpec.range} for ${droneSpec.weapons.surface} and ${droneSpec.weapons.submarine} damage respectively. Buoys expire. Plan at most one course and one target per ship, one move per mobile AA, up to port build slots (1 at Lv 1-2, 2 at Lv 3-4) and one rush per city; rushed units, planes, runways and buildings arrive immediately and can take orders the same turn using nextUnitId/nextPlaneId. Use offered jobs and total cash. link UNIT CARRIER assigns an escort, unlink UNIT leaves. An emitting group closes opposing routes within 3 + escort count (within 3 of carrier). Choose one sensor order per ship. emcon UNIT on goes quiet (3 vision, no active surface or air-search radar, no active sonar or boost), emcon UNIT off restores radar only. sonar UNIT on leaves quiet mode and also enables radar on a destroyer. Newly active sensors lock for a turn. Ship contact radius is 3 plus radar 3, active sonar 4, boost 2, steaming wake 1 and weapon fire flash 3. Radar-on ships search for quiet ships at vision minus stealth and provide air-search radar (vision + 8, halved vs stealth bombers, blocked by mountains). Multiple airbases scramble together once an incoming raid is detected; air superiority/supremacy shifts interception odds, while Mobile AA alone gives air denial. Each ship shares 2 AA/missile defense shots per turn. Surface targets apply fleet torpedo cover against drone torpedoes. City vision is 3 + level, plus 4 with a tower. Patrol within 14 of current position and 28 of home, scout within 14 of base, AWACS vision 13. Straight-line distance with odd rows offset right by half, rows spaced 0.866. Coordinates are (col,row). Mobile AA (armor) uses automatic lasers against aircraft and incoming missiles, never attack or salvo orders. Each battery shares ${surfaceUnits.armor.sam!.shots} shots per turn across all targets, including misses. Overlapping batteries can retry a missed interception. Coverage is 6 hexes stationary, 3 moving and zero at sea. Mobile AA units embark automatically on move across water. Capture needs 2 full turns on site, partial arrivals count. Supply comes from open routes to the capital or reserves. Offers show affordable items only. Prices and turns at first eligible level without buildings: ${jobs
    .filter((k) => k !== "upgrade")
    .map((k) => {
      const q = buildQuote({ level: 2, buildings: [] }, k);
      return k + " " + q.paid + "/" + Math.ceil(q.duration / 10) + "t";
    })
    .join(
      ", ",
    )}. Upgrades cost ${upgradePrices.join("/")} for L2/3/4. Each level adds a building slot. For 2 turns after capture, unit orders cost 1 extra turn and carriers are locked. L2 enables submarines, cruisers, an airfield and supply forwarding. L3 unlocks carriers and 5% off units. L3 adds a second production slot, veteran ships at shipyards and 60 HP idle aircraft repair at aviation buildings. L4 gives 10% off units and ships take 1 turn less (minimum 1). L4 shipyards train nearby idle ships to veteran and aviation repairs fully. One new purchase per city per round. repairWalls restores 5 HP per credit (up to 25 HP), pausing while cut off or contested. Shipyard cuts ship time by 1 turn. Aviation gives 5/6/8 combat slots at levels 2/3/4, boosts idle repair, cuts all aircraft prices by a third and halves build time. Scout explores, attack with a carrier or air from a city to strike. boostReady means available. hold, dive and guard mean active. Cities use tile IDs. Negative site targets on visible enemy ports work with cruiser/carrier attack, city air and battery orders. Unit and plane IDs are separate. Home below 0 means city tile = -1-home. Destinations use integer tile IDs. Read the next turn after submitting. Failed indices are 1-based.`;
}
export const rules = formatRules();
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
  if (p.kind === "drone") {
    const ref = p.ref;
    if (!ref) return side + "ASW drone";
    const base = ref.host < 0 ? ref.base : ref.base + " #" + ref.host;
    return `${side}ASW drone ${ref.slot + 1} (${base})`;
  }
  const id =
    p.id === undefined ? "" : (p.kind === "plane" ? "p" : "u") + p.id + " ";
  return side + id + p.model;
}

function describeDrone(d: Pick<Drone, "id" | "state" | "hp">) {
  const location = "tile" in d.state ? "@" + d.state.tile : "";
  const hp = d.state.mode === "lost" ? "" : " hp" + droneHP(d);
  return `drone#${d.id}:${d.state.mode}${location}${hp}`;
}
export function brief(v: View, previous?: View) {
  const lostDrones = (previous?: View) => {
    if (!previous) return [];
    const aliveIds = new Set<number>();
    for (const u of v.units)
      for (const d of u.own?.drones ?? [])
        if (d.state.mode !== "lost") aliveIds.add(d.id);
    for (const c of v.cities)
      for (const d of c.own?.drones ?? [])
        if (d.state.mode !== "lost") aliveIds.add(d.id);
    const out: string[] = [];
    for (const u of previous.units) {
      for (const [slot, d] of (u.own?.drones ?? []).entries()) {
        if (d.state.mode === "lost") continue;
        if (!aliveIds.has(d.id)) out.push(`u${u.id} drone${slot}`);
      }
    }
    for (const c of previous.cities) {
      for (const [slot, d] of (c.own?.drones ?? []).entries()) {
        if (d.state.mode === "lost") continue;
        if (!aliveIds.has(d.id)) out.push(`${c.name} drone${slot}`);
      }
    }
    return out;
  };
  const lost = [
    ...(previous?.units ?? [])
      .filter((u) => u.own && !v.units.some((n) => n.own && n.id === u.id))
      .map((u) => "u" + u.id + " " + u.kind),
    ...(previous?.planes ?? [])
      .filter((p) => !v.planes.some((n) => n.id === p.id))
      .map((p) => "p" + p.id + " " + p.model),
    ...lostDrones(previous),
  ];
  const stars = v.cities.filter((c) => c.star);
  const mode = formats[v.format];
  const scores =
    v.format === "domination" || v.format === "crown" || v.format === "trade";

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
    mode.title +
      " · " +
      mode.rule +
      (scores
        ? " Win at " +
          victoryTarget(v.format) +
          " VP or hold the enemy capital for 3 turns."
        : ""),
    ...(v.trials
      ? [
          "Fleet trials · rail " +
            v.rail +
            ". Rail uses both course and target. Interceptors can escort air or bomber strikes or stay on defense.",
        ]
      : []),
    ...v.markers
      .filter((m) => !v.cities.some((c) => c.tile === m.tile))
      .map(
        (m) =>
          "Marker " +
          (m.star ? "★ " : m.capital ? "♛ " : "") +
          m.name +
          " " +
          xy(m.tile) +
          (m.lockOwner === undefined ? "" : " lock owner " + m.lockOwner),
      ),
    ...v.echoes.map(
      (e) => e.strength + " noise near " + xy(e.tile) + " ±" + e.radius,
    ),
    ...(v.buoys ?? []).map(
      (b) =>
        "Buoy " +
        b.tile +
        " expires in " +
        Math.ceil((b.expires - v.time) / 10) +
        " turns",
    ),
    ...(v.enemyDrones ?? [])
      .filter((d) => !d.lost)
      .map(
        (d) =>
          `enemy drone ${xy(loc(d))}${d.wear ? ` hp~${Math.max(1, droneSpec.hp - d.wear)}` : ""}`,
      ),
    ...v.blockades.map((r) => "Blocked route " + r.source + " ↔ " + r.port),
    ...(v.format === "domination"
      ? [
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
        ]
      : []),
    ...(v.damage ?? []).map(
      (hit) =>
        participant(hit.source) +
        (hit.method ? " " + hit.method : "") +
        " → " +
        participant(hit.target) +
        (hit.target.kind === "port" && hit.site ? " " + hit.site : "") +
        " −" +
        hit.amount +
        " HP" +
        (hit.destroyed
          ? hit.site === "runway"
            ? " grounded"
            : " destroyed"
          : "") +
        (hit.lostDrones?.length
          ? " · lost drones " + hit.lostDrones.map((id) => "#" + id).join(",")
          : ""),
    ),
    ...(lost.length ? ["Lost last turn: " + lost.join(", ")] : []),
    ...v.cities.map(
      (c) =>
        `${c.star ? "★" : c.capital ? "♛" : ""}${c.name} ${xy(c.tile)} L${c.level} ${c.own ? (c.own.supplied ? "own" : "cut") + " vision " + c.own.vision + (c.own.recovery ? " recovering " + c.own.recovery + "t" : "") + " " + c.own.buildings.join(",") + " " + c.own.jobs.map((j) => j.kind + "~" + Math.ceil(j.remaining / 10)).join(",") + " buy " + c.own.offers.map((o) => o.job + o.paid + "~" + o.duration / 10 + "t").join(",") + (c.own.air ? " air:" + cityTargets(c, 13) : "") + (c.own.bomber ? " bomber:" + cityTargets(c, bomberRange) : "") + (c.own.battery ? " battery:" + c.own.batteryTargets.join(",") : "") : (c.team < 0 ? "neutral" : "enemy") + (c.live ? "" : " last seen")}${c.progress ? " capture " + (c.claimant === v.team ? "ours " : c.claimant == null ? "" : "enemy ") + Math.round(c.progress * 100) + "%" : ""}`,
    ),
    ...v.cities.flatMap((c) =>
      c.own && c.level >= 2
        ? [
            `ASW base ${cityBase(c.tile)} · ${c.name} · ${c.own.drones?.map(describeDrone).join(", ") || "empty"}`,
          ]
        : [],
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
                ...(u.own.drones ?? []).map(describeDrone),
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
                      x === true && (k !== "canPing" || hasActiveSonar(u.kind)),
                  )
                  .map(([k]) => (k === "boost" ? "boostReady" : k)),
              ].join(" ")
            : ""
        }`,
    ),
    ...v.planes.map(
      (f) =>
        `p${f.id} ${f.model}${f.escort ? " escort " + f.escort : ""} hp${f.hp}${f.grounded ? " grounded" : ""} ${f.home < 0 ? "city" + cityTileOfBase(f.home) : "u" + f.home} ${f.ready ? "ready" : "busy"} ${f.destination != null ? "transferring to " + f.destination : f.position ? xy(loc(f.position)) : "aboard"} bases [${f.bases.join(",")}]`,
    ),
  ].join("\n");
}
