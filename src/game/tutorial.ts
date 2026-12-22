import { create, type Unit } from "./isles";
import { defaults } from "./archipelago-map";
import { updateSupply } from "./supply";
import { newHistory, recordTurnStats } from "./history";
import { available, moveAwacs, patrolIssue } from "./air";
import { formation } from "./fleet";
import { income } from "./income";
import { quote } from "./production";
import type { JobKind } from "../schema";
import { setLeader } from "./formation";
import { intel } from "./intel";
import { intelOf } from "./seats";
import { visible } from "./vision";
import { patrolCenter } from "./flights";

export const lessons = [
  "Map & movement",
  "Gold & production",
  "Lead a fleet",
  "Scout from the air",
  "Launch a strike",
  "Connect two stars",
];
// The steps a player walks through, in order. Analytics reports progress by
// these names, so keep them when only the wording of a step changes.
export const lessonPath = [
  [
    "look_around",
    "zoom",
    "recenter",
    "select_destroyer",
    "plot_course",
    "sail",
  ],
  [
    "select_haven",
    "upgrade",
    "finish_upgrade",
    "open_buildings",
    "queue_shipyard",
    "open_defense",
    "queue_walls",
    "build_both",
    "open_units",
    "queue_destroyer",
    "queue_cruiser",
    "launch_destroyer",
    "rush_cruiser",
    "finish_cruiser",
  ],
  ["select_carrier", "form_fleet", "move_fleet", "sail_fleet"],
  ["select_carrier", "choose_patrol", "set_patrol", "fly_patrol"],
  ["select_carrier", "order_strike", "choose_target", "resolve_strike"],
  [
    "select_carrier",
    "choose_patrol",
    "set_patrol",
    "fly_patrol",
    "select_destroyer",
    "capture_atlas",
    "sail_to_atlas",
    "hold_atlas",
    "score",
  ],
] as const;
export type PathStep = (typeof lessonPath)[number][number];
// A detour guides a player back after an order that is not part of the lesson.
export type LessonStep = PathStep | "detour" | "watch_turn" | "complete";
export const lessonURL = (index: number) =>
  `?mission=domination&tutorial=${index + 1}`;
export function lessonIndex(query: URLSearchParams) {
  const n = Number(query.get("tutorial"));
  return Number.isInteger(n) && n >= 1 && n <= lessons.length ? n - 1 : null;
}

// Each checkpoint is a regular turn game with the opposing seat idle.
// Rebuild intelligence after staging so removed units leave no ghost vision.
export function trainingGame(index: number) {
  const g = create("domination", 13, { ...defaults }, "human");
  const op = g.op!,
    contest = op.contest!;
  const haven = g.cities[0],
    reef = g.cities.find((c) => c.name === "Reef")!,
    atlas = g.cities.find((c) => c.name === "Atlas")!;
  const { tiles, id } = g.grid;
  const ship = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const deck = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const rival = g.units.find((u) => u.team && u.kind === "destroyer")!;
  function place(u: Unit, x: number, y: number) {
    const p = tiles[id(x, y)];
    if (p.land) throw Error("Training station is on land");
    u.x = p.x;
    u.z = p.z;
  }
  g.units = [];
  g.cash[0] = index === 1 ? 250 : 0;
  g.air.roll = () => 0.9;
  reef.star = true;
  contest.objectives = [reef, atlas];
  for (const city of g.cities) city.star = contest.objectives.includes(city);
  // Only the final exercise needs a supply network. Keep unrelated ports
  // out of the map, turn queue and vision sources in every other lesson.
  g.cities = index === 1 ? [haven] : index === 5 ? [haven, reef, atlas] : [];
  contest.objectives = g.cities.filter((c) => c.star);
  if (index === 5) reef.team = 0;
  if (index === 0 || index === 5) {
    g.units.push(ship);
    if (index === 0) place(ship, 17, 36);
    else {
      place(ship, 19, 32);
      place(deck, 17, 32);
      g.units.push(deck);
      setLeader(g, ship, deck);
    }
  }
  if (index >= 2 && index <= 4) {
    g.units.push(deck);
    place(deck, 15, 32);
    if (index === 2) {
      g.units.push(ship);
      place(ship, 13, 32);
    }
    if (index === 4) {
      place(rival, 20, 32);
      rival.stance = "hold";
      deck.stance = "hold";
      g.units.push(rival);
    }
  }
  g.air.fighters = g.air.fighters.filter((f) =>
    g.units.some((u) => u.id === f.home),
  );
  if (index === 4) {
    const f = g.air.fighters.find((f) => f.model === "awacs")!;
    moveAwacs(g, f, id(22, 32));
    f.orbit!.start = -10;
    f.orbit!.patrol!.start = -10;
  }
  for (const memory of [intelOf(g, 0), intelOf(g, 1)]) {
    memory.chart.clear();
    memory.ports.clear();
    memory.contacts.clear();
  }
  contest.network.key = "";
  updateSupply(g, 0, tiles, g.grid.neighbors);
  intel(g);
  contest.history = newHistory();
  recordTurnStats(g, contest, income);
  const objective = index === 5 ? atlas : reef;
  const focus = [
    id(17, 36),
    haven.tile,
    id(16, 32),
    id(19, 32),
    id(18, 32),
    id(22, 30),
  ][index];
  return {
    g,
    index,
    haven,
    reef,
    atlas,
    objective,
    ship,
    deck,
    rival,
    focus,
    origin: g.grid.nearest(ship.x, ship.z).id,
    deckOrigin: g.grid.nearest(deck.x, deck.z).id,
    navigation: { panned: false, zoomed: false, centered: false },
    destination:
      index === 0 ? id(20, 36) : index === 2 ? id(18, 32) : id(25, 32),
  };
}
export type Training = ReturnType<typeof trainingGame>;
export type Controls = {
  unit?: number;
  city?: number;
  scouting: number | null;
  attacking: boolean;
  production: "units" | "industry" | "defense";
  locked: boolean;
};
export type Guide = {
  step: LessonStep;
  title: string;
  copy: string;
  camera?: "Pan map" | "Zoom in" | "Recenter";
  marker?: string;
  action?: string;
  tile?: number;
  complete?: boolean;
  end?: boolean;
};
export function guidance(t: Training, ui: Controls): Guide {
  const { g, index, haven, objective, ship, deck, rival, destination } = t;
  const missingPatrol: Guide = {
    step: "detour",
    title: "Bring your AWACS back",
    copy: "Transfer the AWACS back to the carrier and end the turn, or restart this lesson to restore the flight deck.",
  };
  const finish = (title: string, copy: string): Guide => ({
    step: "complete",
    title,
    copy,
    complete: true,
  });
  const end = (
    step: LessonStep,
    title: string,
    copy = "Choose End turn or press Enter to carry out your orders.",
  ): Guide => ({ step, title, copy, end: true });
  const select = (u: Unit, name: string): Guide => ({
    step: u.kind === "destroyer" ? "select_destroyer" : "select_carrier",
    title: "Select the " + name,
    copy:
      u.kind === "destroyer"
        ? "Destroyers capture ports. Click the blue ship or its label to give it a course."
        : "Carriers are mobile airfields. Select the flat-deck ship to command its aircraft and escorts.",
    marker: "u" + u.id,
  });
  if (ui.locked)
    return {
      step: "watch_turn",
      title: "Watch the turn unfold",
      copy:
        index === 0
          ? "Watch your destroyer follow the course you plotted."
          : "Both sides move together. Orders reopen once movement and flights finish.",
    };
  if (ui.scouting !== null) {
    const plane = g.air.fighters.find((f) => f.id === ui.scouting);
    if (plane?.model !== "awacs")
      return {
        step: "detour",
        title: "Return to the lesson",
        copy: "Cancel the fighter scout or press Esc to continue.",
        action: "Cancel scout",
      };
    const patrolStage =
      (index === 3 ||
        (index === 5 && !g.op.seats[0].intel.ports.has(objective.tile))) &&
      plane.home === deck.id;
    if (!patrolStage)
      return {
        step: "detour",
        title: "Return to the lesson",
        copy: "Cancel the patrol or press Esc to continue.",
        action: "Cancel patrol",
      };
    const start = plane.orbit ? patrolCenter(plane.orbit, deck, g.time) : deck;
    if (patrolIssue(start, deck, g.grid.tiles[destination]))
      return {
        step: "detour",
        title: "Move back toward the fleet",
        copy: "The training waypoint is out of reach. Move your patrol closer to the carrier and end the turn, or restart this lesson.",
      };
    return {
      step: "set_patrol",
      title: index === 5 ? "Search northeast" : "Choose a patrol point",
      copy:
        index === 5
          ? "Send the patrol to the ring. You’re looking for a second star port beyond Reef."
          : "Click the mint ring east of your carrier, or choose another point inside the patrol circle.",
      tile: destination,
    };
  }
  if (index === 5 && !g.op.seats[0].intel.ports.has(objective.tile)) {
    const awacs = g.air.fighters.find(
      (f) => f.model === "awacs" && f.home === deck.id,
    );

    if (!awacs || awacs.transit) return missingPatrol;
    if (
      awacs?.orbit?.patrol &&
      g.time < awacs.orbit.patrol.start + awacs.orbit.patrol.duration
    )
      return end("fly_patrol", "Survey the coast");
    if (ui.unit !== deck.id)
      return {
        step: "select_carrier",
        title: "Find a second star",
        copy: "Open routes bring trade income and supply your stars. Reef alone earns no VP. Select the carrier to find a second star.",
        marker: "u" + deck.id,
      };
    const action = awacs?.orbit ? "Move" : "Patrol";
    return {
      step: "choose_patrol",
      title: "Locate Atlas",
      copy:
        "Choose " +
        action +
        " beside AWACS on the flight deck. Your destroyer is currently linked to the carrier.",
      action,
    };
  }
  if (index === 0) {
    // The ring is a suggestion. A real order takes priority even if the
    // player sailed before finishing the camera prompts.
    if (g.grid.nearest(ship.x, ship.z).id !== t.origin)
      return finish(
        "You’re underway",
        "Your destroyer moved. Next, use a port to earn gold and build ships.",
      );
    if (ship.path.length)
      return end(
        "sail",
        "Carry out your move",
        "Course set. Choose End turn or press Enter to watch your destroyer sail.",
      );
    const { panned, zoomed, centered } = t.navigation;
    if (!panned)
      return {
        step: "look_around",
        title: "Look around",
        copy: "Drag the water to pan the map, or use the arrow keys. Your ship stays put while you look around.",
        camera: "Pan map",
      };
    if (!zoomed)
      return {
        step: "zoom",
        title: "Change your view",
        copy: "Scroll over the water to zoom, or press + or −.",
        camera: "Zoom in",
      };
    if (!centered)
      return {
        step: "recenter",
        title: "Find your ship again",
        copy: "Press Home or choose Recenter below to bring your destroyer back into view.",
        camera: "Recenter",
      };
    if (ui.unit !== ship.id)
      return {
        step: "select_destroyer",
        title: "Select your destroyer",
        copy: "Click the blue destroyer or its blue label (D). Move is already selected for you.",
        marker: "u" + ship.id,
      };
    return {
      step: "plot_course",
      title: "Plot a course",
      copy: "Click the small ring or any open water hex. Your ship moves when you end the turn.",
      tile: destination,
    };
  }
  if (index === 5) {
    if (objective.team === 0) {
      if (!g.op.contest.points[0])
        return end(
          "score",
          "Collect your first points",
          "A star must have supply to score. Check its route back to Haven, then end the turn.",
        );
      return finish(
        "Two stars are scoring",
        "Two supplied stars earn 2 VP per turn. Now play a full match against the computer with guided controls and marked objectives.",
      );
    }
    if (objective.progress > 0)
      return end(
        "hold_atlas",
        "Stay alongside · " + Math.round(objective.progress * 100) + "%",
        "Leave the destroyer here and end the turn. A capture takes two full turns. Time spent sailing doesn’t count.",
      );
    if (ship.path.length && ship.waypoint === objective.tile)
      return end(
        "sail_to_atlas",
        "Sail to " + objective.name,
        `Course set. ${ship.path.length} ${ship.path.length === 1 ? "hex" : "hexes"} left. End the turn to keep sailing.`,
      );
    if (ui.unit !== ship.id) return select(ship, "destroyer");
    if (ui.attacking)
      return {
        step: "detour",
        title: "Switch to movement",
        copy: "Choose Move before setting a course to the port.",
        action: "Move",
      };
    return {
      step: "capture_atlas",
      title: "Capture " + objective.name,
      copy: "Click Atlas. Moving this destroyer separately detaches it from the fleet. Keep it at Atlas until the port turns blue.",
      marker: "c" + objective.tile,
    };
  }
  if (index === 1) {
    const queued = (kind: JobKind) =>
      haven.jobs.some((job) => job.kind === kind);
    const built = (kind: "destroyer" | "cruiser") =>
      g.units.some((u) => !u.team && u.kind === kind);
    if (built("destroyer") && built("cruiser"))
      return finish(
        "Your first squadron",
        "The destroyer can capture ports. The cruiser supports it from farther away but can’t capture. Next, put an escort alongside a carrier.",
      );
    if (queued("upgrade"))
      return end(
        "finish_upgrade",
        "Finish the upgrade",
        "You paid when you queued the upgrade. End the turn to collect gold at the new rate and unlock two parallel jobs.",
      );
    if (haven.jobs.length === 2)
      return end(
        queued("cruiser") ? "launch_destroyer" : "build_both",
        "Both slots are busy",
        queued("cruiser")
          ? "End the turn. The destroyer will be ready first. The cruiser needs one more turn."
          : "End the turn to finish both. In a full match, factories add +2 gold per turn and trade ports boost income from connected cities.",
      );
    if (ui.city !== haven.tile)
      return {
        step: "select_haven",
        title: "Select Haven",
        copy: "Click Haven. Your ports earn gold (◆) every turn. Top right shows your balance and income. You start with 250 practice gold.",
        marker: "c" + haven.tile,
      };
    if (haven.level < 3)
      return {
        step: "upgrade",
        title: "Upgrade to level 3",
        copy: `Haven earns +${income(g, 0)} gold per turn. Choose Upgrade for ◆${quote(g, haven, "upgrade").paid}. Each port level adds 1 gold per turn and a building slot.`,
        action: "Upgrade",
      };
    const yard = haven.buildings.includes("shipyard") || queued("shipyard");
    const walls = haven.buildings.includes("walls") || queued("walls");
    if (!yard || !walls) {
      if (ui.production === "units")
        return {
          step: "open_buildings",
          title: "Open Buildings",
          copy: `Haven now earns +${income(g, 0)} per turn. Your balance is ◆${g.cash[0]}. Open Buildings to put both production slots to work.`,
          action: "Buildings",
        };
      if (!yard)
        return ui.production === "defense"
          ? {
              step: "detour",
              title: "Open Industry",
              copy: "Choose Industry to find the shipyard.",
              action: "Industry",
            }
          : {
              step: "queue_shipyard",
              title: "Queue a shipyard",
              copy: "A shipyard takes one turn off ship builds. Put it in the first slot and keep the turn open.",
              action: "Shipyard",
            };
      return ui.production !== "defense"
        ? {
            step: "open_defense",
            title: "Open Defense",
            copy: "The shipyard is queued. Switch to Defense to fill the second slot before ending the turn.",
            action: "Defense",
          }
        : {
            step: "queue_walls",
            title: "Queue walls",
            copy: "Walls slow enemy capture and add coastal guns. Choose Walls to build alongside the shipyard.",
            action: "Walls",
          };
    }
    if (queued("shipyard") || queued("walls"))
      return end(
        "detour",
        "Finish construction",
        "End the turn to finish the remaining building.",
      );
    if (built("destroyer") && queued("cruiser")) {
      if (g.op.contest.rushed.has(haven.tile))
        return end("finish_cruiser", "Finish the cruiser");
      return {
        step: "rush_cruiser",
        title: "Rush the cruiser",
        copy: "The destroyer is in the water. Spend practice credits on Rush to finish the cruiser now. Each city can rush one job per turn.",
        action: "Rush",
      };
    }
    if (ui.production !== "units")
      return {
        step: "open_units",
        title: "Return to Units",
        copy: "Choose Units to put the shipyard to work.",
        action: "Units",
      };
    if (!built("destroyer") && !queued("destroyer"))
      return {
        step: "queue_destroyer",
        title: "Queue a destroyer",
        copy: "Destroyers are your all-round escorts. They capture ports and hunt submarines. Queue one now.",
        action: "Destroyer",
      };
    if (!built("cruiser") && !queued("cruiser"))
      return {
        step: "queue_cruiser",
        title: "Add a cruiser",
        copy: "Cruisers strike from long range but can’t capture ports. Put one in the other slot to support your destroyer.",
        action: "Cruiser",
      };
    return end("detour", "Launch your ships");
  }
  if (index === 2) {
    if (
      !formation(g, deck).length &&
      Math.hypot(ship.x - deck.x, ship.z - deck.z) > 6 * Math.sqrt(3)
    )
      return {
        step: "detour",
        title: "Bring the ships together",
        copy: "Move within six hexes of the carrier and end the turn, or restart to return to the rendezvous.",
      };
    if (!formation(g, deck).length) {
      t.deckOrigin = g.grid.nearest(deck.x, deck.z).id;
      if (ui.unit !== deck.id) return select(deck, "carrier");
      return {
        step: "form_fleet",
        title: "Link your escort",
        copy: "Choose Form fleet. Ships within six hexes can join. The destroyer will take a station two hexes from the carrier.",
        action: "Form fleet",
      };
    }
    if (g.grid.nearest(deck.x, deck.z).id !== t.deckOrigin)
      return finish(
        "The escort follows",
        "A nearby escort helps protect the group. Individual attacks keep the link. Moving the escort independently detaches it.",
      );
    if (deck.path.length) return end("sail_fleet", "Move the formation");
    if (ui.unit !== deck.id) return select(deck, "carrier");
    if (ui.attacking)
      return {
        step: "detour",
        title: "Switch to movement",
        copy: "Choose Move before setting the group’s course.",
        action: "Move",
      };
    return {
      step: "move_fleet",
      title: "Move the carrier",
      copy: "Click the small ring or another water hex. Your escort follows the carrier.",
      tile: destination,
    };
  }
  if (index === 3) {
    const awacs = g.air.fighters.find(
      (f) => f.model === "awacs" && f.home === deck.id,
    );
    if (!awacs || awacs.transit) return missingPatrol;
    if (awacs?.orbit?.patrol) {
      if (g.time >= awacs.orbit.patrol.start + awacs.orbit.patrol.duration)
        return finish(
          "The chart has expanded",
          "AWACS stays on patrol. Each move can cover 14 hexes and must stay within 28 of home. Fighters can scout for a single turn instead.",
        );
      return end(
        "fly_patrol",
        "Fly the patrol",
        "End the turn and watch the fog recede around the aircraft. A parked AWACS gives no extra vision.",
      );
    }

    if (ui.unit !== deck.id) return select(deck, "carrier");
    return {
      step: "choose_patrol",
      title: "Send up your AWACS",
      copy:
        "Find AWACS on the flight deck and choose " +
        (awacs?.orbit ? "Move" : "Patrol") +
        ". This lets you choose where it flies.",
      action: awacs?.orbit ? "Move" : "Patrol",
    };
  }
  if (!g.units.includes(rival) || rival.hp < rival.max)
    return finish(
      "Strike complete",
      "Every ready fighter joins the strike. Fighters sent scouting or grounded for repairs can’t join. Idle fighters can intercept incoming aircraft.",
    );
  if (!available(g, deck.id).length)
    return {
      step: "detour",
      title: "No fighters ready",
      copy: "End the turn to let scouts return or repairs finish. If you transferred your fighters away, restart to restore the flight deck.",
      end: true,
    };
  if (deck.target === rival.id)
    return end(
      "resolve_strike",
      "Resolve the strike",
      "End the turn. Watch the fighters fly out, attack the practice ship and return.",
    );
  if (ui.unit !== deck.id) return select(deck, "carrier");
  if (!visible(g, rival))
    return {
      step: "detour",
      title: "Find the practice ship",
      copy: "The target is east of your starting position. Restart this lesson to restore your patrol.",
    };
  if (!ui.attacking)
    return {
      step: "order_strike",
      title: "Order an air strike",
      copy: "Multirole fighters can scout, defend or strike. Choose Air strike to launch the ready wing from your carrier.",
      action: "Air strike",
    };
  return {
    step: "choose_target",
    title: "Choose the red ship",
    copy: "Click the red destroyer. This practice target holds fire so you can follow the flight.",
    marker: "u" + rival.id,
  };
}
