import { chartGroups, sailingEta } from "./chart-overview";
import {
  droneSpec,
  surfaceUnits,
  hasActiveSonar,
  hasSurfaceWeapons,
  isNavalCapturer,
  isSupportAir,
} from "../game/unit-spec";
import {
  buoyRadius,
  buoyFixRadius,
  buoySignalRadius,
  buyDrone,
  canBuyDrone,
  canOrderDrone,
  cancelDronePurchase,
  droneCapacity,
  droneDropTile,
  droneDamage,
  droneHost,
  droneHosts,
  droneHP,
  droneCost,
  droneLimit,
  droneRange,
  dronesAt,
  droneSpace,
  droneTorpedoRange,
  heliPosition,
  threatened,
} from "../game/ornithopter";
import { availableGold, wallHPPerCredit } from "../game/production";
import { Effect, Fiber, Option, Result } from "effect";
import { readStorage, writeSessionStorage, writeStorage } from "./storage";
import { createAdmiral } from "../multiplayer/admiral/player";
import { soloRival } from "../multiplayer/duel";
import { playtestLog } from "./playtest-log";
import { noteRoute } from "./analytics/capture";
import { trackMatch } from "./analytics/match";
import { gameAudio } from "./game-audio";
import { sampleMusicContext } from "./music-context";
import { touchBoard } from "./touch-board";
import { combatCamera } from "./combat-camera";
import { isPeak } from "../game/relief";
import type { Damage } from "../game/damage-log";
import {
  railDamage,
  railBaseRange,
  footprint,
  queueRail,
  railCooldown,
  railReach,
} from "../game/rail";
import {
  capturePreview,
  defendedCaptureRate,
  portDefended,
  crownContested,
  crownProgress,
  captureResistance,
  captureStrength,
  isolationTurns,
  wallHP,
  productionRate,
} from "../game/capture";
import { logisticsAt, supportRadius } from "../game/logistics";
import { lessonIndex, trainingGame } from "../game/tutorial";
import { coach } from "./Tutorial";
import { matchDuration, showReport as showMatchReport } from "./MatchReport";
import { bindLightingPreferences, bindSelectPreference } from "./preferences";
import {
  buildTurnRecapEntries,
  captureTurnSnapshot,
  formatParticipantName,
} from "./turn-recap";
import { sensorPicker } from "./sensor-picker";
import { projectileOverlay } from "../multiplayer/projectile-replay";
import {
  blockadeRadius,
  contactRange,
  hasRadar,
  radarAirRange,
  unitVision,
} from "../game/emissions";
import { echoes, signature } from "../game/submarine-search";
import { minimap } from "./minimap";
import { UnitAlerts } from "./alerts";
import type { CityStrike } from "../game/domination";
import { clamp01 } from "../game/motion";
import {
  roles,
  canJoin,
  formation,
  formationBonus,
  shipShotsPerTurn,
  shipShotsLeft,
  stations,
  stationAt,
  inStation,
  linked,
  joinRadius,
  profiles,
  deploy,
  screening,
  protection,
  provider,
  protects,
  escortRadius,
} from "../game/fleet";
import { optionsFrom } from "../game/archipelago-map";
import {
  activeZoneCount,
  formatSurvivalBrief,
  survivalClock,
  zoneInterval,
} from "../game/survival";
import {
  experiment,
  finishAt,
  formats,
  expeditionHoldTurns,
  victoryTarget,
  applyCrownRules,
  crownDescription,
  localModes,
} from "../game/experiments";
import { inspectPort, inspectUnit, type Inspection } from "./final-board";
import { syncSeat } from "../multiplayer/seat-state";
import { controlled, payout, turnIncome } from "../game/domination";
import { openWater } from "../game/grid";
import {
  missions,
  sonarRadius,
  launchWarningRadius,
  passiveContact,
  signalRadius,
  setSonar,
  setDive,
  visible,
  seen,
  sources,
  cityVision,
  droneSight,
  portSonar,
  towerBonus,
  inSight,
  scout,
  scoutHexes,
  scoutPosition,
  liftFog,
  fogLifted,
} from "../game/missions";
import {
  updateSupply,
  tradeRoutes,
  shippingLanes,
  tradePartners,
  fastWaters,
  supplied,
  contested,
  areaRadius,
  nearLane,
  setBlockade,
} from "../game/supply";
import { rangeKey, rangeRingAttr } from "./rangeKey";
import { hangar } from "./hangar";
import {
  executeDroneOrder,
  type DroneOrderKind,
  type DroneRisk,
} from "./drone-order";
import {
  owner,
  airspaceAt,
  laserChance,
  laserRemaining,
  samPower,
  samRadius,
  canPortAttack,
  cityAA,
  orderPortAttack,
  portTarget,
  portTargetId,
  runwayClosed,
  aircraftHP,
  runwayHP,
  cityTarget,
  cityRange,
  coastalGuns,
  orderCityStrike,
  cityReady,
  basePosition,
  coverHexes,
  bomberRange,
  interceptorRange,
  missileTime,
  combatTime,
  flightPosition,
  strikeEscorts,
  flightsAt,
  flightFor,
  strikeHexes,
  guarding,
  setDefense,
  cityBase,
  cityTileOfBase,
  slotCount,
  supportFull,
  awacsSight,
  moveAwacs,
  patrolRange,
  patrolLimit,
  patrolIssue,
  boundedPatrol,
  strikePreview,
  bomberDamage,
  interceptors,
  stationed,
  available,
} from "../game/air";
import {
  create,
  buildSlots,
  buildLock,
  unitDiscount,
  unitOrder,
  unitBranch,
  recoveryTurns,
  attackRange,
  canCapture,
  standGround,
  repairForecast,
  trainingYard,
  unitRepair,
  repairSite,
  shipyardRadius,
  setLeader,
  captureDuration,
  canBuy,
  canRush,
  rush,
  rushCost,
  embarked,
  transfer,
  reachable,
  splitRoute,
  movement,
  engage,
  fleetAttack,
  fleetAttackers,
  fleetPreview,
  rank,
  moveLimit,
  travelCost,
  tradeBonus,
  cityIncome,
  quote,
  canSpecialize,
  reservedBuilding,
  isSpecialty,
  specialties,
  setStance,
  cancelBuild,
  buy,
  order,
  tick,
  route,
  income,
  type Unit,
  type Tile,
  type City,
} from "../game/isles";
import { board } from "./render/archipelago";
import {
  canHit,
  inShallows,
  matchups,
  secondaryGun,
  closeHit,
  targetClass,
  type TargetClass,
} from "../game/matchups";
import type { Session } from "../multiplayer/session";
import {
  mountCommands,
  type Command,
  type Picker,
  type Port,
  type Tone,
} from "./CommandWindow";
import type { SheetController } from "./mobile-sheet";

export function mountGame(
  match?: Session,
  getSheet?: () => SheetController | null,
): () => void {
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const cleanups: (() => void)[] = [];
  let disposed = false;
  let rafId = 0;
  let pollFiber: Fiber.Fiber<void> | undefined;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(rafId);
    lifecycle.abort();
    if (pollFiber) Effect.runFork(Fiber.interrupt(pollFiber));
    for (let i = cleanups.length - 1; i >= 0; i--) cleanups[i]();
  };
  const init = Result.try(() => {
    const scheduleFrame = () => {
      if (!disposed) rafId = requestAnimationFrame(frame);
    };
    const matchStarted = Date.now();
    const lesson = !match
      ? lessonIndex(new URLSearchParams(location.search))
      : null;
    const training = lesson === null ? null : trainingGame(lesson);
    const finish = match
      ? null
      : finishAt(new URLSearchParams(location.search), location.hostname);
    // True while the decided board is shown without fog (see revealBoard).
    let revealing = false;
    const g =
      training?.g ??
      match?.state ??
      create("domination", 13, {
        ...optionsFrom(new URLSearchParams(location.search)),
        ...experiment(new URLSearchParams(location.search), location.hostname),
      });
    const ai =
      !training && !match && g.op.contest
        ? new URLSearchParams(location.search).get("ai")
        : null;
    if (ai === "veteran" && g.op) g.op.policy = "rules";
    const admiral =
      ai === "admiral" && g.op.contest.options.format === "domination"
        ? soloRival(g, createAdmiral(undefined, !!g.rules.trials).plan)
        : null;
    const log = !match && !training && !finish ? playtestLog(g) : undefined;
    let logOpening = false;
    const tracker = training
      ? undefined
      : trackMatch(
          g,
          "domination",
          match && {
            matchKey: match.matchKey,
            seat: match.view.team === 0 ? "host" : "guest",
            closed: () => match.closed,
          },
          signal,
        );
    const { tiles, nearest } = g.grid;
    const contest = g.op.contest;
    const expedition = contest?.options.format === "expedition";
    const annihilation = contest?.options.format === "annihilation";
    const survival = contest?.survival;
    const campaign = expedition || annihilation || !!survival;
    const trading = contest?.options.format === "trade";
    let chartOwner: City["team"] | undefined;
    let chartRoutes: Map<number, number[]> | undefined;
    let winPoints = victoryTarget(contest?.options.format, contest?.rules);
    const crown =
      contest?.options.format === "crown" ? contest.objectives[0] : undefined;
    function crownStatus(c: City) {
      const contested = crownContested(g, c);
      if (c.team === -1) {
        if (contested) return "Contested";
        if (!c.progress)
          return `Neutral · Hold ${contest!.rules.captureTurns} turns`;
        return (
          (g.claimants[g.cities.indexOf(c)] === 0
            ? "Your claim "
            : "Rival claim ") +
          Math.round(c.progress * 100) +
          "%"
        );
      }
      const payout =
        match && c.team === 0
          ? match.view.vpRate
          : turnIncome(g, contest!, c.team);
      if (c.progress > 0)
        return (
          (contested ? "Contested" : "Unguarded") +
          " · Neutral in " +
          Math.max(
            1,
            Math.ceil(
              contest!.rules.neutralTurns - (c.crownVacant ?? 0) / 10 - 1e-8,
            ),
          ) +
          "t · +" +
          payout +
          " VP"
        );
      if (contested) return "Contested · 0 VP";
      if (!contest!.network.connected.has(c.tile))
        return `Cut off · +${payout} VP`;
      const count = contest!.network.crownPartners.size;
      const route = count
        ? count + (count === 1 ? " route" : " routes")
        : "Supplied";
      return (c.team === 0 ? route + " · " : "") + "+" + payout + " VP";
    }
    const expandedFleet = !!contest?.options.trials && !training;
    const railRule = contest?.options.rail;
    const shotValues = railDamage(railRule);
    const effectLabel =
      railRule === "friendly"
        ? "Friendly fire"
        : railRule === "pulse"
          ? "Sensor pulse"
          : "Enemies only";
    const canal = g.cities.find((c) => c.canal);
    const featured = (tile: number) =>
      trading ||
      annihilation ||
      (expedition && contest.objectives[0]?.tile === tile) ||
      canal?.tile === tile ||
      (contest?.options.format === "crown" &&
        contest.objectives[0]?.tile === tile) ||
      (contest?.options.markers &&
        (contest?.objectives.some((c) => c.tile === tile) ||
          contest?.capitals.some((c) => c.tile === tile)));

    const el = (id: string) => document.getElementById(id)!;
    // A presentation choice only. Both seats keep exactly the same legal orders.
    let guided =
      !!contest &&
      !training &&
      (!!match || new URLSearchParams(location.search).get("guided") === "1");
    let showDetails = false;
    const compactOrders = () =>
      guided &&
      !showDetails &&
      scouting === null &&
      !aiming &&
      intent === "move";
    const touch = matchMedia("(pointer: coarse)");
    const director = combatCamera();
    el("visualSettings").hidden = !contest;
    const lightingControls = contest
      ? bindLightingPreferences({
          el,
          signal,
          touch: touch.matches,
          reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
          search: location.search,
        })
      : undefined;
    const view = board(
      g,
      undefined,
      lightingControls?.initial ?? null,
      (...args) => play(...args),
    );
    cleanups.push(() => view.dispose());
    lightingControls?.connect((options) => view.setCinematic(options));
    const {
      play,
      tone,
      updateMix,
      musicCommit,
      musicEvent,
      dispose: disposeAudio,
    } = gameAudio(view, el("audio"));
    cleanups.push(disposeAudio);
    const { element: resolution } = bindSelectPreference(
      el("renderLimit") as HTMLSelectElement,
      "renderLimit",
      signal,
    );
    resolution.onchange = () =>
      view.setResolutionLimit(Number(resolution.value));
    view.setResolutionLimit(Number(resolution.value));
    const { element: camera, saved: savedCamera } = bindSelectPreference(
      el("battleCamera") as HTMLSelectElement,
      "battleCamera",
      signal,
    );
    let cameraChosen = savedCamera;
    camera.onchange = () => {
      cameraChosen = true;
    };
    const lighting = el("visualStyle") as HTMLSelectElement;
    function defaultCamera() {
      if (!cameraChosen)
        camera.value =
          crown || (contest && lighting.value === "cinematic")
            ? "follow"
            : "manual";
    }
    lighting.addEventListener("change", defaultCamera, { signal });
    defaultCamera();
    const { element: speed } = bindSelectPreference(
      el("battleSpeed") as HTMLSelectElement,
      "battleSpeed",
      signal,
    );
    function manualCamera() {
      if (director.finishing || (match?.replaying ?? running()))
        director.interrupt();
    }
    el("minimap").addEventListener("pointerdown", manualCamera, {
      capture: true,
      signal,
    });
    el("minimap").addEventListener(
      "wheel",
      (e) => {
        if (e.deltaY) manualCamera();
      },
      { capture: true, signal },
    );
    el("root").addEventListener(
      "pointerdown",
      () => {
        if (director.finishing) director.interrupt();
      },
      { capture: true, signal },
    );
    const controls = el("simpleControls");
    const details = el("orderDetails");
    controls.hidden = !contest || !!training;
    controls.onclick = () => {
      guided = !guided;
      showDetails = false;
      el("gameMenu").hidePopover();
      refresh();
    };
    details.onclick = () => {
      showDetails = !showDetails;
      expires = 0;
      refresh();
    };
    if (g.op) {
      document.body.classList.add("operation");
      const rows: [string, Record<TargetClass, number>, number][] = [
        ["Cruiser", matchups.cruiser, 8],
        ["Destroyer", matchups.destroyer, 2],
        ["Sub · close", closeHit, 4],
        ["Sub · torpedo", matchups.submarine, 8],
        ["ASW drone", droneSpec.weapons, 0],
        ["Per fighter", matchups.carrier, 0],
      ];
      if (expandedFleet)
        rows.push(
          ["Frigate", matchups.frigate, 2],
          [
            "Battleship · anti-sub",
            { surface: 0, land: 0, submarine: matchups.battleship.submarine },
            4,
          ],
          [
            "Battleship · auto gun",
            { surface: secondaryGun.damage, land: 0, submarine: 0 },
            2,
          ],
          [
            "Battleship · railgun",
            {
              submarine: 0,
              surface: shotValues.direct,
              land: shotValues.direct,
            },
            12,
          ],
        );
      if (expandedFleet) rows.push(["Stealth bomber", bomberDamage, 0]);
      if (expandedFleet) rows.push(["Landing ship", matchups.landing, 2]);
      const hit = (n: number) =>
        n ? `<td>${n}</td>` : '<td class="none">—</td>';
      el("damageGuide").innerHTML =
        `<header class="static flex items-center justify-between"><h2 class="m-0 font-display text-[22px] leading-none font-semibold text-foam">Damage guide</h2><button popovertarget="damageGuide" popovertargetaction="hide" aria-label="Close" class="hud-btn grid size-7 place-items-center rounded-md text-[14px] text-mist hover:bg-deck hover:text-foam">✕</button></header>
  <h3>Damage per hit</h3>
  <table><thead><tr><th>Attacker</th><th>Ship</th><th>Land</th><th>Sub</th><th>Reload</th></tr></thead>
  <tbody>${rows.map(([name, d, delay]) => `<tr><th scope="row">${name}</th>${hit(d.surface)}${hit(d.land)}${hit(d.submarine)}<td class="none">${delay ? delay + "s" : "Flight"}</td></tr>`).join("")}</tbody></table>
  <p class="text-[12px] text-haze">— means it can't attack that target. Mobile AA fires automatically at aircraft and incoming missiles. Stationary units provide ${surfaceUnits.armor.sam!.stationaryPower} AA within ${surfaceUnits.armor.sam!.stationary} hexes, moving units ${surfaceUnits.armor.sam!.movingPower} AA within ${surfaceUnits.armor.sam!.moving}. Each battery has ${surfaceUnits.armor.sam!.shots} shots per turn shared across aircraft and missiles. Misses spend a shot. Each battery in range can try until one stops the missile (${surfaceUnits.armor.sam!.hitPercent.missile}% per shot). Embarked units count as ships and lose their cover radius. ${expandedFleet ? "Order fighter and bomber strikes separately. Interceptors defend by default or escort one wing within " + interceptorRange + " hexes. Escorts engage defending aircraft and cannot attack the target." : "Every ready strike aircraft in range joins the attack."} Damage scales with the aircraft that get through.</p>
  <p class="text-[12px] text-haze">ASW drones fly low over the waves (mountains block their sight) and hover after each action. Recall them or give another order. Buoys last 3 turns. They pinpoint ships and submarines across open water within ${buoyFixRadius} hexes, hear noise within ${buoyRadius}, loud submarines within 6 and active sonar within ${buoySignalRadius} (halved across low islets, blocked by mountains). Unjammed enemy frigates, destroyers, cruisers and battleships shoot drones down within 2 hexes, even under friendly air cover; surface ships apply fleet torpedo cover against drone torpedoes.</p>
  <h3>Fleet cover</h3><table><thead><tr><th>Ship</th><th>AA hit · HP</th><th>Missile</th><th>Torpedo</th></tr></thead><tbody>${(
    [
      "destroyer",
      "carrier",
      "cruiser",
      ...(expandedFleet
        ? (["frigate", "battleship", "supply", "landing"] as const)
        : []),
    ] as const
  )
    .map((k) => {
      const p = profiles[k]!;
      const spec = surfaceUnits[k];
      return `<tr><th>${spec.label}</th><td>${spec.aaHitPercent}% · ${spec.airDefense}</td><td>${p.missile}%</td><td>${p.torpedo}%</td></tr><tr><td colspan="4" class="guideRole">${roles[k]}</td></tr>`;
    })
    .join("")}</tbody></table>
  <h3>How cover works</h3>
  <p>Listed chances are base values. Spotting an attack early improves your odds. Ship radar provides active surface search and long-range air-search warning across open sightlines (blocked by mountains), while elevated AWACS sees over ridges and cuts through stealth bomber evasion. Moving (+1) and firing (+3) temporarily raise a ship’s signature. Interceptors scramble from multiple bases once an incoming raid is detected, and air superiority or supremacy shifts interception odds. Lasers, local ports and ships engage survivors. Active sonar, port sonar and sonobuoy fixes require open water (blocked by islands) and improve torpedo evasion.</p>
  <p>Frigates, destroyers and carriers share protection within 3 hexes. Each attacking fighter rolls separately against the strongest available conventional cover. A hit removes the listed HP. A miss does no damage. Each ship has ${shipShotsPerTurn} shots per turn shared between aircraft and missiles. A fleet AA hit turns back a fighter attacking a linked carrier. Block chances cap at 85%, rising to ${formationBonus.cap}% in formation and ${formationBonus.boostedCap}% with a fleet boost.</p><p>Boost defense adds 20 percentage points to both block chances and 5 AA for one turn. It recharges every three turns. Overlapping boosts share one bonus.</p>
  <p>Subs use close attacks within 3 hexes and torpedoes out to 15. Both need clear water. Close attacks reveal the sub. Long shots only extend passive warnings to ${launchWarningRadius} hexes for 10s. Dive in open ocean to fight only other submarines. Adjacent destroyers can spot deep subs and hit for 12 HP. Littoral subs use the Ship column once spotted.${expandedFleet ? " The battleship’s auto gun ignores all submarines. It fires within two hexes even while the railgun reloads. Hold fire silences it." : ""} Surface to attack ships or blockade.</p><p>${expandedFleet ? "Capturing a port earns participating crews 20 XP. Veteran crews at 40 XP gain 1 move. At 100 XP, cruisers and battleships gain 2 range, frigates gain 2 vision and carriers repair aircraft faster. Legendary carriers at 200 XP have 4 fighter slots." : "Ships earn 1 XP per damage dealt. Destroyers earn 20 XP for capturing a port. Veteran crews at 40 XP get 1 extra movement point per turn. Elite crews at 100 XP get 2 extra."}</p>`;
      el("objective").textContent = missions[g.op.mode].goal;
      el("logo").querySelector("span")!.textContent = "Far Straits";
      if (contest) {
        el("damageGuide").insertAdjacentHTML(
          "beforeend",
          `<p>${expandedFleet ? "Neutral ports require 150 capture strength, supplied enemy ports 300, plus up to 200 from intact walls. Wounded units contribute less. Isolation weakens resistance and after five turns the city becomes neutral." : "Walls extend capture to three turns."} A surface ship or landed Mobile AA within one hex of its own city reduces enemy capture to ${defendedCaptureRate * 100}% speed. Supplied walls automatically hit one surface ship within ${coastalGuns.range} hexes for ${coastalGuns.damage} damage each turn.</p>`,
        );
        if (expandedFleet)
          el("damageGuide").insertAdjacentHTML(
            "beforeend",
            `<h3>Railgun · ${effectLabel}</h3><p>Aim at a visible hex within ${railBaseRange} hexes. Ridges block the shot. Damage is ${shotValues.path} along the line, ${shotValues.splash} beside the target and ${shotValues.direct} at the center. A direct hit removes 60 wall HP. ${railRule === "friendly" ? "Manual fire can also hit friendly units and walls." : railRule === "pulse" ? "Units on both sides within two hexes (including mobile AA) are jammed for 6 seconds. Vision drops to 2, cover and laser odds are halved and rail, missile and torpedo attacks have a 50% chance to fail. Close attacks still work." : "Friendly units and walls are safe."}</p>`,
          );
        document.body.classList.add("domination");
        el("rulesButton").hidden = false;
        el("briefingButton").hidden = !!training;
        // PvP only sends discovered objectives. The map always has five.
        el("briefingFog").textContent = contest.options.markers
          ? "Gold tags mark all five star ports on the map and minimap, even in fog."
          : "Scout to find the five star ports hidden in the fog. Look for gold tags.";
        if (contest.options.format === "trade")
          el("briefingFog").textContent =
            "Five of nine ports sit between the reefs. Select your capital to see potential routes in gold. Protect the north and south passes.";
        if (contest.options.format === "crown")
          el("briefingFog").textContent =
            "Sail to the map center. The only scoring city lies on the central island.";
        if (canal)
          el("briefingFog").textContent =
            "Twin Locks controls the central shortcut. Neutral locks are open. Capture the port to divert rival ships and trade around the north or south cape.";
        if (expedition)
          el("briefingFog").textContent =
            "Your level 4 capital and two nearby ports fund reinforcements. Keep the forward port connected. Your lone submarine starts beyond Meridian.";
        if (annihilation)
          el("briefingFog").textContent =
            "Scout to discover ports. Once a fleet expands and falls back to one port, its last port is revealed.";
        if (survival) el("briefingFog").textContent = formatSurvivalBrief();
        if (admiral) el("briefingFog").textContent += " You’re facing Admiral.";
        if (!training && contest.round === 0) {
          const key =
            "tidefront.briefed" +
            (admiral ? ".admiral" : "") +
            (guided && !match ? ".practice" : "") +
            (canal ? ".canal" : "") +
            (contest.options.format && contest.options.format !== "domination"
              ? "." + contest.options.format
              : "");
          const seen = Option.getOrUndefined(readStorage(key)) === "1";
          if (!seen) writeStorage(key, "1");
          if (!seen) requestAnimationFrame(() => el("briefing").showPopover());
        }
        el("home").hidden = false;
        el("home").onclick = () => homeView();
        if (survival) {
          let zoneIndex = 0;
          el("red").onclick = () => {
            const count = Math.min(
              survival.zones.length,
              activeZoneCount(g.time),
            );
            if (!count) return;
            const zone = tiles[survival.zones[zoneIndex % count]];
            zoneIndex = (zoneIndex + 1) % count;
            manualCamera();
            view.recenter(zone.x, zone.z);
          };
        }
        el("logo").querySelector("span")!.textContent = survival
          ? "Last Stand"
          : "Archipelago";
      }
      document.title =
        "Tidefront · " +
        (survival ? formats.survival.title : missions[g.op.mode].title);
    }
    const benefits = {
      tower: `+${towerBonus} vision · Sonar radius 4`,
      walls: `${expandedFleet ? "100 HP" : "3-turn capture"} · Auto vs ships · ${coastalGuns.range} hexes`,
      battery: "Auto fire · 10 hexes · 2 turns",
      depot: "3 turns of reserves",
      market: contest ? "+2 on open trade routes" : "+4 on open trade routes",
      shipyard: contest
        ? "Ships −1 turn · +40 HP · Sonar 2"
        : "Ships −1 turn · +40 HP",
      aviation: contest ? "5–8 slots · Faster repair" : "Fighters ◆5 · ½ turn",
      factory: contest ? "+2 credits / turn" : "+3 credits / turn",
    };
    const benefit = (tile: number, k: keyof typeof benefits) =>
      k === "market" && contest && g.lanes.has(tile)
        ? "+2 trade · Lv 2+ partner bonus"
        : !g.lanes.has(tile) && k === "market"
          ? "Trade · full bonus to 4 routes"
          : !g.lanes.has(tile) && k === "depot"
            ? "+1 reserve turn per route"
            : benefits[k];
    const names = {
      tower: "Observation tower",
      walls: "Walls + coastal guns",
      repairWalls: "Repair walls",
      battery: "Missile battery",
      depot: "Supply depot",
      market: "Trade port",
      shipyard: "Shipyard",
      aviation: "Airfield works",
      factory: "Factory",
      submarine: "Submarine",
      supply: "Supply ship",
      landing: "Landing ship",
      frigate: "Frigate",
      battleship: "Battleship",
      cruiser: "Cruiser",
      armor: "Mobile AA",
      carrier: "Carrier",
      destroyer: "Destroyer",
      upgrade: "Upgrade",
      awacs: "AWACS",
      interceptor: "Interceptor",
      bomber: "Stealth bomber",
      fighter: g.op ? "Multirole fighter" : "Fighter",
    };
    let until: number | null = null;
    function durationLabel(seconds: number) {
      if (seconds % 10 === 5)
        return seconds === 5 ? "½ turn" : Math.floor(seconds / 10) + "½ turns";
      const turns = Math.ceil(seconds / 10 - 1e-7);
      return turns + (turns === 1 ? " turn" : " turns");
    }
    type Pick =
      | { tag: "unit"; id: number }
      | { tag: "city"; id: number }
      | { tag: "none" }
      | { tag: "ordered"; id: number };
    type Production = "units" | "industry" | "defense";
    let production: Production = "units";
    let branch: NonNullable<ReturnType<typeof unitBranch>> = "naval";
    let selected: Pick = { tag: "none" };
    /** A small HUD-style label for the route SVG, centred on (x, y). */
    const svgChip = (
      x: number,
      y: number,
      text: string,
      tone: "foam" | "mist" = "foam",
    ) => {
      const w = Math.round(text.length * 6.4 + 18);
      return (
        `<g transform="translate(${x} ${y})"><rect x="${-w / 2}" y="-11" width="${w}" height="22" rx="6" fill="#0e212c" fill-opacity=".92" stroke="#ffffff" stroke-opacity=".14"/>` +
        `<text y="4" text-anchor="middle" font-family="Inter, I, sans-serif" font-size="12" font-weight="500" fill="${tone === "foam" ? "#eee8d8" : "#92abb7"}">${text}</text></g>`
      );
    };
    /** Unit card header: name, HP numbers and a colour-coded hull bar. */
    const hullBar = (name: string, hp: number, max: number) => {
      const ratio = Math.max(0, Math.min(1, hp / max));
      const tone =
        ratio > 0.6 ? "bg-[#7fd6a8]" : ratio > 0.3 ? "bg-brass" : "bg-coral";
      return (
        '<div class="flex items-baseline justify-between gap-3">' +
        name +
        '<span class="font-sans text-[13px] font-medium tabular-nums text-foam">' +
        Math.ceil(hp) +
        '<span class="text-[12px] font-normal text-haze"> / ' +
        max +
        " HP</span></span></div>" +
        `<div role="meter" aria-label="Hull" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${Math.ceil(hp)}" class="my-0.5 h-1.5 overflow-hidden rounded-full bg-deck">` +
        `<div class="h-full rounded-full transition-[width] duration-300 ${tone}" style="width:${(ratio * 100).toFixed(1)}%"></div></div>`
      );
    };
    /** Renders one side of the top scoreboard: dot, name, VP and held stars. */
    const scoreSide = (
      node: HTMLElement,
      team: 0 | 1,
      name: string,
      points: number,
      stars: number | null,
    ) => {
      const part = (cls: string, text: string) => {
        const s = document.createElement("span");
        s.className = cls;
        s.textContent = text;
        return s;
      };
      if (campaign && contest) {
        const hold = contest.occupation[team];
        const unitCount =
          match?.view.unitCounts?.[
            team ? 1 - match.view.team : match.view.team
          ];
        const value = expedition
          ? (hold / 10).toFixed(1) + "/" + expeditionHoldTurns
          : String(unitCount ?? g.units.filter((a) => a.team === team).length);
        const label = expedition ? "turns" : "units";
        node.style.setProperty(
          "--race",
          String(expedition ? hold / (10 * expeditionHoldTurns) : 0),
        );
        node.setAttribute("aria-label", name + " " + value + " " + label);
        node.replaceChildren(
          part(
            "score-dot size-2 shrink-0 rounded-full " +
              (team ? "bg-coral" : "bg-ally"),
            "",
          ),
          part("score-name truncate text-xs text-mist", name),
          part("score-points text-lg tabular-nums text-foam", value),
          part("score-unit text-xs text-haze", label),
        );
        return;
      }
      const income =
        contest?.options.format === "trade" ||
        contest?.options.format === "crown";
      node.toggleAttribute("data-income", income);
      const pay = stars === null || income ? 0 : payout(stars);
      const perTurn =
        stars === null
          ? null
          : income && contest
            ? "+" +
              (match?.view.vpRate ?? turnIncome(g, contest, team)) +
              "/turn"
            : stars + "★" + (pay ? " +" + pay : "");
      // Progress toward the win target drives the phone score track.
      node.style.setProperty(
        "--race",
        String(Math.min(1, Math.max(0, points / winPoints))),
      );
      node.setAttribute(
        "aria-label",
        name +
          " " +
          points +
          " of " +
          winPoints +
          " VP" +
          (perTurn === null ? "" : " · " + perTurn.replace("★", " stars")),
      );
      node.replaceChildren(
        part(
          "score-dot size-2 shrink-0 rounded-full " +
            (team ? "bg-coral" : "bg-ally"),
          "",
        ),
        part(
          "score-name truncate font-sans text-[12.5px] font-medium text-mist",
          name,
        ),
        part(
          "score-points text-[22px] leading-none tabular-nums text-foam",
          String(points),
        ),
        part("score-unit font-sans text-[11px] font-normal text-haze", "VP"),
        ...(perTurn === null
          ? []
          : [
              part(
                "score-stars ml-1 font-sans text-[12px] font-medium text-brass",
                pay ? perTurn.replace(/ \+\d+$/, "") : perTurn,
              ),
              ...(pay
                ? [
                    part(
                      "score-pay -ml-1 font-sans text-[12px] font-medium text-brass",
                      " +" + pay,
                    ),
                  ]
                : []),
            ]),
      );
    };
    let selectionRound = -1;
    const unit = (p = selected) =>
      p.tag === "unit" ? g.units.find((u) => u.id === p.id) : undefined;
    const city = (p = selected) =>
      p.tag === "city" ? g.cities.find((c) => c.tile === p.id) : undefined;
    const planeGroundChanged = (f: { id: number; grounded: boolean }) => {
      const prev = match?.view.planes.find((p) => p.id === f.id);
      return prev !== undefined && prev.grounded !== f.grounded;
    };
    const running = () => until !== null;
    const locked = () => match?.locked ?? running();
    let lastEchoTurn = -1;
    el("reset").onclick = () => {
      noteRoute("restart");
      location.reload();
    };
    el("replay").onclick = () => {
      noteRoute("rematch");
      location.reload();
    };
    function zoomMap(factor: number, x?: number, y?: number) {
      if (factor === 1) return;
      manualCamera();
      view.magnify(factor, x, y);
      if (training?.index === 0 && training.navigation.panned && factor !== 1)
        training.navigation.zoomed = true;
    }
    function panMap(x: number, y: number) {
      if (!x && !y) return;
      manualCamera();
      view.pan(x, y);
      if (training?.index === 0) training.navigation.panned = true;
    }
    el("plus").onclick = () => zoomMap(1.3);
    el("minus").onclick = () => zoomMap(1 / 1.3);
    let note = "",
      expires = 0;
    function notify(text: string, error = false) {
      if (contest && locked() && !error) return;
      note = text;
      expires = performance.now() + 2700;
      tone(error ? 180 : 620, 0.16, 0.06, error ? 90 : 900);
    }
    let scouting: number | "patrol" | "buoy" | "torpedo" | null = null;
    let droneSlot = 0;
    let focusedDrone: number | null = null;
    const selectedHost = () =>
      selected.tag === "city" ? droneHost(g, cityBase(selected.id)) : unit();
    let pendingDroneRisk: DroneRisk | null = null;
    let aiming: CityStrike | null = null;
    // Keep this cursor after targeting so the same city's production still gets a stop.
    let strikeVisit: CityStrike | null = null;
    const strikeLabel = (kind: CityStrike) =>
      kind === "battery"
        ? "Missile strike"
        : kind === "bomber"
          ? "Bomber strike"
          : expandedFleet
            ? "Fighter strike"
            : "Air strike";
    function stopAiming() {
      aiming = null;
      expires = 0;
      refresh();
    }
    const renderHangar = hangar(
      g,
      el("hangar"),
      (message) => {
        notify(message);
        refresh();
      },
      (id) => {
        scouting = id;
        intent = "move";
        expires = 0;
        refresh();
      },
      (kind) => {
        strikeVisit = null;
        aiming = kind;
        production = "units";
        expires = 0;
        showReport(false);
        refresh();
      },
      (slot, kind) => {
        droneSlot = slot;
        pendingDroneRisk = null;
        scouting = kind;
        hover = null;
        expires = 0;
        intent = "move";
        showReport(false);
        refresh();
      },
      planeGroundChanged,
    );
    let intent: "move" | "attack" | "fleet" | "rail" = "move";
    function atSea(u: Unit) {
      return u.kind === "armor" && embarked(u);
    }
    function title(u: Unit) {
      return u.submerged
        ? "Submarine · Deep"
        : inShallows(u)
          ? "Submarine · Shallow"
          : atSea(u)
            ? "Mobile AA · Embarked"
            : names[u.kind];
    }
    function frameSelection(p: Pick) {
      // Wait for the new sheet layout and camera matrices after a Next action.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (selected !== p || locked()) return;
          const point = p.tag === "city" ? tiles[p.id] : unit(p);
          if (!point) return;
          if (!touch.matches) {
            const info = el("mapInfo").getBoundingClientRect();
            const screen = view.project(point.x, point.z);
            if (
              info.width &&
              screen.y + 64 > info.top &&
              screen.y - 32 < info.bottom &&
              screen.x + 110 > info.left &&
              screen.x - 110 < info.right
            )
              view.pan(info.left - 118 - screen.x, 0);
            return;
          }
          const sheet = el("unitWindow").getBoundingClientRect();
          const sidePanel = matchMedia(
            "(orientation: landscape), (min-width: 760px)",
          ).matches;
          const left = sidePanel ? sheet.right : 0;
          const bottom =
            sidePanel || !sheet.height ? innerHeight - 80 : sheet.top;
          const screen = view.project(point.x, point.z);
          if (
            screen.x < left + 48 ||
            screen.x > innerWidth - 48 ||
            screen.y < 108 ||
            screen.y > bottom - 55
          )
            view.pan(
              (left + innerWidth) / 2 - screen.x,
              (bottom + 64) / 2 - screen.y,
            );
        }),
      );
    }
    function choose(
      p: Pick,
      strike: CityStrike | null = null,
      focus: number | null = null,
    ) {
      // The final board is for looking only: nothing can be selected or ordered.
      if (revealing) return;
      showReport(false);
      manualCamera();
      if (
        p.tag !== selected.tag ||
        (p.tag !== "none" && selected.tag !== "none" && p.id !== selected.id)
      ) {
        showDetails = false;
        if (p.tag === "unit" || p.tag === "city") {
          if (!getSheet?.()) el("unitWindow").classList.remove("folded");
          if (focus === null) frameSelection(p);
        }
        // Phones: a new pick starts on its orders at peek, scrolled to the top.
        if (p.tag !== "none") getSheet?.()?.select();
      }
      strikeVisit = strike;
      aiming = strike;
      production = "units";
      scouting = null;
      pendingDroneRisk = null;
      intent = "move";
      const reason = !locked() && p.tag === "unit" && alerts.pending.get(p.id);
      if (p.tag === "unit" && reason) alerts.pending.delete(p.id);
      selected = p;
      focusedDrone = focus;
      selectionRound = contest?.round ?? -1;
      tone();
      expires = 0;
      if (reason) notify(title(unit(p)!) + " · " + reason);
      hover = null;
      refresh();
    }
    // An order receipt can show a route, but can never issue another command.
    function receipt(p = selected) {
      return p.tag === "ordered"
        ? g.units.find((a) => a.id === p.id)
        : undefined;
    }
    function rankLabel(u: Unit) {
      const level = rank(g, u);
      if (!g.rules.trials)
        return ["Crew", "Veteran +1 move", "Elite +2 moves"][level];
      if (!level) return "Crew";
      if (level === 1)
        return u.kind === "carrier"
          ? "Veteran · 3 fighters"
          : "Veteran · +1 move";
      const prefix = level === 2 ? "Elite" : "Legendary";
      switch (u.kind) {
        case "carrier":
          return (
            prefix + (level === 2 ? " · Faster deck repairs" : " · 4 fighters")
          );
        case "frigate":
          return prefix + " · +2 vision";
        case "battleship":
          return prefix + (level === 2 ? " · +2 range" : " · 10s reload");
        case "cruiser":
          return prefix + (level === 2 ? " · +2 range" : " · 6s reload");
        default:
          return (
            prefix +
            (canCapture(u) ? " · +" + level * 10 + "% capture" : " · +1 move")
          );
      }
    }
    function progress(a: Unit) {
      if (a.railTarget !== undefined) return "Railgun queued";
      if (a.blocked) return "Blocked";
      if (transfer(a))
        return transfer(a) === "boarding" ? "Boarding" : "Landing";
      if (a.path.length || a.target !== null) {
        if (!running()) return "Queued";
        if (a.path.length) return a.remaining <= 0 ? "Waiting" : "Moving";
        return "Attacking";
      }
      return "";
    }
    function missileNote(
      missiles: ReturnType<typeof fleetPreview>["missiles"],
    ) {
      if (!missiles.length) return "";
      const times = missiles.map((m) =>
        typeof m === "number"
          ? m + "s"
          : m === "ridge"
            ? "ridge limits range"
            : m,
      );
      return (
        " · " +
        (times.length === 1 ? "Missile " : "Missiles ") +
        times.join(", ")
      );
    }
    function finishOrder(u: Unit, details: string) {
      skipped.add("unit" + u.id);
      selected = { tag: "ordered", id: u.id };
      selectionRound = contest?.round ?? -1;
      intent = "move";
      hover = null;
      notify(details);
      refresh();
    }
    const skipped = new Set<string>();
    const alerts = new UnitAlerts();
    const drawMinimap = minimap(g, view, alerts);
    const alertButton = el("unitAlert") as HTMLButtonElement;
    alertButton.onclick = () => {
      const ship = unit() ?? receipt();
      if (!ship || !planning()) return;
      alerts.toggle(g, ship);
      const on = alerts.active(ship.id);
      if (!on) skipped.delete("unit" + ship.id);
      notify(
        on
          ? "Alert on · Skip until a new enemy appears nearby or this unit comes under attack."
          : "Alert off · Back in the turn queue.",
      );
      refresh();
    };
    let readyRound = -1;
    type Ready =
      | Extract<Pick, { tag: "unit" | "city" }>
      | { tag: "strike"; id: number; kind: CityStrike };
    const strikeKey = (tile: number, kind: CityStrike) =>
      "strike:" + tile + ":" + kind;
    const strikeKinds: readonly CityStrike[] = expandedFleet
      ? ["air", "bomber", "battery"]
      : ["air", "battery"];
    type StrikeTarget = Unit | NonNullable<ReturnType<typeof portTarget>>;
    type Openings = Record<CityStrike, StrikeTarget[]>;
    const openings = new Map<number, Openings>();
    const sites = ["runway", "walls"] as const;
    function portOpening(source: City | Unit, c: City, kind?: CityStrike) {
      if (!contest || training || c.team !== 1 || !seen(g, tiles[c.tile]))
        return;
      for (const site of sites) {
        const id = portTargetId(c.tile, site);
        if (canPortAttack(g, source, id, kind)) return portTarget(g, id);
      }
    }

    // Scan once per HUD refresh, sharing the same targets across the map,
    // hangar and Enter queue. Queued strikes stay available for retargeting.
    function refreshOpenings() {
      openings.clear();
      if (!contest || locked() || g.winner !== null) return;
      for (const c of g.cities) {
        if (c.team !== 0) continue;
        const targets: Openings = {
          air: [],
          bomber: [],
          battery: [],
        };
        for (const kind of strikeKinds) {
          if (cityReady(g, c, kind)) {
            targets[kind] = g.units.filter((t) => cityTarget(g, c, kind, t));
            // A port is one opportunity. Choose the actual site after inspecting it.
            for (const enemy of g.cities) {
              const port = portOpening(c, enemy, kind);
              if (port) targets[kind].push(port);
            }
          }
        }
        if (strikeKinds.some((kind) => targets[kind].length))
          openings.set(c.tile, targets);
      }
    }
    function hasStrike(tile: number) {
      const targets = openings.get(tile);
      if (!targets) return false;
      const orders = contest?.cityOrders.get(cityBase(tile));
      return strikeKinds.some(
        (kind) => targets[kind].length && !orders?.[kind],
      );
    }
    function readyList() {
      if (readyRound !== contest?.round) {
        skipped.clear();
        readyRound = contest?.round ?? -1;
      }
      const list: Ready[] = [];
      for (const u of g.units) {
        if (u.team || alerts.active(u.id)) continue;
        if (alerts.pending.has(u.id)) {
          list.push({ tag: "unit", id: u.id });
          continue;
        }
        if (
          u.leader !== null ||
          skipped.has("unit" + u.id) ||
          u.crossing ||
          u.blockading ||
          guarding(g, u) ||
          (expandedFleet
            ? u.kind === "carrier" &&
              flightsAt(g, u.id).some((f) => f.role === "strike")
            : g.air.flights.has(u.id)) ||
          u.remaining <= 0
        )
          continue;
        if (
          !u.blocked &&
          (u.path.length || u.target !== null || u.railTarget !== undefined)
        )
          continue;
        if (
          canCapture(u) &&
          g.cities.some(
            (c, i) =>
              c.progress &&
              g.claimants[i] === 0 &&
              Math.hypot(u.x - tiles[c.tile].x, u.z - tiles[c.tile].z) < 1.85,
          )
        )
          continue;
        list.push({ tag: "unit", id: u.id });
      }
      for (const c of g.cities) {
        if (c.team !== 0) continue;
        const targets = openings.get(c.tile);
        const orders = contest?.cityOrders.get(cityBase(c.tile));
        for (const kind of strikeKinds) {
          if (
            targets?.[kind].length &&
            !orders?.[kind] &&
            !skipped.has(strikeKey(c.tile, kind))
          )
            list.push({ tag: "strike", id: c.tile, kind });
        }
        const droneHostForCity = contest
          ? droneHost(g, cityBase(c.tile))
          : undefined;
        if (
          !skipped.has("city" + c.tile) &&
          ((c.jobs.length < buildSlots(c) &&
            (["armor", "upgrade", "fighter", "repairWalls"] as const).some(
              (kind) => canBuy(g, 0, c, kind),
            )) ||
            (droneHostForCity && canBuyDrone(g, droneHostForCity, 0)))
        )
          list.push({ tag: "city", id: c.tile });
      }
      return list;
    }
    const go = el("go") as HTMLButtonElement;
    const early = el("endEarly") as HTMLButtonElement;
    function planning() {
      return (
        !!contest &&
        !locked() &&
        g.winner === null &&
        scouting === null &&
        (!aiming || strikeVisit === aiming)
      );
    }
    function nextMove() {
      const current: Pick =
        selectionRound === contest?.round ? selected : { tag: "none" };
      const list = readyList().filter(
        (p) =>
          (p.tag === "unit" && alerts.pending.has(p.id)) ||
          (p.tag === "city" && strikeVisit !== null) ||
          p.tag !== current.tag ||
          p.id !== current.id,
      );
      // Keep the cursor in fleet/port order even after a purchase or move.
      const position = (p: Pick) =>
        p.tag === "none"
          ? -1
          : p.tag === "city"
            ? g.units.length + g.cities.findIndex((c) => c.tile === p.id)
            : g.units.findIndex((u) => u.id === p.id);
      const cursor = position(current);
      return {
        next:
          list.find((p) => p.tag === "unit" && alerts.pending.has(p.id)) ??
          list.find((p) => p.tag === "strike") ??
          (guided && contest?.round === 0 && current.tag === "none"
            ? list.find(
                (p) => p.tag === "unit" && unit(p)?.kind === "destroyer",
              )
            : undefined) ??
          list.find((p) => p.tag !== "strike" && position(p) > cursor) ??
          list[0],
        count: list.length,
      };
    }
    function advance(endWhenDone: boolean) {
      if (!planning()) return;
      const { next } = nextMove();
      if (!next) {
        if (endWhenDone) resolveTurn();
        return;
      }
      if (
        selectionRound === contest?.round &&
        ((selected.tag === "city" && !strikeVisit) || selected.tag === "unit")
      )
        skipped.add(selected.tag + selected.id);
      const p = next.tag === "unit" ? unit(next)! : tiles[next.id];
      view.center(p.x, p.z);
      if (next.tag === "strike") {
        skipped.add(strikeKey(next.id, next.kind));
        choose({ tag: "city", id: next.id }, next.kind);
      } else {
        skipped.add(next.tag + next.id);
        choose(next);
      }
    }
    go.onclick = () => (planning() ? advance(true) : resolveTurn());
    // A click outside the opening popover can also hit the End turn button underneath.
    let dismissingBriefing = false;
    early.onpointerdown = () => {
      dismissingBriefing = el("briefing").matches(":popover-open");
    };
    early.onclick = (event) => {
      if (event.detail && dismissingBriefing) return;
      resolveTurn();
    };
    // Keyboard panning shares the drag camera and runs on render time, even while planning.
    const arrows = new Set<string>();
    function panKeys(pixels: number) {
      const dx =
        Number(arrows.has("ArrowLeft")) - Number(arrows.has("ArrowRight"));
      const dy =
        Number(arrows.has("ArrowUp")) - Number(arrows.has("ArrowDown"));
      if (!dx && !dy) return;
      const step = pixels / Math.hypot(dx, dy);
      panMap(dx * step, dy * step);
      hover = null;
    }
    window.addEventListener("keyup", (e) => arrows.delete(e.key), { signal });
    window.addEventListener("blur", () => arrows.clear(), { signal });
    document.addEventListener("visibilitychange", () => arrows.clear(), {
      signal,
    });
    document.addEventListener("focusin", () => arrows.clear(), { signal });
    document.addEventListener("beforetoggle", () => arrows.clear(), {
      capture: true,
      signal,
    });
    let tabNavigation = false;
    window.addEventListener(
      "pointerdown",
      () => {
        tabNavigation = false;
      },
      { capture: true, signal },
    );
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Tab") tabNavigation = true;
        // Enter acknowledges the briefing without also advancing the turn.
        const briefing = el("briefing");
        if (
          e.key !== "Escape" &&
          e.key !== "Tab" &&
          briefing.matches(":popover-open")
        ) {
          if (e.key === "Enter") {
            if (!briefing.contains(e.target as Node)) {
              e.preventDefault();
              briefing.hidePopover();
            }
            return;
          }
          briefing.hidePopover();
        }
        if (e.key === "Escape") {
          if (document.querySelector(":popover-open,dialog[open]")) return;
          if (aiming) return stopAiming();
          if (intent === "rail") return choose(selected);
          if (selected.tag === "none") {
            // Without preventDefault the same Escape press light-dismisses it.
            e.preventDefault();
            el("gameMenu").showPopover();
            return;
          }
          choose({ tag: "none" });
          return;
        }
        if (
          !contest ||
          e.defaultPrevented ||
          e.isComposing ||
          e.ctrlKey ||
          e.metaKey ||
          e.altKey ||
          document.querySelector(":popover-open,dialog[open]") ||
          (e.target instanceof HTMLElement &&
            (e.target.isContentEditable ||
              e.target.closest("input,textarea,select,a") ||
              (tabNavigation && e.target.closest("button") && e.target !== go)))
        )
          return;
        if (e.key.startsWith("Arrow")) {
          e.preventDefault();
          if (!e.repeat) {
            arrows.add(e.key);
            panKeys(22);
          }
          return;
        }
        if (
          e.key === "Home" ||
          e.key === "+" ||
          e.key === "=" ||
          e.key === "-"
        ) {
          e.preventDefault();
          if (e.key === "Home") homeView();
          else zoomMap(e.key === "-" ? 1 / 1.3 : 1.3);
          hover = null;
          return;
        }

        if (
          e.key.toLowerCase() === "a" &&
          !alertButton.hidden &&
          !alertButton.disabled
        ) {
          e.preventDefault();
          if (!e.repeat) alertButton.click();
          return;
        }
        if (e.key === "Enter") {
          e.preventDefault();
          if (e.repeat) return;
          if (training) {
            go.click();
            return;
          }
          if (!planning()) return;
          if (e.shiftKey) resolveTurn();
          else advance(true);
        } else if (e.key.toLowerCase() === "n" && !e.repeat) {
          if (training) homeView();
          else advance(false);
        }
      },
      { signal },
    );
    function showReport(open: boolean) {
      el("events").hidden = !open;
      el("recap").setAttribute("aria-expanded", String(open));
    }
    el("recap").onclick = () => showReport(!!el("events").hidden);
    const snapshot = () => captureTurnSnapshot(g);
    let previousTurn: ReturnType<typeof snapshot> | undefined;
    function showDamage(hits: Damage[]) {
      const events = el("events");
      if (match) events.replaceChildren();
      for (const hit of hits) {
        const row = document.createElement("button");
        row.className = "damageEntry";
        const target = hit.target;
        const source = document.createElement("strong");
        source.textContent =
          formatParticipantName(hit.source, names) +
          (hit.method ? " · " + hit.method : "");
        const victim = document.createElement("span");
        victim.textContent =
          "→ " +
          formatParticipantName(target, names) +
          (target.kind === "port" ? " " + (hit.site ?? "walls") : "") +
          (hit.destroyed
            ? hit.site === "runway"
              ? " · grounded"
              : " · destroyed"
            : "");
        if (hit.lostDrones?.length)
          victim.textContent +=
            " · ASW drone" +
            (hit.lostDrones.length > 1 ? "s " : " ") +
            hit.lostDrones.map((id) => "#" + id).join(", ") +
            " lost with ship";
        const amount = document.createElement("b");
        amount.textContent = "−" + hit.amount + " HP";
        amount.className = target.own ? "taken" : "dealt";
        row.append(source, victim, amount);
        row.title = "Show impact on map";
        row.onclick = () => {
          view.center(hit.x, hit.z);
          choose(
            target.own &&
              target.kind === "unit" &&
              g.units.some((u) => !u.team && u.id === target.id)
              ? { tag: "unit", id: target.id }
              : { tag: "none" },
          );
        };
        events.append(row);
      }
      events.scrollTop = 0;
      const count = events.childElementCount;
      el("recap").hidden = !count;
      el("recap").textContent = "Log";
      el("recap").title = "Turn " + contest?.round + " · " + count + " events";
    }
    function recap() {
      const before = previousTurn;
      if (!before || !contest) return;
      previousTurn = undefined;
      const events = el("events");
      events.replaceChildren();
      for (const item of buildTurnRecapEntries({
        g,
        before,
        crown,
        crownLabel: crownStatus,
        names,
        pendingAlerts: alerts.pending,
      })) {
        const b = document.createElement("button");
        b.textContent = item.label + "  ↗";
        b.onclick = () => {
          view.center(item.point.x, item.point.z);
          choose(item.pick);
        };
        events.append(b);
        if (item.notification) notify(item.notification);
      }
      showDamage(g.damageLog?.[0] ?? []);
    }
    function resolveTurn() {
      if (locked() || g.winner !== null || (aiming && !strikeVisit)) return;
      strikeVisit = null;
      aiming = null;
      scouting = null;
      showReport(false);
      el("recap").hidden = true;
      if (match) {
        musicCommit();
        match.submit();
        return;
      }
      if (contest) g.damageLog = [[], []];
      // Local QA hook (?finish=N): decide a solo match without playing it out.
      if (contest && finish && !training && contest.round + 1 >= finish.turn)
        for (const t of finish.sides) contest.points[t] = winPoints;
      log?.("orders");
      logOpening = true;
      previousTurn = contest ? snapshot() : undefined;
      admiral?.commit();
      until = (Math.floor(g.time / 10) + 1) * 10;
      tone(320, 0.38, 0.09, 800);
      musicCommit();
      expires = 0;
      refresh();
    }
    let suggestedMarker = "";
    const marker = new Map<string, HTMLButtonElement>();
    const visibleById = new Map<number, Unit>();
    type Reserved = { x: number; y: number; w: number; h: number };
    const reserved: Reserved[] = [];
    type Badge = Reserved & {
      id: string;
      button: HTMLButtonElement;
      priority: number;
    };
    const badges: Badge[] = [];
    // Touch screens keep ship names clear of the score bar and the map rail
    // (home, minimap, log). Measure them outside the per-frame marker loop.
    let scoreBounds: DOMRect | undefined;
    let railBounds: DOMRect | undefined;
    const scorePanel = document.querySelector<HTMLElement>("#root > header")!;
    const railParts = [
      el("home").parentElement!,
      el("minimap").querySelector("button")!,
      el("cycle"),
    ];
    const measureChrome = () => {
      scoreBounds = scorePanel.getBoundingClientRect();
      const boxes = railParts
        .map((part) => part.getBoundingClientRect())
        .filter((box) => box.width && box.height);
      railBounds = boxes.length
        ? new DOMRect(
            Math.min(...boxes.map((b) => b.left)),
            Math.min(...boxes.map((b) => b.top)),
            Math.max(...boxes.map((b) => b.right)) -
              Math.min(...boxes.map((b) => b.left)),
            Math.max(...boxes.map((b) => b.bottom)) -
              Math.min(...boxes.map((b) => b.top)),
          )
        : undefined;
    };
    const measureScore = new ResizeObserver(measureChrome);
    [scorePanel, ...railParts, el("root")].forEach((part) =>
      measureScore.observe(part),
    );
    cleanups.push(() => measureScore.disconnect());
    function fits(a: Reserved, b: Reserved, margin = 3) {
      return (
        Math.abs(a.x - b.x) >= a.w + b.w + margin ||
        Math.abs(a.y - b.y) >= a.h + b.h + margin
      );
    }
    function layoutBadges() {
      // Keep anchor points fixed. Test full sizes for both labels before collapsing
      // either, so drawing order cannot make neighboring badges oscillate.
      // Index crowded fleets by screen row. A full badge extends 15px from
      // its center, plus at most 9px of clearance. Keep insertion order so
      // stacked labels still move around the same first obstacle.
      const dense = badges.length >= 48;
      const rows = new Map<number, Reserved[]>();
      const occupied = new Map<number, Reserved[]>();
      const placed = reserved.filter((r) => r.h === 22);
      function index(map: Map<number, Reserved[]>, r: Reserved) {
        const reach = r.h + 15 + 9;
        for (
          let i = Math.floor((r.y - reach) / 80);
          i <= Math.floor((r.y + reach) / 80);
          i++
        ) {
          const row = map.get(i);
          if (row) row.push(r);
          else map.set(i, [r]);
        }
      }
      if (dense) {
        for (const r of reserved) index(rows, r);
        for (const b of badges) index(rows, b);
        for (const r of placed) index(occupied, r);
      }
      function obstacles(r: Reserved) {
        return dense ? (occupied.get(Math.floor(r.y / 80)) ?? []) : placed;
      }
      badges.sort((a, b) => b.priority - a.priority);
      for (const b of badges) {
        const margin = compact.has(b.id) ? 9 : 3;
        const crowded =
          (!!contest && view.scale < 17 && b.priority !== 2) ||
          (!dense && reserved.some((r) => !fits(b, r, margin))) ||
          (dense ? rows.get(Math.floor(b.y / 80))! : badges).some(
            (r) => r !== b && !fits(b, r, margin),
          );
        if (crowded) compact.add(b.id);
        else compact.delete(b.id);
        b.button.classList.toggle("compact", crowded);
        const named = !!contest && !crowded && b.priority !== 2;
        b.button.classList.toggle("named", named);
        const grouped = b.button.dataset.flotilla !== undefined;
        let size = grouped
          ? { x: b.x, y: b.y - 2, w: 23, h: 13 }
          : crowded
            ? { x: b.x, y: b.y - 4, w: contest ? 19 : 16, h: 11 }
            : b;
        // Stacked coastal units can have their normal badge obscured by a port.
        // Use the nearest free edge on the same column, within 50px of the unit.
        const obstacle = obstacles(size).find((r) => !fits(size, r, 1));
        if (g.op && crowded && obstacle) {
          const above = { ...size, y: obstacle.y - obstacle.h - size.h - 3 };
          const below = { ...size, y: obstacle.y + obstacle.h + size.h + 3 };
          const anchor = b.y - 15 - view.scale * 0.85;
          const candidates = [above, below];
          if (grouped) {
            for (const dx of [-50, 50]) {
              const x = size.x + dx;
              if (x < size.w || x > innerWidth - size.w) continue;
              candidates.push({ ...size, x }, { ...above, x }, { ...below, x });
            }
          }
          const closest = candidates
            .sort(
              (a, b) =>
                Math.hypot(a.x - size.x, a.y - anchor) -
                Math.hypot(b.x - size.x, b.y - anchor),
            )
            .find(
              (p) =>
                Math.abs(p.y - anchor) < 50 &&
                obstacles(p).every((r) => fits(p, r, 1)),
            );
          if (closest) {
            size = closest;
            b.button.style.top = size.y - size.h + "px";
            if (grouped) b.button.style.left = size.x + "px";
          }
        }
        b.button.hidden =
          !grouped &&
          !!obstacle &&
          obstacles(size).some((r) => !fits(size, r, 1));
        if (!b.button.hidden) {
          if (dense) index(occupied, size);
          else placed.push(size);
        }
      }
    }
    const compact = new Set<string>();
    function pin(
      id: string,
      label: string,
      team: number,
      x: number,
      y: number,
      active: boolean,
      click: () => void,
      pct: number,
      level?: number,
      chartSymbol?: string,
    ) {
      let b = marker.get(id);
      if (!b) {
        b = document.createElement("button");
        b.onpointerenter = () => {
          if (intent !== "rail") return;
          const key = Number(id.slice(1));
          const hull = id.startsWith("u")
            ? g.units.find((v) => v.id === key)
            : undefined;
          hover = hull
            ? nearest(hull.x, hull.z)
            : id.startsWith("c")
              ? tiles[key]
              : null;
        };
        b.onpointerleave = () => {
          if (intent === "rail") hover = null;
        };
        marker.set(id, b);
        el("markers").append(b);
      }
      b.onclick = revealing
        ? () =>
            inspect({
              tag: id.startsWith("u") ? "unit" : "city",
              id: Number(id.slice(1)),
            })
        : click;
      b.toggleAttribute("data-suggested", id === suggestedMarker);
      const isUnit = id.startsWith("u");
      const className = label.startsWith("Flagship")
        ? "Carrier"
        : label.split(" · ")[0].split(" ★")[0];
      const w = chartSymbol
        ? isUnit
          ? 23
          : Math.max(14, chartSymbol.length * 3.7 + 7)
        : isUnit
          ? contest && !active
            ? Math.max(29, 3.4 * className.length + 12)
            : Math.max(29, 3.6 * label.length + 10)
          : Math.max(69, 4.5 * label.length + 40);
      // Slide labels that would straddle a screen edge back inside it, so a
      // ship or port near the border never shows a clipped name.
      const half = chartSymbol
        ? w
        : isUnit
          ? contest && !active
            ? 3.4 * className.length + 12
            : w
          : 3.8 * label.length + (level !== undefined ? 36 : 16);
      const width = innerWidth;
      if (x > -half && x < width + half && width > 2 * half + 12)
        x = Math.min(Math.max(x, half + 6), width - half - 6);
      if (
        touch.matches &&
        scoreBounds &&
        isUnit &&
        x + half > scoreBounds.left &&
        x - half < scoreBounds.right &&
        y < scoreBounds.bottom + 6
      ) {
        // Keep nearby names below the strip. Farther offscreen, leave the
        // label out of view until its ship comes into the viewport.
        y = y < scoreBounds.top ? -50 : scoreBounds.bottom + 6;
      }
      // Ship names hang below their hull, port tags float above the port.
      const [top, bottom] = isUnit ? [y + 7, y + 23] : [y - 34, y - 10];
      if (
        touch.matches &&
        railBounds &&
        x + half > railBounds.left - 4 &&
        x - half < railBounds.right &&
        top < railBounds.bottom &&
        bottom > railBounds.top
      ) {
        // Slide the tag left of the map rail rather than under it.
        x = railBounds.left - half - 6;
      }
      const center = y + (isUnit ? 15 : -22);
      if (isUnit)
        badges.push({
          x,
          y: center,
          w,
          h: 15,
          id,
          button: b,
          priority: active ? 2 : team === 0 ? 1 : 0,
        });
      else reserved.push({ x, y: center, w, h: 22 });
      const short = label.startsWith("Mobile AA")
        ? "AA"
        : label.includes("Carrier")
          ? "CV"
          : label.startsWith("Sub")
            ? "S"
            : label.startsWith("Cruiser")
              ? "CR"
              : label.startsWith("Battleship")
                ? "BB"
                : label.startsWith("Frigate")
                  ? "F"
                  : label.startsWith("Supply")
                    ? "SUP"
                    : label.startsWith("Assault")
                      ? "AS"
                      : "D";
      const str =
        label +
        (level !== undefined ? "<strong>LV " + level + "</strong>" : "") +
        (pct >= 0
          ? '<em style="width:' + Math.round(pct * 100) + '%"></em>'
          : "");
      if (b.dataset.text !== str || b.dataset.team !== String(team)) {
        if (
          contest &&
          !isUnit &&
          b.dataset.team !== undefined &&
          b.dataset.team !== "0" &&
          team === 0
        ) {
          b.animate(
            [
              { filter: "brightness(2.2)", boxShadow: "0 0 0 3px #ffdc83" },
              { filter: "brightness(1)", boxShadow: "0 0 0 18px transparent" },
            ],
            { duration: 1200 },
          );
        }
        b.dataset.team = String(team);
        b.innerHTML = str;
        if (isUnit && (team === 0 || team === 1)) {
          const symbol = document.createElement("span");
          symbol.className = "team-symbol";
          symbol.setAttribute("aria-hidden", "true");
          b.append(symbol);
        }
        b.dataset.text = str;
        b.title = label;
        const status =
          label.includes("Blocked") ||
          label.includes("Detected") ||
          label.includes("Alert!")
            ? "!"
            : label.includes("Queued")
              ? "✓"
              : "";
        const target = label.match(/#\d+$/)?.[0];
        b.dataset.short =
          target ?? (contest && short === "S" ? "Sub" : short) + status;
        b.dataset.name = target ?? className + (status ? " " + status : "");
        const owner = isUnit
          ? team === 0
            ? "Your unit"
            : team === 1
              ? "Enemy unit"
              : ""
          : contest
            ? team === 0
              ? "Your city"
              : team === 1
                ? "Enemy city"
                : "Neutral city"
            : "";
        if (owner) b.title = owner + " · " + label;
        b.setAttribute(
          "aria-label",
          label +
            (level ? " level " + level : "") +
            (owner ? " · " + owner : ""),
        );
      }
      b.className =
        "pin " +
        (isUnit ? "unit " : "city ") +
        (["blue", "red"][team] || "neutral") +
        (active ? " sel" : "") +
        (compact.has(id) ? " compact" : "");
      if (chartSymbol) {
        if (isUnit) b.dataset.flotilla = chartSymbol;
        else b.dataset.chartPort = chartSymbol;
      } else if (isUnit) delete b.dataset.flotilla;
      else delete b.dataset.chartPort;
      b.style.width = 2 * w + "px";

      b.style.left = x + "px";
      b.style.top = y + "px";
      return "";
    }
    function sendDrone(kind: DroneOrderKind, slot: number, tile: number) {
      if (locked()) return notify("Orders open at the end of this turn.", true);
      const ship = selectedHost();
      if (!ship) return;
      const result = executeDroneOrder(
        g,
        ship,
        kind,
        slot,
        tile,
        pendingDroneRisk,
      );
      switch (result._tag) {
        case "Invalid":
          return notify(result.message, true);
        case "ConfirmRisk":
          pendingDroneRisk = result.risk;
          return notify(result.message, true);
        case "Queued":
          pendingDroneRisk = null;
          choose(selected, null, focusedDrone);
          notify("ASW drone " + (slot + 1) + " · Order queued");
          return;
        case "Rejected":
          return;
      }
    }
    function sendScout(tile: number) {
      if (scouting === null || locked()) return;
      if (typeof scouting === "string")
        return sendDrone(scouting, droneSlot, tile);
      const plane = g.air.fighters.find((f) => f.id === scouting);
      if (plane && isSupportAir(plane.model)) {
        const home = basePosition(g, plane.home);
        if (
          home &&
          patrolIssue(scoutPosition(g, plane) ?? home, home, tiles[tile]) ===
            "base"
        )
          return notify(
            "Stay within " + patrolLimit + " hexes of the home base.",
            true,
          );
        if (!moveAwacs(g, plane, tile))
          return notify(
            "Choose a patrol point within " +
              patrolRange +
              " hexes. Check airfield supply before launch.",
            true,
          );
        choose(selected);
        notify("AWACS patrol set · " + awacsSight + " hex vision on arrival");
        return;
      }
      if (!scout(g, scouting, tile))
        return notify("Choose a hex inside the gold circle.", true);
      choose({ tag: "none" });
      notify("Scout dispatched · Run time to reveal the route.");
    }
    function holdTime(c: City, u: Unit) {
      if (c === crown)
        return `Hold alone for ${contest!.rules.captureTurns} turns total. Leave a defender to keep it.`;
      if (!expandedFleet)
        return "Hold uncontested for " + captureDuration(c) / 10 + " turns";
      if (!seen(g, tiles[c.tile])) return "Scout to see resistance";
      const strength = captureStrength(u);
      return (
        Math.ceil(strength) +
        " strength · " +
        captureResistance(c).toFixed(0) +
        " needed"
      );
    }
    function target(tile: number) {
      if (aiming)
        return notify("Choose a highlighted enemy unit or press Esc.", true);
      if (scouting !== null) return sendScout(tile);
      if (focusedDrone !== null) return sendDrone("patrol", focusedDrone, tile);
      const u = unit();
      if (locked()) return notify("Orders open at the end of this turn.", true);
      if (!u) {
        if (receipt()) return;
        choose({ tag: "none" });
        return;
      }
      if (intent === "rail") {
        if (!queueRail(g, u, tiles[tile]))
          return notify(
            "Choose a visible hex in range. Mountains block the shot.",
            true,
          );
        return finishOrder(
          u,
          "Railgun queued · " + effectLabel + " · End turn to fire",
        );
      }
      if (intent !== "move")
        return notify("Choose a red unit to attack, or click Move.", true);
      const seatIntel = g.op.seats[0].intel;
      const dest = g.cities.find(
        (c) => c.tile === tile && (seatIntel.ports.has(tile) || featured(tile)),
      );
      if (!order(g, u.id, tile)) {
        if (
          u.kind === "armor" &&
          tiles[tile] &&
          isPeak(tiles[tile]) &&
          seatIntel.chart.has(tile)
        )
          return notify(
            "Mobile AA units cannot cross peaks. Try a lower pass.",
            true,
          );
        if (dest && isNavalCapturer(u.kind)) {
          const p = tiles[dest.tile];
          if (Math.hypot(p.x - u.x, p.z - u.z) < 1.85) {
            if (u.leader !== null) setLeader(g, u, null);
            u.path = [];
            u.target = null;
            return finishOrder(
              u,
              "Holding " + dest.name + " · " + holdTime(dest, u),
            );
          }
          return notify(
            "Harbor blocked · Clear an adjacent sea hex first.",
            true,
          );
        }
        return notify("Already there or no free route.", true);
      }
      const destination = !seatIntel.chart.has(tile)
        ? "Explore uncharted waters"
        : (dest?.name ?? u.path.length + " hexes");
      const lane =
        (u.kind === "destroyer" ||
          u.kind === "frigate" ||
          u.kind === "submarine") &&
        g.lanes
          ? [...tradeRoutes(g)].find(
              (l) =>
                (!contest || !l.team || seatIntel.ports.has(l.port)) &&
                seatIntel.chart.has(tile) &&
                l.path.includes(tile),
            )
          : undefined;
      const action = lane
        ? (u.kind === "submarine"
            ? "Move to "
            : lane.team
              ? "Raid "
              : "Guard ") +
          (g.cities.find((c) => c.tile === lane.port)?.name ?? "mobile") +
          " supply route"
        : dest && canCapture(u)
          ? "Capture " + dest.name + " · " + holdTime(dest, u)
          : dest
            ? "Sail to " +
              dest.name +
              " · " +
              names[u.kind] +
              " cannot capture ports"
            : names[u.kind] + " → " + destination;
      finishOrder(
        u,
        u.path.length
          ? action +
              " · " +
              (u.target !== null
                ? "Target kept · Fires in range"
                : running()
                  ? "Order accepted"
                  : "Queued · End turn to move")
          : "Holding position",
      );
    }
    function cityClick(id: number) {
      if (intent === "rail") return target(id);
      if (scouting !== null) return sendScout(id);
      const c = g.cities.find((c) => c.tile === id)!;
      const ship = unit();
      if (
        contest &&
        !training &&
        !locked() &&
        seen(g, tiles[id]) &&
        c.team === 1 &&
        (aiming ||
          !ship ||
          (intent === "attack" &&
            (ship.kind === "carrier" || ship.kind === "cruiser")))
      )
        return inspectEnemyPort(c);
      if (aiming)
        return notify("Choose a highlighted enemy unit or port.", true);
      if (unit() && c.team !== 0) target(id);
      else if (c.team === 0) choose({ tag: "city", id });
      else if (!receipt())
        notify(
          (expandedFleet
            ? "Select a mobile AA, frigate or destroyer, then click "
            : "Select a blue Mobile AA or Destroyer, then click ") +
            c.name +
            " to capture it.",
          true,
        );
    }
    function inspectEnemyPort(c: City) {
      const panel = el("portStrike");
      const kind = aiming;
      const source = kind ? city() : unit();
      const sky = airspaceAt(g, tiles[c.tile]);
      el("portStrikeName").textContent = c.name + " · Lv " + c.level;
      el("portAirspace").textContent = sky.label;
      el("portCoverage").textContent =
        "Known cover · You " +
        sky.friendly +
        " / Rival " +
        sky.enemy +
        " · Port AA " +
        cityAA(c);
      el("portInstruction").textContent = !source
        ? "Choose a cruiser, carrier or city strike to attack this port."
        : portOpening(source, c, kind ?? undefined)
          ? "Choose a target for " +
            ("tile" in source ? source.name : title(source)) +
            "."
          : "No target in range for this order.";
      for (const site of sites) {
        const id = portTargetId(c.tile, site);
        const runway = site === "runway";
        const exists = runway ? c.level >= 2 : c.buildings.includes("walls");
        const hp = runway ? runwayHP(c) : wallHP(c);
        el("hp-" + site).textContent = !exists
          ? "Not built"
          : (runway && runwayClosed(c) ? "Closed · " : "") +
            Math.ceil(hp) +
            " / 100 HP";
        const button = el("strike-" + site) as HTMLButtonElement;
        button.disabled =
          !source || !canPortAttack(g, source, id, kind ?? undefined);
        button.onclick = () => {
          panel.hidePopover();
          if (
            !source ||
            locked() ||
            !canPortAttack(g, source, id, kind ?? undefined)
          )
            return notify("Target unavailable.", true);
          const message = "Strike queued → " + c.name + " · " + site;
          if ("tile" in source) {
            if (!kind || !orderCityStrike(g, source, kind, id))
              return notify("Strike unavailable.", true);
            skipped.delete(strikeKey(source.tile, kind));
            aiming = null;
            notify(message + escortNote(source, kind, tiles[c.tile]));
            refresh();
          } else {
            if (!orderPortAttack(g, source, id))
              return notify("Strike unavailable.", true);
            setDefense(g, source, false);
            finishOrder(source, message);
          }
        };
      }
      // The touch board dispatches badge.click() inside a captured pointerup.
      // Opening synchronously lets that same gesture dismiss the new popover.
      requestAnimationFrame(() => {
        if (!signal.aborted && panel.isConnected && !locked())
          panel.showPopover();
      });
    }
    el("routes").addEventListener(
      "pointerdown",
      (event) => {
        if (event.button === 0 && event.target instanceof Element)
          routeTap(event.target);
      },
      { signal },
    );
    function routeTap(element: Element) {
      if (locked()) return;
      const enemyDrone = element.closest<SVGElement>("[data-enemy-drone]");
      if (enemyDrone && !aiming && scouting === null) {
        const hp = enemyDrone.dataset.hp;
        notify(
          `Enemy ASW drone${hp ? " · " + hp + " HP" : ""} · Vision ${droneSight} · Torpedo ${droneTorpedoRange} hexes`,
        );
        return;
      }
      const drone = element.closest<SVGElement>("[data-drone]");
      if (drone && !aiming && scouting === null) {
        const id = Number(drone.dataset.drone),
          slot = Number(drone.dataset.slot);
        const host = droneHost(g, id);
        if (
          !host ||
          host.team ||
          dronesAt(g, host.id)[slot]?.state.mode !== "patrol"
        )
          return;
        choose(
          id < 0
            ? { tag: "city", id: cityTileOfBase(id) }
            : { tag: "unit", id },
          null,
          slot,
        );
        getSheet?.()?.openPlanes();
        return;
      }
      const label = element.closest<SVGElement>("[data-awacs]");
      if (label && !aiming && scouting === null) {
        const plane = g.air.fighters.find(
          (f) => f.id === Number(label.dataset.awacs),
        );
        if (!plane?.orbit || owner(g, plane.home) !== 0) return;
        choose(
          plane.home < 0
            ? { tag: "city", id: cityTileOfBase(plane.home) }
            : { tag: "unit", id: plane.home },
        );

        scouting = plane.id;
        refresh();
        return;
      }
      const arrow = element.closest<SVGGElement>("[data-city-preview]");
      const kind = arrow?.dataset.cityPreview;
      const id = Number(arrow?.dataset.targetId);
      if (
        id < 0 &&
        (kind === "air" || kind === "bomber" || kind === "battery")
      ) {
        const port = portTarget(g, id);
        const origin = city();
        if (port && origin && canPortAttack(g, origin, id, kind)) {
          aiming = kind;
          refresh();
          cityClick(port.city.tile);
        }
        return;
      }
      const t = g.units.find((v) => v.id === id);
      const c = city();
      if (
        !c ||
        !t ||
        (kind !== "air" && kind !== "bomber" && kind !== "battery") ||
        !cityReady(g, c, kind) ||
        !cityTarget(g, c, kind, t)
      )
        return;

      aiming = kind;
      unitClick(t);
    }
    function escortNote(
      c: City,
      kind: CityStrike,
      target: { x: number; z: number },
    ) {
      if (!expandedFleet || kind === "battery") return "";
      const base = cityBase(c.tile);
      const escorts = strikeEscorts(g, base, kind, target);
      if (!escorts.length)
        return strikeEscorts(g, base, kind).length
          ? " · Beyond escort range"
          : "";
      return (
        " · " + escorts.length + (escorts.length === 1 ? " escort" : " escorts")
      );
    }
    function unitClick(u: Unit) {
      if (intent === "rail") return target(nearest(u.x, u.z).id);
      const c = city();
      if (aiming && c) {
        if (locked() || !orderCityStrike(g, c, aiming, u.id))
          return notify(
            u.kind === "submarine" && !inShallows(u)
              ? "City strikes can only hit a spotted submarine in littoral water."
              : "Choose a highlighted enemy in range.",
            true,
          );
        // The order itself suppresses this stop. Cancelling it should restore the stop.
        skipped.delete(strikeKey(c.tile, aiming));
        const label = strikeLabel(aiming);
        const escort = escortNote(c, aiming, u);
        aiming = null;
        notify(
          c.name +
            " · " +
            label +
            " queued → " +
            title(u) +
            " #" +
            u.id +
            escort,
        );
        refresh();
        return;
      }
      if (scouting !== null) return sendScout(nearest(u.x, u.z).id);
      if (focusedDrone !== null && u.team === 1) {
        if (locked())
          return notify("Orders open at the end of this turn.", true);
        if (!droneDamage(u))
          return notify("Choose a ship or submarine in the water.", true);
        return sendDrone("torpedo", focusedDrone, nearest(u.x, u.z).id);
      }
      if (u.team === 0) choose({ tag: "unit", id: u.id });
      else {
        if (c && contest && !locked())
          return notify(
            strikeKinds.some((k) => openings.get(c.tile)?.[k].includes(u))
              ? "Click an arrowhead to queue a strike, or choose a strike in the city panel."
              : "This city has no available strike against that target.",
          );
        const source = unit();
        if (!source) return notify("Select a blue unit first.", true);
        if (locked()) return notify("Orders open when this turn ends.", true);
        if (intent === "fleet") {
          const note = missileNote(fleetPreview(g, source, u).missiles);
          const ships = fleetAttack(g, source, u);
          if (!ships.length)
            return notify("No fleet member can attack this turn" + note, true);
          for (const ship of ships) skipped.add("unit" + ship.id);
          return finishOrder(
            ships.includes(source) ? source : ships[0],
            "Fleet attack · " +
              ships.length +
              (ships.length === 1 ? " ship targeting " : " ships targeting ") +
              title(u) +
              note +
              " · Formation held",
          );
        }
        if (source.kind === "armor")
          return notify(
            "Mobile AA automatically engages aircraft and incoming missiles.",
            true,
          );
        if (source.kind === "supply")
          return notify(
            "Supply ships support the fleet and cannot attack.",
            true,
          );
        if (!canHit(source, u))
          return notify(
            source.submerged
              ? "Surface first to attack ships."
              : u.submerged
                ? "Deep sub · Requires a submarine or a destroyer within 1 hex."
                : u.kind === "submarine"
                  ? "Only destroyers, submarines, close battleships and ASW drones can attack open-water submarines."
                  : "Submarines cannot attack units on land.",
            true,
          );
        if (source.kind === "carrier" && !available(g, source.id).length)
          return notify(
            interceptors(g, source.id).length
              ? "Interceptors defend, escort and scout · Transfer multiroles here to strike."
              : stationed(g, source.id).some((f) => f.model === "multirole")
                ? "No ready fighters · Check flight deck."
                : "No fighters · Transfer fighters from an airfield first.",
            true,
          );
        if (guarding(g, source) && intent !== "attack")
          return notify(
            "Air defense active. Choose " +
              strikeLabel("air") +
              " first to change missions.",
            true,
          );
        if (source.stance === "hold" && intent !== "attack")
          return notify(
            "Holding fire. Choose " + special(source) + " first to override.",
            true,
          );
        if (source.kind === "submarine" && !openWater(g.grid, source, u))
          return notify("No clear water path · Choose another angle.", true);
        if (!engage(g, source.id, u.id))
          return notify("No route into range.", true);
        setDefense(g, source, false);
        finishOrder(
          source,
          source.targetMode !== "pursue"
            ? (source.blockading === "area"
                ? "Area blockade maintained · "
                : source.path.length
                  ? "Course kept · "
                  : "Holding position · ") +
                title(u) +
                " targeted · Fires when in range"
            : (source.path.length ? "Closing on " : "Attacking ") +
                names[u.kind] +
                (running() ? "" : " · End turn to attack"),
        );
      }
    }
    function projected(u: Unit) {
      const p = view.position(u);
      return view.project(
        p.x,
        p.z,
        u.kind === "armor" ? view.groundHeight(p.x, p.z) : 0,
      );
    }
    function special(u: Unit) {
      if (u.submerged) return "Attack sub";
      return u.kind === "carrier"
        ? strikeLabel("air")
        : u.kind === "cruiser"
          ? "Missile strike"
          : "Attack";
    }
    const showCommands = mountCommands(el("actions"));
    let lastActions = "";
    function actions() {
      const c = city(),
        u = unit();
      const empty = u?.kind === "carrier" && !available(g, u.id).length;
      const targets = aiming && c ? (openings.get(c.tile)?.[aiming] ?? []) : [];
      const members = u && g.op ? formation(g, u) : [];
      const candidates =
        u && g.op
          ? g.units
              .filter((v) =>
                u.kind === "carrier"
                  ? canJoin(v, u)
                  : canJoin(u, v) && formation(g, v).length < stations.length,
              )
              .sort(
                (a, b) =>
                  Math.hypot(a.x - u.x, a.z - u.z) -
                  Math.hypot(b.x - u.x, b.z - u.z),
              )
              .slice(0, stations.length - members.length)
          : [];
      const compact = compactOrders();
      const key = [
        compact,
        members.map((v) => [
          v.id,
          v.radarOff,
          v.sonar,
          v.sonarUntil > g.time,
          screening(g, v),
          v.radarReady > g.time,
        ]),
        u?.radarOff,
        u && u.radarReady > g.time,
        u && blockadeRadius(g, u),
        candidates.map((v) => v.id),
        u?.leader,
        c && tradePartners(g, c),
        c && recoveryTurns(g, c),
        aiming,
        targets.map((t) => [
          t.id,
          "site" in t ? t.city.name : t.hp,
          c && aiming && escortNote(c, aiming, t),
        ]),
        scouting,
        droneSlot,
        focusedDrone,
        c &&
          branch === "air" &&
          JSON.stringify([
            dronesAt(g, cityBase(c.tile)),
            c.runwayCratered,
            g.cities.map((v) => v.buyDrone),
          ]),
        empty,
        c && slotCount(g, cityBase(c.tile)),
        c && supportFull(g, cityBase(c.tile)),
        c?.tile,
        c?.level,
        c && g.lanes.has(c.tile),
        c?.buildings.join(","),
        c?.wallHP,
        c && c.progress > 0,
        production,
        branch,
        c && contest?.rushed.has(c.tile),
        c?.jobs.map(rushCost),
        c?.jobs.map((j) => Math.ceil(j.remaining)),
        c?.jobs.map((j) => j.kind).join(","),
        u && u.hp < u.max,
        u && u.acted,
        u && u.hp < u.max && repairSite(g, u).amount,
        u?.submerged,
        u && inShallows(u),
        u?.kind === "submarine" && visible(g, u, 1),
        u?.blockading,
        u && nearLane(g, u),
        c && supplied(g, c),
        u?.id,
        receipt()?.id,
        u?.stance,
        u?.sonar,
        u && screening(g, u),
        u && Math.ceil((u.screenReady - g.time) / 10),
        u && g.time < u.sonarUntil,
        u && guarding(g, u),
        u && atSea(u),
        u && transfer(u),
        u?.target,
        u?.railTarget,
        u?.jammedUntil,
        u?.kind === "battleship" && railReach(u),
        u?.kind === "battleship" && Math.ceil(Math.max(0, u.reloadAt - g.time)),
        !!u?.path.length,
        locked(),
        intent,
        availableGold(g, 0),
        "turn",
      ].join("/");
      if (key === lastActions) return;
      lastActions = key;
      const dock = !!(
        g.op &&
        c &&
        !aiming &&
        scouting === null &&
        focusedDrone === null
      );
      el("actions").closest("footer")!.classList.toggle("cityDock", dock);
      const rows: Command[] = [];
      let sensors: Picker | undefined;
      let stance: Picker | undefined;
      let advanced = false;
      // Labels arrive as "Name<small>detail</small>"; the window shows the
      // detail on the right edge of the row.
      function command(
        label: string,
        fn: () => void,
        disabled = false,
        tone: Tone | "" = "",
      ): Command {
        const [name, detail = ""] = label.split("<small>");
        const detailText = detail.replace("</small>", "");
        return {
          label: name,
          ...(detailText ? { detail: detailText } : {}),
          run: fn,
          disabled: locked() || disabled,
          ...(tone ? { tone } : {}),
        };
      }
      function add(
        label: string,
        fn: () => void,
        disabled = false,
        tone: Tone | "" = "",
      ) {
        const b = command(label, fn, disabled, tone);
        if (compact && advanced) return b;
        if (training && u && !c && scouting === null) {
          const action = b.label;
          if (
            action !== "Move" &&
            !(training.index === 2 && action === "Form fleet") &&
            !(training.index === 4 && action.startsWith("Air strike"))
          )
            return b;
        }
        rows.push(b);
        return b;
      }
      showCommands(build());
      function build():
        | Port
        | {
            kind: "orders";
            rows: Command[];
            sensors?: Picker;
            stance?: Picker;
          } {
        const orders = () => ({
          kind: "orders" as const,
          rows,
          ...(sensors ? { sensors } : {}),
          ...(stance ? { stance } : {}),
        });
        if (aiming && c) {
          add("Cancel targeting", stopAiming);
          for (const t of targets.slice(0, 4)) {
            if ("site" in t) {
              add(
                t.city.name + "<small>Choose site</small>",
                () => cityClick(t.city.tile),
                false,
                "attacking",
              );
              continue;
            }
            add(
              title(t) +
                " #" +
                t.id +
                "<small>" +
                Math.ceil(t.hp) +
                " HP" +
                escortNote(c, aiming, t) +
                "</small>",
              () => unitClick(t),
              false,
              "attacking",
            );
          }
          return orders();
        }
        if (typeof scouting === "string") {
          add("Cancel", () => choose(selected, null, focusedDrone));
          return orders();
        }
        if (scouting !== null) {
          add(
            g.air.fighters.some((f) => f.id === scouting && f.model === "awacs")
              ? "Cancel patrol"
              : "Cancel scout",
            () => choose(selected),
          );
          return orders();
        }
        if (focusedDrone !== null) {
          add(c ? "Select port" : "Select ship", () => choose(selected));
          return orders();
        }
        if (c) {
          const buildings = production !== "units";
          const port: Port = {
            kind: "port",
            tabs: [],
            categories: [],
            ...(contest && !buildings ? { branch } : {}),
            jobs: [],
            items: [],
          };
          if (g.op && (!training || (training.index === 1 && c.level >= 3))) {
            const tab = (
              label: string,
              mode: Production,
              active: boolean,
              nextBranch = branch,
            ): Command => ({
              ...command(label, () => {
                production = mode;
                branch = nextBranch;
                expires = 0;
                refresh();
              }),
              pressed: active,
            });
            port.tabs.push(
              tab("Units", "units", !buildings),
              tab("Buildings", buildings ? production : "industry", buildings),
            );
            if (!buildings && contest && !training)
              port.categories = (["naval", "air", "land"] as const).map(
                (option) =>
                  tab(
                    option[0].toUpperCase() + option.slice(1),
                    "units",
                    branch === option,
                    option,
                  ),
              );
            if (buildings) {
              if (contest)
                port.categories = [
                  tab("Industry", "industry", production === "industry"),
                  tab("Defense", "defense", production === "defense"),
                ];
              for (const kind of specialties) {
                if (training && kind !== "shipyard" && kind !== "walls")
                  continue;
                if (
                  !contest &&
                  (kind === "tower" || kind === "battery" || kind === "walls")
                )
                  continue;
                const defensive =
                  kind === "tower" ||
                  kind === "walls" ||
                  kind === "battery" ||
                  (!!contest && kind === "depot");
                if (defensive !== (production === "defense")) continue;
                if (
                  kind === "walls" &&
                  c.buildings.includes(kind) &&
                  wallHP(c) < 100
                ) {
                  const queued = c.jobs.some((j) => j.kind === "repairWalls");
                  const { paid } = quote(g, c, "repairWalls");
                  const gain = Math.min(
                    100 - wallHP(c),
                    paid * wallHPPerCredit,
                  );
                  const repair = command(
                    names.repairWalls,
                    () => {
                      if (!buy(g, c.tile, "repairWalls"))
                        return notify("Cannot repair walls here.", true);
                      match?.recordBuy(c.tile, "repairWalls");
                      notify("Wall repairs queued at " + c.name);
                      refresh();
                    },
                    !canBuy(g, 0, c, "repairWalls"),
                  );
                  repair.detail = queued
                    ? "Queued"
                    : "◆ " + paid + " · +" + gain + " HP";
                  repair.note = c.progress
                    ? "Contested"
                    : !supplied(g, c)
                      ? "Cut off"
                      : c.jobs.length >= buildSlots(c) && !queued
                        ? "Production busy"
                        : wallHP(c) + " / 100 HP · 1 turn";
                  port.items.push(repair);
                  continue;
                }
                const { paid, duration } = quote(g, c, kind);
                const existing = reservedBuilding(c, kind);
                if (training && existing) continue;
                const item = command(
                  names[kind],
                  () => {
                    if (!buy(g, c.tile, kind))
                      return notify("Cannot build here.", true);
                    match?.recordBuy(c.tile, kind);
                    if (!training) production = "units";
                    notify(
                      names[kind] +
                        " queued at " +
                        c.name +
                        " · " +
                        durationLabel(duration),
                    );
                    refresh();
                  },
                  !canBuy(g, 0, c, kind),
                );
                item.detail = existing
                  ? c.buildings.includes(kind)
                    ? "Built"
                    : "Queued"
                  : "◆ " + paid;
                if (!existing)
                  item.note =
                    kind === "aviation" && c.level < 2
                      ? "Requires level 2"
                      : benefit(c.tile, kind);
                if (contest && kind === "aviation")
                  item.title =
                    "Five combat slots · Faster repairs · All aircraft cost ⅓ less and take half the time";
                port.items.push(item);
              }
            }
          }
          if (contest) {
            const count = tradePartners(g, c);
            const recovering = recoveryTurns(g, c);
            port.hub = {
              text: recovering
                ? "Recovering · " + recovering + "t · Units +1t"
                : (unitDiscount(c.level)
                    ? "Units −" + unitDiscount(c.level) + "% · "
                    : "") +
                  (c.level >= 2 ? "Supply hub · " : "") +
                  count +
                  (count === 1 ? " partner" : " partners") +
                  (c.level >= 2 && count >= 2 && g.lanes.has(c.tile)
                    ? " · +1 hub"
                    : ""),
              title:
                "Level 2+ ports forward supplies and earn +1 with two open partners outside the capital. Trade ports earn full partner bonuses through four partners, then +1 per two more.",
            };
          }
          c.jobs.forEach((job, i) => {
            const cancel = command("Cancel", () => {
              if (!cancelBuild(g, c.tile, i)) return;
              match?.recordCancel(c.tile, i);
              notify("Order cancelled and refunded.");
              refresh();
            });
            cancel.title = "Cancel and refund ◆" + job.paid;
            let rushOrder: Command | undefined;
            if (
              contest &&
              (!training ||
                (job.kind === "cruiser" &&
                  g.units.some((v) => v.kind === "destroyer"))) &&
              !(job.kind === "repairWalls" && c.progress > 0) &&
              !contest.rushed.has(c.tile) &&
              job.remaining
            ) {
              const price = rushCost(job);
              const recovering = unitOrder(job.kind) && recoveryTurns(g, c) > 0;
              rushOrder = command(
                "Rush",
                () => {
                  if (!rush(g, c, i))
                    return notify(
                      "Cannot rush · Check funds and space at the port.",
                      true,
                    );
                  match?.recordRush(c.tile, i);
                  notify(names[job.kind] + " ready at " + c.name);
                  refresh();
                },
                !canRush(g, c, i, 0),
              );
              rushOrder.detail = "◆" + price;
              rushOrder.title = recovering
                ? "Rush unavailable · City recovering"
                : "Finish " + names[job.kind] + " now";
            }
            port.jobs.push({
              name: names[job.kind],
              status:
                job.kind === "repairWalls" &&
                (c.progress > 0 || !supplied(g, c))
                  ? "Paused · Cancel for refund"
                  : job.remaining
                    ? durationLabel(job.remaining)
                    : "Waiting for space",
              cancel,
              ...(rushOrder ? { rush: rushOrder } : {}),
            });
          });
          if (c.jobs.length < buildSlots(c))
            for (const kind of [
              "armor",
              "destroyer",
              ...(expandedFleet ? (["frigate"] as const) : []),
              ...(expandedFleet && c.level >= 4
                ? (["battleship"] as const)
                : []),
              "carrier",
              "submarine",
              "cruiser",
              "fighter",
              ...(expandedFleet && c.level >= 3
                ? (["interceptor"] as const)
                : []),
              ...(expandedFleet && c.level >= 4 ? (["bomber"] as const) : []),
              "awacs",
              ...(expandedFleet && c.level >= 2
                ? (["supply", "landing"] as const)
                : []),
              "upgrade",
            ] as const) {
              if (training) {
                if (training.index !== 1) continue;
                if (
                  c.level < 3
                    ? kind !== "upgrade"
                    : !c.buildings.includes("shipyard") ||
                      !c.buildings.includes("walls") ||
                      (kind !== "cruiser" && kind !== "destroyer") ||
                      g.units.some((v) => v.kind === kind) ||
                      c.jobs.some((j) => j.kind === kind)
                )
                  continue;
              }
              if (
                kind !== "upgrade" &&
                (buildings ||
                  (contest && !training && unitBranch(kind) !== branch))
              )
                continue;
              const { paid, duration: seconds } = quote(g, c, kind);
              const lock = buildLock(c, kind, recoveryTurns(g, c));
              const duration = lock ?? durationLabel(seconds);
              const choice = command(
                kind === "upgrade" && c.level === 2
                  ? "Upgrade · 2 builds"
                  : kind === "upgrade" && g.op && c.level === 3
                    ? "Upgrade · Lv 4"
                    : kind === "awacs"
                      ? "AWACS · 13 sight"
                      : kind === "carrier" && contest
                        ? "Carrier + 2 fighters"
                        : names[kind],
                () => {
                  if (!buy(g, c.tile, kind))
                    return notify("Cannot build here.", true);
                  match?.recordBuy(c.tile, kind);
                  notify(
                    names[kind] + " queued at " + c.name + " · " + duration,
                  );
                  refresh();
                },
                !canBuy(g, 0, c, kind),
              );
              choice.detail = lock ?? "◆ " + paid + " · " + duration;
              if (kind === "frigate")
                choice.title = roles[kind] + " · 75 base capture strength";
              if (kind === "battleship")
                choice.title =
                  roles[kind] +
                  ` · Auto gun hits ships for ${secondaryGun.damage} within ${secondaryGun.hexes} hexes, even during reload · Cannot capture ports`;
              if (kind === "interceptor")
                choice.title =
                  "Automatic air defense · " +
                  interceptorRange +
                  " hexes · 90% base intercept · Can escort strikes from cities and carriers";
              if (kind === "bomber")
                choice.title =
                  "City only · " +
                  bomberRange +
                  " hex strike · Reduces interception by 15 percentage points";
              if (kind === "supply" || kind === "landing" || kind === "armor")
                choice.title = roles[kind];
              if (contest && kind === "upgrade")
                choice.title = [
                  "",
                  "Lv 2 · Submarines, cruisers, airfield and supply hub" +
                    (expandedFleet ? ", supply ships and landing ships" : ""),
                  (expandedFleet
                    ? "Lv 3 · Carriers and interceptors, "
                    : "Lv 3 · Carriers, ") +
                    "5% unit discount, two build slots, veteran ships with shipyard, 60 HP repair with airfield works",
                  (expandedFleet
                    ? "Lv 4 · Battleship with Shipyard · Stealth bomber with Airfield works · "
                    : "Lv 4 · ") +
                    "10% unit discount and ships one turn faster. Shipyards train idle ships within 3 hexes to veteran. Airfield works fully repair idle aircraft.",
                  "Maximum level",
                ][c.level];
              if (kind === "upgrade") port.upgrade = choice;
              else port.items.push(choice);
            }
          if (
            contest &&
            !training &&
            !buildings &&
            branch === "air" &&
            c.team === 0
          ) {
            const host = droneHost(g, cityBase(c.tile));
            const drones = host ? dronesAt(g, host.id) : [];
            const queued = !!c.buyDrone;
            const spaces = host ? droneCapacity(host) : 4;
            const item = command(
              queued ? "Cancel drone" : "ASW drone",
              () => {
                if (!host) return;
                if (queued) {
                  if (!cancelDronePurchase(g, host)) return;
                } else if (!buyDrone(g, host, 0)) return;
                notify(
                  queued
                    ? `Drone cancelled · +${droneCost} gold`
                    : "ASW drone queued at " + c.name + " · Ready next turn",
                );
                refresh();
              },
              !queued && (!host || !canBuyDrone(g, host, 0)),
            );
            item.detail = queued
              ? `Refund ◆ ${droneCost}`
              : !host
                ? "Level 2 runway"
                : !supplied(g, c)
                  ? "Cut off"
                  : runwayClosed(c)
                    ? "Runway closed"
                    : !droneSpace(g, host)
                      ? "Hangar full"
                      : "◆ " +
                        droneCost +
                        " · " +
                        drones.filter((d) => d.state.mode !== "lost").length +
                        "/" +
                        spaces;
            port.items.push(item);
          }
          return port;
        }
        function clearShot(ship: Unit) {
          if (ship.railTarget === undefined) return;
          delete ship.railTarget;
          skipped.delete("unit" + ship.id);
        }
        function cancelShot(ship: Unit) {
          clearShot(ship);
          choose({ tag: "unit", id: ship.id });
          notify(
            "Shot cancelled · " +
              (ship.stance === "auto"
                ? "Auto fire remains on"
                : "Holding fire"),
          );
        }
        // Fire stance as one choice: engage, hold, or (carriers) keep the air
        // wing home on defense. Replaces separate Hold fire and Defend only
        // toggles in the domination game.
        function stancePicker(ship: Unit): Picker {
          type Stance = "auto" | "hold" | "defend";
          const wing = ship.kind === "carrier";
          const current: Stance =
            wing && guarding(g, ship)
              ? "defend"
              : ship.stance === "hold"
                ? "hold"
                : "auto";
          const choose = (next: Stance) => {
            intent = "move";
            if (next === "defend") {
              setDefense(g, ship, true);
              notify(
                "Air defense · " +
                  coverHexes(g, ship.id) +
                  " hex radius · No air strikes",
              );
            } else {
              setDefense(g, ship, false);
              clearShot(ship);
              setStance(g, ship.id, next);
              notify(
                next === "hold"
                  ? "Holding fire. This unit will not attack."
                  : "Auto fire on. Enemies in range will be attacked.",
              );
            }
            refresh();
          };
          return {
            id: "stanceMode",
            label: "Stance",
            value: current,
            disabled: locked(),
            choices: [
              {
                value: "auto",
                label: "Auto fire",
                detail: "Attack enemies in range.",
              },
              {
                value: "hold",
                label: "Hold fire",
                detail: "Never attack. Stay hidden.",
              },
              ...(wing
                ? [
                    {
                      value: "defend",
                      label: "Defend only",
                      detail: "Fighters guard the fleet. No air strikes.",
                      disabled: !interceptors(g, ship.id).length,
                    },
                  ]
                : []),
            ],
            onChange: (next) => {
              if (next === "auto" || next === "hold" || next === "defend")
                choose(next);
            },
          };
        }
        if (u) {
          add(
            "Move",
            () => {
              intent = "move";
              clearShot(u);
              expires = 0;
              refresh();
            },
            false,
            intent === "move" && u.railTarget === undefined ? "active" : "",
          );
          if (expandedFleet && u.kind === "battleship") {
            const wait = Math.ceil(u.reloadAt - g.time);
            add(
              "Railgun<small>" +
                (wait > 0
                  ? "Ready in " + wait + "s"
                  : railReach(u) + " hexes") +
                "</small>",
              () => {
                intent = intent === "rail" ? "move" : "rail";
                hover = null;
                expires = 0;
                refresh();
              },
              u.reloadAt > (Math.floor(g.time / 10) + 1) * 10,
              intent === "rail" ? "attacking" : "",
            ).title =
              "Target a fixed hex · " +
              effectLabel +
              " · " +
              railCooldown(u) +
              "s reload";
            if (u.railTarget !== undefined)
              add("Cancel shot", () => cancelShot(u));
          }
          advanced = true;
          if (
            !compact &&
            !training &&
            contest &&
            (hasRadar(u) || u.kind === "submarine")
          ) {
            const ships = u.kind === "carrier" ? [u, ...members] : [u];
            sensors = sensorPicker(g, ships, locked(), refresh);
          }
          if (g.op && u.kind === "carrier") {
            if (candidates.length || !members.length)
              add(
                "Form fleet<small>" +
                  (candidates.length
                    ? "Link " + candidates.length + " nearby"
                    : "Escorts within " + joinRadius + " hexes") +
                  "</small>",
                () => {
                  for (const v of candidates) setLeader(g, v, u);
                  notify(
                    "Escorts take stations 2 hexes out · Fleet bonus within 3 hexes",
                  );
                  refresh();
                },
                !candidates.length,
              );
            if (members.length)
              add(
                "Release fleet<small>" + members.length + " linked</small>",
                () => {
                  for (const v of members) setLeader(g, v, null);
                  refresh();
                },
              );
          } else if (u.leader !== null) {
            add("Leave fleet<small>Move independently</small>", () => {
              setLeader(g, u, null);
              refresh();
            });
          } else if (candidates.length) {
            const leader = candidates[0];
            add(
              "Join fleet<small>Follow carrier #" + leader.id + "</small>",
              () => {
                if (setLeader(g, u, leader))
                  notify(
                    "Following carrier #" +
                      leader.id +
                      " · Moving independently detaches this ship.",
                  );
                refresh();
              },
            );
          }
          if (members.length)
            add(
              "Fleet attack",
              () => {
                intent = "fleet";
                hover = null;
                expires = 0;
                refresh();
              },
              false,
              intent === "fleet" ? "attacking" : "",
            );
          if (g.op && provider(u)) {
            const cooling = u.screenReady > g.time;
            const boost = add(
              "Boost defense<small>" +
                (u.radarOff
                  ? "Requires radar"
                  : screening(g, u)
                    ? "Active"
                    : cooling
                      ? "Ready in " +
                        Math.ceil((u.screenReady - g.time) / 10) +
                        " turns"
                      : "") +
                "</small>",
              () => {
                if (!deploy(g, u)) return;
                updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
                notify(
                  "Defense boosted for 1 turn · +20 points to both block chances and +5 AA within 3 hexes.",
                );
                refresh();
              },
              cooling || u.radarOff,
              screening(g, u) ? "defending" : undefined,
            );
            boost.title =
              "Protect this ship and surface allies within 3 hexes for one turn. Missile and torpedo block chances rise by 20 percentage points. +5 anti-air damage. Recharges every 3 turns.";
          }
          if (g.op && u.kind === "submarine") {
            const spotted = !u.submerged && visible(g, u, 1);
            add(
              u.submerged
                ? "Surface<small>Ships + blockade</small>"
                : inShallows(u)
                  ? "Dive<small>Open ocean only</small>"
                  : u.blockading
                    ? "Dive<small>End blockade first</small>"
                    : spotted
                      ? "Dive<small>Detected</small>"
                      : "Dive<small>Sub combat only</small>",
              () => {
                if (!setDive(g, u.id, !u.submerged))
                  return notify("Cannot dive while detected.", true);
                intent = "move";
                notify(
                  u.submerged
                    ? "Deep · Adjacent destroyers can spot you and deal half damage."
                    : "Surfaced · Ship attacks and blockade available.",
                );
                refresh();
              },
              spotted || !!u.blockading || inShallows(u),
              u.submerged ? "defending" : "",
            );
          }
          if (u.kind === "submarine" && !u.submerged) {
            const chooseBlockade = (mode: "area" | "covert") => {
              const on = u.blockading !== mode;
              if (!setBlockade(g, u.id, on, 0, mode))
                return notify("Move within one hex of an enemy route.", true);
              intent = "move";
              notify(
                !on
                  ? "Blockade ended · " +
                      (u.target !== null
                        ? "Target retained"
                        : u.stance === "auto"
                          ? "Auto fire on"
                          : "Holding fire")
                  : contested(g, u)
                    ? "Contested · Routes remain open"
                    : mode === "area"
                      ? "Area blockade · Your position is public"
                      : "Covert blockade · Nearby patrols can spot you",
              );
              refresh();
            };
            add(
              u.blockading === "covert"
                ? "End blockade"
                : "Covert blockade<small>1 hex · Low profile</small>",
              () => chooseBlockade("covert"),
              u.blockading !== "covert" && !nearLane(g, u),
              u.blockading === "covert" ? "attacking" : "",
            );
            add(
              u.blockading === "area"
                ? "End area blockade"
                : "Area blockade<small>3 hexes · Public</small>",
              () => chooseBlockade("area"),
              false,
              u.blockading === "area" ? "attacking" : "",
            );
          }
          if (!contest && g.op && hasActiveSonar(u.kind)) {
            const cooling = g.time < u.sonarUntil;
            add(
              u.sonar
                ? "Active sonar<small>" +
                    (cooling ? "Locked" : "Go passive") +
                    "</small>"
                : "Passive sonar<small>Go active · 1 turn min</small>",
              () => {
                if (!setSonar(g, u.id, !u.sonar)) return;
                notify(
                  u.sonar
                    ? contest && hasRadar(u)
                      ? "Active sonar · +4 signal · Ship contact " +
                        contactRange(g, u) +
                        " hexes"
                      : u.submerged
                        ? "Deep · Active sonar exposes you only to enemy subs."
                        : `Active · Reveals subs within ${sonarRadius} across open water · Visible at 8 hexes · Subs and destroyers at ${signalRadius} hexes`
                    : "Passive · Nearby subs give a warning without a map pin.",
                );
                refresh();
              },
              cooling,
              u.sonar ? "defending" : "",
            );
          }
          if (u.kind === "carrier" && !contest)
            add(
              guarding(g, u)
                ? "Defending ✓"
                : g.op.contest
                  ? "Defend only"
                  : "Air defense",
              () => {
                const activate = !guarding(g, u);
                setDefense(g, u, activate);
                intent = "move";
                notify(
                  activate
                    ? "Air defense · " +
                        coverHexes(g, u.id) +
                        " hex radius · No air strikes"
                    : "Strike patrol resumed · " +
                        strikeHexes(g) +
                        " hex range",
                );
                refresh();
              },
              !interceptors(g, u.id).length,
              guarding(g, u) ? "defending" : undefined,
            );
          advanced = false;
          const canAttack = hasSurfaceWeapons(u.kind);
          if (canAttack)
            add(
              special(u),
              () => {
                intent = "attack";
                hover = null;
                expires = 0;
                refresh();
              },
              empty,
              intent === "attack" || (intent === "move" && u.target !== null)
                ? "attacking"
                : "",
            );
          if (
            contest &&
            !compact &&
            !training &&
            u.blockading !== "covert" &&
            canAttack
          )
            stance = stancePicker(u);
          else if (!compact && u.blockading !== "covert" && canAttack)
            add(u.stance === "auto" ? "Hold fire" : "Auto fire", () => {
              setDefense(g, u, false);
              clearShot(u);
              setStance(g, u.id, u.stance === "hold" ? "auto" : "hold");
              intent = "move";
              notify(
                u.stance === "hold"
                  ? "Holding fire. This unit will not attack."
                  : "Auto fire on. Enemies in range will be attacked.",
              );
              refresh();
            });
          if (!compact && contest && canCapture(u) && u.leader === null)
            add(
              u.kind === "armor"
                ? "Stand ground<small>Air cover</small>"
                : "Stand ground<small>Auto fire</small>",
              () => {
                if (standGround(g, u))
                  finishOrder(
                    u,
                    u.kind === "armor"
                      ? "Holding position · Automatic laser defense"
                      : "Holding position · Auto fire on · No pursuit",
                  );
              },
            );
          const canStopForRepair =
            u.hp < u.max &&
            !u.acted &&
            !u.blockading &&
            !atSea(u) &&
            !transfer(u) &&
            repairSite(g, u).amount &&
            (u.stance === "auto" || u.path.length > 0 || u.leader !== null);
          if (canStopForRepair)
            add(
              "Stop & repair<small>+" +
                Math.min(repairSite(g, u).amount, Math.ceil(u.max - u.hp)) +
                " HP · Hold fire</small>",
              () => {
                if (u.leader !== null) setLeader(g, u, null);
                setDefense(g, u, false);
                clearShot(u);
                setStance(g, u.id, "hold");
                u.path = [];
                u.blocked = false;
                u.waypoint = null;
                intent = "move";
                skipped.add("unit" + u.id);
                notify(
                  "Repairing while stationary · Choose Auto fire to resume combat.",
                );
                refresh();
              },
            );
          if (u.target !== null && u.targetMode !== "pursue")
            add("Clear target", () => {
              setStance(g, u.id, "auto");
              intent = "move";
              refresh();
            });
          if (
            u.leader === null &&
            (u.path.length ||
              (u.target !== null && u.targetMode === "pursue")) &&
            !canStopForRepair
          )
            add(
              u.target !== null && u.path.length ? "Stop & hold fire" : "Stop",
              () => {
                setDefense(g, u, false);
                clearShot(u);
                setStance(g, u.id, "hold");
                u.path = [];
                u.waypoint = null;
                u.blocked = false;
                intent = "move";
                notify("Stopped and holding fire.");
                refresh();
              },
            );
        }
        const ordered = receipt();
        if (ordered?.railTarget !== undefined)
          add("Cancel shot", () => cancelShot(ordered));
        if (
          ordered &&
          !training &&
          ordered.kind !== "armor" &&
          ordered.kind !== "supply" &&
          ordered.kind !== "landing" &&
          ordered.railTarget === undefined
        ) {
          if (ordered.target !== null)
            add("Move", () => choose({ tag: "unit", id: ordered.id }));
          else if (
            ordered.path.length &&
            (ordered.kind !== "carrier" || available(g, ordered.id).length)
          )
            add(special(ordered), () => {
              choose({ tag: "unit", id: ordered.id });
              intent = "attack";
              refresh();
            });
        }
        if (ordered)
          add("Edit order", () => choose({ tag: "unit", id: ordered.id }));
        return orders();
      }
    }
    function returningOnly() {
      return (
        g.settling &&
        !g.air.rounds.length &&
        !g.strikes.length &&
        ![...g.air.flights.values()].some((f) => f.role === "scoutIntercept")
      );
    }
    function nearbyPort(u: Unit) {
      // Recommend only visible neutral ports, even on maps with revealed objectives.
      let best: City | undefined;
      let distance = Infinity;
      for (const c of g.cities) {
        if (c.team !== -1 || !g.op.seats[0].intel.ports.has(c.tile)) continue;
        const p = tiles[c.tile];
        const d = Math.hypot(u.x - p.x, u.z - p.z);
        if (d < distance && seen(g, p)) {
          best = c;
          distance = d;
        }
      }
      return best;
    }
    function hint() {
      if (g.settling)
        return returningOnly()
          ? "Aircraft returning to base."
          : "Resolving attacks already in flight.";
      const u = unit(),
        c = city();
      if (performance.now() < expires) return note;
      if (locked()) return "Both sides are moving · Orders reopen next turn.";
      if (typeof scouting === "string") {
        if (scouting === "torpedo")
          return `Choose a visible ship or submarine within ${droneTorpedoRange} hexes · Flies over land to drop`;
        const prompt =
          scouting === "buoy"
            ? `Buoy · ${buoyFixRadius} hex fix · ${buoyRadius} noise · ${buoySignalRadius} active sonar`
            : "Choose a hover point";
        return `${prompt} · ${droneRange} hexes per order · Stay within ${droneLimit} of home`;
      }
      if (focusedDrone !== null)
        return "Choose water to patrol or use a flight deck order.";
      if (u && samRadius(u) && intent === "move")
        return (
          "Automatic laser · " +
          samRadius(u) +
          " hex air cover · " +
          samPower(u) +
          " AA · " +
          laserRemaining(u) +
          " shots left · " +
          laserChance(u) +
          "% vs missiles"
        );
      if (compactOrders()) {
        if (receipt())
          return "Order queued. Select another unit, or end the turn to carry out your orders.";
        if (
          c &&
          !c.jobs.length &&
          supplied(g, c) &&
          !hasStrike(c.tile) &&
          production === "units" &&
          branch === "naval"
        ) {
          if (
            canBuy(g, 0, c, "destroyer") ||
            (expandedFleet && canBuy(g, 0, c, "frigate"))
          )
            return "Choose a ship to start building. Prices are in gold and build times are in turns.";
          return "Save gold for a ship, or check Land and Buildings for other options.";
        }
        if (
          u &&
          !u.path.length &&
          !u.blocked &&
          u.target === null &&
          u.leader === null &&
          !u.blockading &&
          !u.submerged &&
          !guarding(g, u) &&
          u.hp === u.max &&
          u.remaining > 0
        ) {
          if (isNavalCapturer(u.kind)) {
            const port = nearbyPort(u);
            if (port) {
              const p = tiles[port.tile];
              if (Math.hypot(u.x - p.x, u.z - p.z) < 1.85)
                return (
                  "Stay beside " +
                  port.name +
                  " to capture it. Enemy units can contest the port."
                );
              suggestedMarker = "c" + port.tile;
              return (
                "Click " +
                port.name +
                " to sail there, or choose a highlighted hex. Ships move at the end of the turn."
              );
            }
          }
          if (u.kind === "carrier")
            return "Click a highlighted hex to sail. Open More orders to launch aircraft or form a fleet.";
          if (u.kind !== "armor" && u.railTarget === undefined)
            return "Click a highlighted hex to sail this turn. A longer course continues next turn.";
        }
      }
      if (intent === "rail" && u)
        return (
          `Pick a visible hex · ${shotValues.direct} center / ${shotValues.splash} adjacent / ${shotValues.path} along line · ` +
          (railRule === "pulse"
            ? "Pulse jams both sides for 6s"
            : effectLabel) +
          " · Esc cancels"
        );
      if (receipt()?.railTarget !== undefined)
        return "Fixed hex selected · End turn to fire, or edit this order.";
      if (u?.railTarget !== undefined && intent === "move")
        return "Shot queued · Click Railgun to retarget, or Cancel shot to clear it.";
      if (
        expandedFleet &&
        u &&
        canCapture(u) &&
        !atSea(u) &&
        !transfer(u) &&
        intent === "move" &&
        !u.path.length
      ) {
        const port = g.cities.find(
          (c) =>
            c.team !== 0 &&
            Math.hypot(u.x - tiles[c.tile].x, u.z - tiles[c.tile].z) < 1.85 &&
            seen(g, tiles[c.tile]),
        );
        if (port) {
          if (port === crown) return port.name + " · " + crownStatus(port);
          const preview = capturePreview(g, port);
          return (
            port.name +
            " · " +
            Math.round(preview.strength) +
            " net strength / " +
            Math.round(preview.resistance) +
            " resistance · " +
            (preview.rate < 1 && preview.turns !== null
              ? `Defended · ${preview.rate * 100}% speed · `
              : "") +
            (preview.turns === null
              ? "Contested"
              : preview.turns +
                " turn" +
                (preview.turns === 1 ? "" : "s") +
                " left at this rate")
          );
        }
      }
      if (intent === "fleet" && u)
        return g.units.some((v) => v.team && fleetAttackers(g, u, v).length)
          ? "Fleet attack · Pick a marked enemy. Missile times show when each cruiser can fire this turn. Ships stay in formation."
          : "Fleet attack · No visible target in range of a ready ship. Esc cancels.";
      if (
        contest &&
        !training &&
        u &&
        intent === "attack" &&
        (u.kind === "carrier" || u.kind === "cruiser")
      )
        return "Select a red unit or a highlighted port to strike its runway or walls.";
      if (u && formation(g, u).length && intent === "attack")
        return "Choose a target · This ship stays in formation and fires when in range.";
      if (aiming && c) {
        const any = openings.get(c.tile)?.[aiming].length;
        return (
          strikeLabel(aiming) +
          (aiming !== "battery"
            ? " · " + strikePreview(g, cityBase(c.tile), aiming)
            : "") +
          " · " +
          cityRange(g, aiming, cityBase(c.tile)) +
          (aiming === "battery"
            ? " hexes · 6 across mountains · "
            : " hexes · ") +
          (any
            ? strikeVisit
              ? "Choose a marked unit or port · Enter skips · Esc cancels"
              : "Choose a marked unit or port · Esc cancels"
            : "No visible targets in range · Scout first or press Esc")
        );
      }
      if (scouting !== null)
        return g.air.fighters.some(
          (f) => f.id === scouting && f.model === "awacs",
        )
          ? "AWACS · Gold " +
              patrolRange +
              " from here · Purple " +
              patrolLimit +
              " from base · Teal previews " +
              awacsSight +
              " hex vision · Esc cancels"
          : "Click within " +
              scoutHexes(g.air.fighters.find((f) => f.id === scouting)) +
              " hexes · Scout reveals 5 hexes around its flight for one turn · Esc cancels";
      if (guided && contest?.round === 0 && !u && !c && !receipt()) {
        const next = nextMove().next;
        if (next?.tag === "unit" && unit(next)?.kind === "destroyer") {
          suggestedMarker = "u" + next.id;
          return "Select the highlighted destroyer, then click a destination. End turn moves your fleet.";
        }
        return "Select a blue unit, then click a destination. Enter cycles through orders. End turn moves your fleet.";
      }
      if (
        contest &&
        !u &&
        !c &&
        !receipt() &&
        (contest.options.format === "trade" ||
          contest.objectives.some((c) => g.op.seats[0].intel.ports.has(c.tile)))
      )
        return campaign
          ? formats[contest.options.format!].rule
          : contest.options.format === "trade"
            ? formats.trade.rule
            : contest.options.format === "crown"
              ? crownDescription(contest!.rules)
              : expandedFleet
                ? "Capture gold ★ cities with frigates, destroyers or landed mobile AA units. Keep them supplied to score."
                : "Take the gold ★ star cities to score VP: send a destroyer or landed mobile AA and hold for 2 turns.";
      if (c && hasStrike(c.tile))
        return openings.get(c.tile)?.bomber.length
          ? "Click an arrowhead to queue a strike · Blue for fighters · Violet for bombers · Orange for missiles"
          : "Click an arrowhead to queue a strike · Blue for aircraft · Orange for missiles";
      if (campaign && !u && !c && !receipt())
        return formats[contest!.options.format!].rule;
      if (g.op && !u && !c && !receipt()) return missions[g.op.mode].hint;
      if (
        g.op &&
        u?.kind === "carrier" &&
        !available(g, u.id).length &&
        stationed(g, u.id).some((f) => f.scout)
      )
        return "Scouts away · Check the flight deck for return times.";
      if (
        u &&
        u.hp < u.max &&
        !atSea(u) &&
        !transfer(u) &&
        intent === "move" &&
        !u.path.length &&
        u.leader === null &&
        u.kind !== "armor"
      )
        return "Idle repairs · +5 HP at sea · +25 near a supplied port · +40 near a supplied shipyard";
      if (u?.kind === "supply")
        return "Fleet or 3 hexes · Ships recover 5 HP while active or 20 idle at turn end. Idle carrier aircraft recover 40 HP.";
      if (u?.kind === "landing")
        return "Mobile AA units moving to hexes inside the ring spend 1 point to board, sail or land and can keep moving.";
      if (u?.kind === "armor" && logisticsAt(g, u, "landing"))
        return "Assault transport nearby · Move inside the ring for 1 point per hex, including boarding and landing.";
      if (u?.submerged) {
        if (intent === "attack")
          return "Choose an enemy submarine across clear water. Surface to attack ships.";
        if (passiveContact(g, u))
          return "Sub nearby · Activate sonar to locate it. Enemy subs can then spot you.";
        return "Deep · Adjacent destroyers deal half damage. Entering littoral water forces you shallow.";
      }
      if (g.op && u && intent === "move" && u.leader !== null)
        return (
          "Following carrier #" +
          u.leader +
          " · Attacks hold formation. Moving independently leaves the fleet."
        );
      if (
        g.op &&
        u?.kind === "carrier" &&
        intent === "move" &&
        !u.path.length &&
        !guarding(g, u)
      )
        return `Link escorts within 6 hexes · Inside the 3-hex ring, linked ships get +${formationBonus.block} block and +${formationBonus.aa} AA.`;
      if (g.op && u && !u.path.length && intent === "move") {
        if (!u.sonar && !u.blockading && passiveContact(g, u))
          return "Sub nearby · Passive warning only. Active sonar reveals it and can give away your position.";
        if (!contest && u.kind === "submarine" && u.sonar && !u.blockading)
          return (
            `Active sonar · Spots subs within ${sonarRadius} across open water · Visible at 8 hexes · Subs and destroyers at ${signalRadius}` +
            (u.sonarUntil > g.time
              ? " · Locked " + durationLabel(u.sonarUntil - g.time)
              : "")
          );
        if (inShallows(u) && !u.blockading)
          return "Shallow · Once spotted, any surface attack can hit you. Move to open ocean to dive.";
        if (u.kind === "submarine")
          return u.blockading === "area"
            ? contested(g, u)
              ? "Area contested · Public position · Routes open"
              : "Public blockade · All routes within 3 hexes close until an enemy surface ship enters the ring."
            : u.blockading
              ? contested(g, u)
                ? "Contested · An escort keeps supply open. Your submarine is visible."
                : "Blockading · Destroyers and subs can spot you within 2 hexes."
              : nearLane(g, u)
                ? "Blockade alerts the route owner. Passing through leaves supply open."
                : "Raid with Blockade near a route · Passive warns of nearby subs · Active reveals both sides.";
        if (u.kind === "frigate")
          return (
            roles.frigate +
            " · Raids on its own hex with radar" +
            " · " +
            Math.round(captureStrength(u)) +
            " capture strength"
          );
        if (u.kind === "battleship")
          return (
            `Auto gun · ${secondaryGun.damage} damage within ${secondaryGun.hexes} hexes · Railgun targets a hex · ` +
            effectLabel +
            " · Mountains block the shot"
          );
        if (u.kind === "cruiser")
          return (
            Math.round(attackRange(g, u) / Math.sqrt(3)) +
            " hex range · Mountains cut range by 40% · Keep target visible · Cannot capture"
          );
        if (u.kind === "destroyer") {
          if (contest) return "";
          return u.sonar
            ? "Active sonar · 4 hex range · Visible at 8 hexes or 12 to subs and destroyers" +
                (g.time < u.sonarUntil
                  ? " · Locked for " + durationLabel(u.sonarUntil - g.time)
                  : "")
            : "Passive sonar · Go active to locate nearby subs for at least a turn. Active ships are easier to spot.";
        }
        if (u.kind === "carrier" && !guarding(g, u))
          return "Choose Scout beside a fighter, then click the map. Keep other fighters ready for strikes.";
      }
      if (c && c === crown)
        return (
          crownStatus(c) +
          " · Keep a capture unit here. Upgrade ports for more routes."
        );
      if (c && !supplied(g, c))
        return expandedFleet
          ? "Restore supply before five turns of isolation or the city becomes neutral. Supply ships can relay a route."
          : "Cut off · Clear the yellow X to resume production, income and scoring.";
      if (
        c &&
        contest &&
        production === "units" &&
        branch === "air" &&
        !training &&
        !recoveryTurns(g, c)
      )
        return c.level < 2
          ? "Upgrade to level 2 to build aircraft."
          : c.buildings.includes("aviation")
            ? "Airfield works · +1 combat slot · Faster repairs · Aircraft cost ⅓ less and take half the time."
            : "Build Airfield works under Buildings → Industry to cut aircraft costs and build time.";
      if (c && recoveryTurns(g, c) && production === "units")
        return "Newly captured · Units take 1 extra turn · Carriers and unit rushes unlock after recovery. Buildings are unaffected.";
      if (
        c &&
        production === "defense" &&
        c.buildings.includes("walls") &&
        wallHP(c) < 100
      )
        return c.progress
          ? "Wall repairs paused during capture."
          : "Repair walls · 5 HP per credit · Up to 25 HP per turn.";
      if (c && production !== "units") {
        const used =
          c.buildings.length + c.jobs.filter((j) => isSpecialty(j.kind)).length;
        if (!canSpecialize(c))
          return c.level === 4
            ? "All four building slots occupied."
            : "All building slots occupied · Upgrade the city for another slot.";
        if (c.jobs.length >= buildSlots(c))
          return "Production busy · Finish or cancel an order first.";
        return (
          used +
          "/" +
          c.level +
          " building slots used · One slot per city level"
        );
      }
      if (
        c &&
        contest &&
        c.level >= 2 &&
        !c.jobs.length &&
        c.buildings.includes("market")
      )
        return (
          "Trade port · " +
          tradePartners(g, c) +
          " open partners · +" +
          tradeBonus(g, c) +
          " trade per turn · Select Buildings to expand."
        );
      if (c?.buildings.includes("walls") && !c.jobs.length)
        return expandedFleet
          ? `Walls · ${Math.ceil(wallHP(c))} / 100 HP · ${Math.round(captureResistance(c))} capture resistance · Repair under Buildings → Defense`
          : `Coastal guns · Auto-fire at one surface ship within ${coastalGuns.range} hexes · ${coastalGuns.damage} damage per turn · Capture takes 3 turns`;
      if (c?.jobs.some((j) => !j.remaining))
        return "Ready · Free a space next to " + c.name;
      if (c && g.op && !contest && !c.jobs.length)
        return (
          c.buildings.length +
          "/" +
          c.level +
          " buildings · " +
          buildSlots(c) +
          " production slots"
        );
      if (c && g.op && !c.jobs.length)
        return `${c.buildings.length}/${c.level} building slots used · ${buildSlots(c)} production slot${buildSlots(c) > 1 ? "s" : ""} · ${["", "Lv 2 unlocks submarines, cruisers and aircraft", "Lv 3 unlocks carriers, two builds and 5% off units", "Lv 4 · Ships −1 turn · Units −10%", "Lv 4 · Ships −1 turn · Units −10%"][c.level]}`;
      if (c?.jobs[0])
        return (
          names[c.jobs[0].kind] +
          " in production · " +
          durationLabel(c.jobs[0].remaining) +
          " remaining"
        );
      if (c)
        return c.level < 2
          ? "Upgrade to level 2 to open an airfield."
          : "Upgrade to level 3 to build two units at once.";
      if (!u) {
        if (g.lanes && !receipt()) {
          const underAttack = g.cities.find(
            (c) => c.team === 0 && g.lanes.get(c.tile)?.blockedAt != null,
          );
          if (underAttack)
            return (
              underAttack.name +
              " blockaded · Reopen a supply route or break the blockade."
            );
          return "Select a destroyer. Guard the blue route, cut the red route or capture Crown Bay.";
        }
        if (locked())
          return "Orders in progress · Planning resumes at the end of the turn.";
        if (receipt())
          return "Select another unit or click the same unit to change its order.";
        return "Select a blue unit, then click its destination. Click a blue city to build.";
      }
      if (u.kind === "carrier" && !available(g, u.id).length)
        return interceptors(g, u.id).length
          ? "Interceptors defend, escort and scout · Transfer multiroles here to strike."
          : stationed(g, u.id).some((f) => f.model === "multirole")
            ? "All fighters grounded · Choose Resume to return one to duty."
            : "No fighters · Select an airfield and transfer a fighter here.";
      if (u.blocked)
        return "Route blocked by another unit. Choose a different hex or wait for it to clear.";
      if (u.kind === "armor" && transfer(u))
        return (
          (transfer(u) === "boarding" ? "Boarding" : "Landing") +
          " uses 2 points and ends movement. No attacks this turn."
        );
      if (intent === "attack" && u.kind === "carrier")
        return (
          "Choose a red unit. Fighters strike within " +
          strikeHexes(g) +
          " hexes. The carrier sails closer if needed."
        );
      if (guarding(g, u))
        return g.op
          ? "Air defense · Multiroles cover 9 hexes at 75%." +
              (coverHexes(g, u.id) > 9
                ? " Interceptors cover " + interceptorRange + " at 90%."
                : "") +
              ""
          : "Air defense · Fighters cover allies within 3 hexes.";
      if (
        u.kind === "destroyer" &&
        g.cities.some(
          (c) =>
            c.team !== u.team &&
            Math.hypot(u.x - tiles[c.tile].x, u.z - tiles[c.tile].z) < 1.85,
        )
      )
        return expandedFleet
          ? "Holding harbor · Frigates, destroyers and landed mobile AA units contest capture."
          : "Holding harbor · Landed mobile AA units or enemy destroyers contest capture.";
      if (u.remaining === 0)
        return u.path.length
          ? "Movement spent · Route continues next turn."
          : "Movement spent · Ready next turn.";
      if (u.remaining === 0 && !u.path.length)
        return (
          "Movement spent · Ready again in " +
          Math.ceil(10 - (g.time % 10)) +
          "s."
        );
      if (u.remaining === 0)
        return (
          "Movement spent · Route continues in " +
          Math.ceil(10 - (g.time % 10)) +
          (atSea(u)
            ? "s. Laser cover is offline at sea."
            : "s. Units can still fight.")
        );
      if (locked())
        return "Orders resume after this turn. The dotted ring shows attack range.";
      if (
        intent === "attack" &&
        u.kind !== "armor" &&
        (u.path.length || u.blockading === "area")
      )
        return "Select a target. Your ship holds its course or blockade and fires when in range.";
      if (intent === "attack")
        return u.kind === "submarine"
          ? "Close attacks reveal you (≤3 hexes) · Longer shots give a warning only · Range 15 across clear water."
          : "Click a red unit. " +
              (u.kind === "carrier"
                ? "Your carrier closes to range and sends all ready fighters."
                : "Your unit follows it into range and attacks.");
      if (u.target !== null)
        return "Target locked. Pick a course to move independently and fire when in range.";
      if (atSea(u))
        return "Embarked · 2 points per sea hex · Landing costs 2 and ends movement · Cannot attack";
      if (u.path.length && splitRoute(g, u, u.path).later.length)
        return "Solid line moves now · Dotted route continues automatically next turn.";
      if (u.path.length)
        return (
          (u.kind === "armor"
            ? "Mobile AA units board and land automatically. "
            : "Route set. ") +
          (running()
            ? "Click a red unit to attack."
            : "Press End turn to move.")
        );
      if (u.stance === "hold")
        return (
          "Holding fire. Choose Attack or " +
          strikeLabel("air") +
          " to override, or enable Auto fire."
        );
      if (g.lanes && u.kind === "destroyer")
        return "Click a red route to raid it. Hold within 1 hex for a turn. An escort within 2 hexes of the raider stops it.";
      return u.kind === "armor"
        ? "Click a city to move · Land 1 point · Water 2 · Boarding or landing costs 2 and ends movement"
        : u.kind === "carrier"
          ? "Strike within " +
            strikeHexes(g) +
            " hexes or defend within " +
            coverHexes(g, u.id) +
            " hexes."
          : expandedFleet
            ? "Click a coastal city to capture it. Friendly units nearby add capture strength."
            : "Click a coastal city to capture it. Hold the harbor uncontested for 2 turns.";
    }
    function refreshScore() {
      if (survival && contest) {
        const capital = contest.capitals[0];
        const count = Math.min(survival.zones.length, activeZoneCount(g.time));
        const clock = el("objective");
        clock.textContent = survivalClock(g.time);
        clock.title = "Time survived · 10 seconds per full turn";
        const home = el("blue");
        home.textContent =
          capital.team !== 0
            ? "Fallen"
            : capital.progress > 0
              ? "♛ " + Math.round(capital.progress * 100) + "%"
              : "♛ Held";
        home.toggleAttribute(
          "data-danger",
          capital.progress > 0 || capital.team !== 0,
        );
        home.title =
          capital.name +
          (capital.progress > 0 ? " · Enemy capture progress" : " · Capital");
        const red = el("red");
        red.textContent = count + (count === 1 ? " zone" : " zones");
        const next =
          count < survival.zones.length
            ? "Next in " +
              survivalClock(Math.ceil(count * zoneInterval - g.time))
            : "All open";
        red.dataset.next = next;
        red.title = "Show " + (count > 1 ? "next " : "") + "raider zone";
        red.setAttribute(
          "aria-label",
          red.title + " · " + red.textContent + " · " + next,
        );
        return;
      }
      for (const t of [0, 1] as const) {
        const n =
          match && t === 0 ? match.view.controlled : controlled(g, contest, t);
        scoreSide(
          el(t ? "red" : "blue"),
          t,
          match ? match.names[t] : t ? (admiral ? "Admiral" : "Rival") : "You",
          contest.points[t],
          match && t === 1 ? null : n,
        );
      }
      const attacker = contest.occupation.findIndex((v) => v > 0);
      el("objective").title =
        "Supplied star ports pay VP every turn: 2★ +" +
        payout(2) +
        " · 3★ +" +
        payout(3);
      el("objective").textContent =
        attacker < 0
          ? (controlled(g, contest, 0) === 1
              ? "1 more ★ for +" + payout(2) + " · "
              : "") +
            "First to " +
            winPoints +
            " VP"
          : contest.capitals[attacker ? 0 : 1].name +
            " falls in " +
            durationLabel(30 - contest.occupation[attacker]);
      // Phones show only the target unless a capital is about to fall.
      if (attacker < 0) el("objective").dataset.short = winPoints + " VP";
      else delete el("objective").dataset.short;
      const format = contest.options.format;
      if (format && format !== "domination") {
        el("objective").title =
          format === "crown"
            ? crownDescription(contest.rules)
            : formats[format].rule;
        if (attacker < 0)
          el("objective").textContent =
            formats[format].title + " · " + winPoints + " VP";
      }
      if (campaign) {
        const port = contest.objectives[0];
        const status = !expedition
          ? "Annihilation"
          : port.team !== 0
            ? "Hold Meridian"
            : crownContested(g, port)
              ? "Contested"
              : contest.capitals[0].team !== 0 ||
                  !contest.network.connected.has(port.tile)
                ? "Cut off"
                : "Supplied";
        el("objective").textContent = status;
        el("objective").dataset.short =
          expedition && status === "Hold Meridian" ? "Meridian" : status;
      }
      if (!campaign && canal && contest && !contest.occupation.some(Boolean)) {
        delete el("objective").dataset.short;
        el("objective").textContent =
          "Twin Locks · " +
          (canal.team === -1 ? "Open" : canal.team === 0 ? "Yours" : "Closed");
        el("objective").title =
          "Capture Twin Locks to control passage. Rivals must sail around the capes. " +
          (crown
            ? crownDescription(contest.rules)
            : formats[contest.options.format ?? "domination"].rule);
      }
    }

    let lastSelection = "";
    function refresh() {
      refreshOpenings();
      el("cycle").hidden = !planning() || !!el("recap").hidden;
      const ordered = receipt();
      if (
        (selected.tag === "ordered" && (!ordered || !progress(ordered))) ||
        (selected.tag === "unit" && !unit()) ||
        (selected.tag === "city" && city()?.team !== 0)
      )
        selected = { tag: "none" };
      if (intent === "rail" && (!unit() || locked())) intent = "move";
      const selectedUnit = unit(),
        c = city();
      const activeHost = selectedHost();
      if (
        focusedDrone !== null &&
        (!activeHost ||
          dronesAt(g, activeHost.id)[focusedDrone]?.state.mode !== "patrol")
      )
        focusedDrone = null;
      if (aiming && (!c || !cityReady(g, c, aiming))) aiming = null;
      if (
        intent === "fleet" &&
        (!selectedUnit || !formation(g, selectedUnit).length)
      )
        intent = "move";
      refreshScore();
      el("cash").innerHTML =
        '<span class="font-display text-[15px] text-brass/70">◆</span>' +
        g.cash[0] +
        '<span class="font-sans text-[12px] font-normal text-mist">+' +
        (match?.view.income ?? income(g, 0)) +
        '<span class="cash-per"> / turn</span></span>';
      const compact = compactOrders();
      document.body.classList.toggle("compactOrders", compact);
      controls.setAttribute("aria-pressed", String(guided));
      controls.textContent = guided ? "Simple controls ✓" : "Simple controls";
      details.hidden =
        !guided ||
        !!aiming ||
        scouting !== null ||
        intent !== "move" ||
        (!selectedUnit &&
          !(c && (c.level >= 2 || c.buildings.includes("battery"))));
      details.setAttribute("aria-expanded", String(showDetails));
      // The phone's quick-order rail has room for one short word.
      el("orderCaption").textContent = touch.matches
        ? showDetails
          ? "Fewer"
          : "More"
        : showDetails
          ? "Fewer orders"
          : "More orders";
      details.title = showDetails
        ? "Back to movement and basic orders"
        : c
          ? "Open airfield and view ranges"
          : "Show ranges, sensors, fleet and aircraft controls";
      const selectedUnitDrones = selectedUnit
        ? dronesAt(g, selectedUnit.id)
        : [];
      const selectedCityDrones = c ? dronesAt(g, cityBase(c.tile)) : [];
      renderHangar(
        // Phones keep the deck one tap away in the sheet even in simple controls.
        (compact &&
          !touch.matches &&
          !selectedUnitDrones.length &&
          !(
            c &&
            (hasStrike(c.tile) || selectedCityDrones.length || c.buyDrone)
          )) ||
          (training &&
            (training.index < 3 ||
              training.index === 4 ||
              (training.index === 5 &&
                g.op.seats[0].intel.ports.has(training.atlas.tile)))) ||
          aiming ||
          scouting !== null ||
          intent !== "move"
          ? null
          : c && (c.level >= 2 || (contest && c.buildings.includes("battery")))
            ? cityBase(c.tile)
            : selectedUnit &&
                (selectedUnit.kind === "carrier" ||
                  (!training && selectedUnitDrones.length))
              ? selectedUnit.id
              : null,
        locked(),
        c ? openings.get(c.tile) : undefined,
        "turn",
        focusedDrone,
      );
      const planesButton = document.getElementById("planesButton");
      if (planesButton) {
        planesButton.hidden = el("hangar").hidden;
        const caption = planesButton.querySelector("span");
        if (caption)
          caption.textContent = selectedUnitDrones.length
            ? "Drones"
            : c && c.level < 2
              ? "Battery"
              : "Planes";
      }
      const queued = g.op ? receipt() : undefined;
      const u = selectedUnit ?? queued;
      const empty = u?.kind === "carrier" && !available(g, u.id).length;
      const away = empty && u && stationed(g, u.id).some((f) => f.scout);
      const grounded =
        empty && u && stationed(g, u.id).some((f) => f.model === "multirole");
      const fightersOnly = empty && u && interceptors(g, u.id).length > 0;
      const airborne = u?.kind === "carrier" ? flightsAt(g, u.id) : [];
      const airStatus = airborne
        .map((flight) =>
          flight.role === "strike"
            ? flight.escorts?.length
              ? flight.ids.length -
                flight.escorts.length +
                " attacking · " +
                flight.escorts.length +
                " escorting"
              : flight.ids.length + " on strike"
            : flight.role === "returning"
              ? "Returning"
              : "Intercepting",
        )
        .join(" · ");
      const firing =
        u?.railTarget !== undefined
          ? "Railgun queued"
          : u?.jammedUntil
            ? "EMP · " +
              Math.ceil(u.jammedUntil - g.time) +
              "s · Half cover · Ranged 50%"
            : airStatus
              ? "Airborne"
              : fightersOnly
                ? u.stance === "hold"
                  ? "Holding fire"
                  : "Air defense"
                : away
                  ? "Scouting"
                  : grounded
                    ? "Grounded"
                    : empty
                      ? "Empty deck"
                      : u && guarding(g, u)
                        ? "Air defense"
                        : u?.kind === "armor"
                          ? samRadius(u)
                            ? "Laser AA · " + samRadius(u) + " hexes"
                            : "Laser offline"
                          : u?.target != null
                            ? "Target locked"
                            : u?.stance === "hold"
                              ? "Holding fire"
                              : "Auto fire";
      const status = airStatus
        ? airStatus
        : fightersOnly
          ? "Interceptors · " + interceptorRange + " hex cover"
          : away
            ? "No ready fighters"
            : grounded
              ? "Under repair"
              : empty
                ? "Transfer fighters"
                : u?.kind === "carrier"
                  ? guarding(g, u)
                    ? coverHexes(g, u.id) + " hex cover"
                    : strikeHexes(g) + " hex strike · " + strikePreview(g, u.id)
                  : u?.kind === "armor"
                    ? atSea(u)
                      ? "Landing craft"
                      : "Captures cities"
                    : u?.kind === "cruiser"
                      ? `${Math.round(attackRange(g, u) / Math.sqrt(3))} hex missiles · ${matchups.cruiser.surface} vs ships · ` +
                        (u.reloadAt > g.time
                          ? "Reload " + Math.ceil(u.reloadAt - g.time) + "s"
                          : "Ready")
                      : u?.kind === "submarine"
                        ? (u.reloadAt > g.time
                            ? "Reload " + Math.ceil(u.reloadAt - g.time) + "s"
                            : `3 close · 15 torpedo · ${matchups.submarine.surface} vs ships`) +
                          " · " +
                          (u.warningUntil > g.time
                            ? "Warning " +
                              durationLabel(u.warningUntil - g.time) +
                              " · "
                            : "") +
                          (u.blockading
                            ? contested(g, u)
                              ? "Contested"
                              : u.blockading === "area"
                                ? "Public blockade"
                                : "Blockading"
                            : u.submerged
                              ? visible(g, u, 1)
                                ? "Detected by sub"
                                : "Hidden · Subs only"
                              : u.revealedUntil > g.time
                                ? "Exposed " +
                                  durationLabel(u.revealedUntil - g.time)
                                : visible(g, u, 1)
                                  ? "Detected"
                                  : "Hidden")
                        : u?.kind === "supply"
                          ? (contest?.network.connected.has(
                              nearest(u.x, u.z).id,
                            )
                              ? "Supply hub online"
                              : "Hub disconnected") + " · Repairs 3 hexes"
                          : u?.kind === "landing"
                            ? "Mobile AA transport · 3 hexes"
                            : u?.kind === "frigate"
                              ? "3 hex range · " +
                                Math.round(captureStrength(u)) +
                                " capture"
                              : u?.kind === "battleship"
                                ? `${railReach(u)} hexes · ${u.reloadAt > g.time ? "Ready in " + Math.ceil(u.reloadAt - g.time) + "s" : railCooldown(u) + "s reload"} · ${effectLabel}`
                                : "3 hex range · Captures ports";
      const cover = u && g.op ? protection(g, u) : null;
      const repair = u && repairForecast(g, u);
      const repairSummary =
        u?.kind === "supply"
          ? '<small class="healing">Fleet &amp; 3 hexes · +5 HP active · +20 idle</small>'
          : "";
      const fleet = u && formation(g, u);
      const inRing =
        u &&
        fleet?.filter((v) =>
          inStation(u.kind === "carrier" ? v : u, u.kind === "carrier" ? u : v),
        ).length;
      const signal = u && contest && hasRadar(u);
      const airRadar = u && signal ? radarAirRange(u) : 0;
      const aaUnit =
        u && cover ? (g.units.find((v) => v.id === cover.aaSource) ?? u) : u;
      const lead = u?.kind === "carrier" ? u : fleet?.[0];
      const zone = lead ? blockadeRadius(g, lead) : 0;
      const drone =
        focusedDrone === null || !activeHost
          ? undefined
          : dronesAt(g, activeHost.id)[focusedDrone];
      const selectionHtml =
        drone && focusedDrone !== null
          ? `<div class="unitOverview">${hullBar("ASW drone " + (focusedDrone + 1), droneHP(drone), aircraftHP)}<small>Vision ${droneSight} · Flight ${droneRange} · Torpedo ${droneTorpedoRange}</small></div>`
          : u
            ? (g.op
                ? '<div class="unitOverview">' + hullBar(title(u), u.hp, u.max)
                : title(u) + " · " + Math.ceil(u.hp)) +
              (g.op ? "<small>AA " : " HP · AA ") +
              (samRadius(u)
                ? `${laserChance(u, "multirole")}% × ${samPower(u)} HP · ${laserChance(u, "missile")}% msl · ${laserRemaining(u)} shots`
                : cover?.aaHitPercent
                  ? `${cover.aaHitPercent}% × ${cover.aa} HP · ${shipShotsLeft(aaUnit!)} shots`
                  : surfaceUnits[u.kind].aaHitPercent
                    ? `— · ${shipShotsLeft(u)} shots`
                    : "—") +
              (g.op ? " · Vision " + unitVision(u) + "</small>" : "") +
              repairSummary +
              (repair
                ? repair.amount
                  ? `<small class="healing">+${repair.amount} HP ${repair.reason ? "if in supply range at turn end" : "if idle · " + repair.site}</small>`
                  : `<small class="noRepair">No repair · ${repair.site}</small>`
                : "") +
              (fleet?.length
                ? `<small class="fleetStatus">${u.kind === "carrier" ? inRing + "/" + fleet.length + " in formation" : "Carrier #" + u.leader} · ${cover?.fleet ? `+${formationBonus.block}% block · +${formationBonus.aa} AA` : "Regrouping"}</small>`
                : "") +
              "<small class=budget>" +
              Number(u.remaining.toFixed(1)) +
              " / " +
              moveLimit(g, u) +
              (u.kind === "armor"
                ? " points · " +
                  (atSea(u)
                    ? logisticsAt(g, u, "landing")
                      ? "1 per assisted hex"
                      : "2 per sea hex"
                    : "1 per land hex")
                : contest
                  ? " move points left</small>" +
                    '<small class="text-haze!">Open sea 0.8 · Coast 1.5 · Faster on trade lanes'
                  : " hexes left") +
              (u.search
                ? "</small><small>Noise " +
                  u.search.lastNoise +
                  " last turn · Stealth " +
                  signature(u).stealth +
                  (signature(u).coast ? " · Coast" : "")
                : "") +
              (g.op ? '</small></div><div class="unitReadout">' : "</small>") +
              (signal
                ? `<small class="signalReadout" title="Emission signature range (active radar scouts can spot you further over open water; mountains block ship radar)">Emission ${contactRange(g, u)} hexes${airRadar ? " · Air radar " + airRadar : ""}${zone ? " · Blockade " + zone + " hexes" : ""}</small>`
                : "") +
              "<small>" +
              (queued
                ? progress(queued) +
                  (queued.railTarget !== undefined
                    ? ""
                    : queued.target !== null
                      ? " · Attack order"
                      : " · Move order")
                : firing) +
              " · " +
              status +
              (contest && (u.kind === "carrier" || u.kind === "cruiser")
                ? (() => {
                    const space = airspaceAt(g, u);
                    const noHigh =
                      g.rules.trials &&
                      space.airFriendly > 0 &&
                      !space.highFriendly;
                    return (
                      "</small><small>" +
                      space.label +
                      (noHigh ? " · No bomber intercept" : "") +
                      " · Known cover"
                    );
                  })()
                : "") +
              (cover && (cover.missile || cover.torpedo)
                ? `</small><small class=protection>Missile ${cover.missile}% · Torpedo ${cover.torpedo}%${cover.escorts ? " · " + cover.escorts + " nearby" : ""}`
                : "") +
              (g.op && u.kind !== "armor"
                ? "</small><small class=experience>" +
                  rankLabel(u) +
                  " · " +
                  Math.floor(u.xp) +
                  (rank(g, u) >= (g.rules.trials ? 3 : 2)
                    ? ""
                    : " / " + [40, 100, 200][rank(g, u)]) +
                  " XP" +
                  (trainingYard(g, u) && unitRepair(g, u)
                    ? " · Training +" + Math.min(20, 40 - u.xp)
                    : "")
                : "") +
              (g.op ? "</small></div>" : "</small>")
            : c
              ? c.name +
                " · Lv " +
                c.level +
                (g.op
                  ? "<small>AA " +
                    cityAA(c) +
                    " · Vision " +
                    cityVision(c, !!g.op.contest) +
                    (g.op.contest && portSonar(c)
                      ? " · Sonar " + portSonar(c)
                      : "") +
                    (contest && c.level >= 2
                      ? "</small><small>Runway " +
                        Math.ceil(runwayHP(c)) +
                        " HP" +
                        (runwayClosed(c) ? " · Closed until 40 HP" : "")
                      : "") +
                    (contest
                      ? "</small><small>" +
                        airspaceAt(g, tiles[c.tile]).label +
                        " · Known cover"
                      : "") +
                    "</small>"
                  : " · AA " + cityAA(c)) +
                (g.op
                  ? "<small class=economy>" +
                    "◆ +" +
                    cityIncome(g, c) +
                    " / turn" +
                    (tradeBonus(g, c)
                      ? " · incl. +" + tradeBonus(g, c) + " trade"
                      : g.lanes.has(c.tile)
                        ? " · Trade blocked"
                        : " · Home port") +
                    "</small>" +
                    (c === crown
                      ? "<small>" + crownStatus(c) + "</small>"
                      : "") +
                    (c.buildings.length
                      ? "<small class=facilities>" +
                        c.buildings
                          .map((k) =>
                            expandedFleet && k === "walls"
                              ? "Walls " + Math.ceil(wallHP(c)) + " HP"
                              : names[k],
                          )
                          .join(" · ") +
                        "</small>"
                      : "")
                  : "") +
                "<small>" +
                (!supplied(g, c)
                  ? expandedFleet
                    ? (c === crown
                        ? "Isolated · "
                        : "Isolated " + isolationTurns(c) + "/5 · ") +
                      (productionRate(c) === 1
                        ? "Reserves"
                        : productionRate(c) > 0
                          ? "Half output"
                          : "No output")
                    : "Cut off · No income or production"
                  : g.op && c.jobs.length
                    ? c.jobs.length +
                      " / " +
                      buildSlots(c) +
                      " slots · " +
                      c.jobs.map((j) => names[j.kind]).join(" + ")
                    : c.jobs.length
                      ? c.jobs
                          .map(
                            (j) =>
                              names[j.kind] +
                              " · " +
                              (j.remaining
                                ? durationLabel(j.remaining)
                                : "Waiting for space"),
                          )
                          .join("</small><small>")
                      : g.op
                        ? "Production ready"
                        : "+" + cityIncome(g, c) + " credits / turn") +
                "</small>"
              : ordered && progress(ordered)
                ? title(ordered) +
                  " · " +
                  progress(ordered) +
                  "<small>" +
                  (ordered.railTarget !== undefined
                    ? effectLabel
                    : ordered.target !== null
                      ? ordered.path.length && ordered.targetMode !== "pursue"
                        ? "Move + attack"
                        : ordered.blockading === "area"
                          ? "Blockade + attack"
                          : "Attack order"
                      : "Move order") +
                  "</small>"
                : "";
      if (lastSelection !== selectionHtml) {
        const info = el("selection");
        const scroll = info.querySelector(".unitReadout")?.scrollLeft ?? 0;
        info.innerHTML = lastSelection = selectionHtml;
        const readout = info.querySelector(".unitReadout");
        if (readout) readout.scrollLeft = scroll;
      }
      alertButton.hidden =
        focusedDrone !== null ||
        !!training ||
        !contest ||
        !u ||
        scouting !== null;
      alertButton.disabled = !planning();
      const watching = !!u && alerts.active(u.id);
      alertButton.setAttribute("aria-pressed", String(watching));
      el("alertCaption").textContent =
        (watching ? "Alert on" : "Alert") + (touch.matches ? "" : " · A");
      el("selection").title = c
        ? c.buildings
            .map((k) =>
              expandedFleet && k === "walls"
                ? "Walls " + Math.ceil(wallHP(c)) + " HP"
                : names[k],
            )
            .join(" · ")
        : "";
      const left = Math.ceil(300 - g.time);
      el("phase").innerHTML =
        (match?.locked
          ? "Orders locked"
          : locked()
            ? g.settling
              ? returningOnly()
                ? "Returning"
                : "Finishing attacks"
              : "Resolving"
            : "Planning") +
        "<small>" +
        (contest
          ? "Turn " + (contest.round + 1)
          : durationLabel(left) + " left") +
        "</small>";
      if (!training) {
        const move = planning() ? nextMove() : null;
        early.hidden = !move?.next;
        const suggested = move?.next;
        const label =
          guided &&
          suggested &&
          suggested.tag !== "strike" &&
          !(suggested.tag === "unit" && alerts.pending.has(suggested.id))
            ? suggested.tag === "city"
              ? "Choose production"
              : (selectedUnit?.kind === unit(suggested)!.kind
                  ? "Next "
                  : "Select ") + names[unit(suggested)!.kind].toLowerCase()
            : move?.next
              ? (move.next.tag === "strike"
                  ? strikeLabel(move.next.kind)
                  : move.next.tag === "city"
                    ? "Next city"
                    : alerts.pending.has(move.next.id)
                      ? "View alert"
                      : "Next unit") +
                " · " +
                move.count
              : locked()
                ? match
                  ? "Locked"
                  : "Resolving…"
                : "End turn";
        if (touch.matches) {
          // Phones: the unit to visit is the headline, "Next" a quiet kicker
          // and the remaining count a badge, so the button reads on one line.
          const [head, count = ""] = label.split(" · ");
          // "Choose production" splits the same way, or it clips on a 320px
          // phone.
          const visit = head.match(
            /^(Select|Next|Choose) (?!unit$|city$)(.+)$/,
          );
          const kicker = visit?.[1] === "Choose" ? "Choose" : "Next";
          const main = visit
            ? visit[2][0].toUpperCase() + visit[2].slice(1)
            : head;
          const key = [visit ? kicker : "", main, count].join("|");
          // Lessons write the plate's text directly, so check the parts exist.
          if (go.dataset.label !== key || !go.querySelector(".goMain")) {
            go.dataset.label = key;
            const part = (className: string, text: string) => {
              const span = document.createElement("span");
              span.className = className;
              span.textContent = text;
              return span;
            };
            go.setAttribute("aria-label", label);
            go.replaceChildren(
              ...(visit ? [part("goKicker", kicker)] : []),
              part("goMain", main),
              ...(count ? [part("goCount", count)] : []),
            );
          }
        } else {
          const text =
            label + (move ? "  ↵" : label === "End turn" ? "  ▶" : "");
          if (go.textContent !== text) go.textContent = text;
        }
        if (move) go.setAttribute("aria-keyshortcuts", "Enter");
        else go.removeAttribute("aria-keyshortcuts");
        go.title = move?.next
          ? move.next.tag === "strike"
            ? "Enter · " +
              city({ tag: "city", id: move.next.id })!.name +
              " · " +
              strikeLabel(move.next.kind) +
              " · Choose a target"
            : "Enter · Visit the next ready unit or city without changing orders"
          : move
            ? "Enter · Resolve both sides’ orders"
            : "";
        go.disabled =
          (!!aiming && !strikeVisit) ||
          locked() ||
          (!!contest && scouting !== null);
      }
      document.body.classList.toggle("cityAim", !!aiming);
      suggestedMarker = "";
      const noting = performance.now() < expires;
      const message = training && !noting ? "" : hint();
      // Phones keep the board clear: only short-lived notes and instructions
      // for an active targeting mode, never the standing coaching tips.
      const targeting = !!aiming || scouting !== null || intent !== "move";
      el("message").textContent = !touch.matches
        ? message
        : noting || targeting
          ? message
              .replace(/\bClick\b/g, "Tap")
              .replace(/\bclick\b/g, "tap")
              .replace(/ · (Enter skips · )?Esc cancels$/, "")
              .replace(/\.? Esc cancels\.$/, ".")
              .replace(/ or press Esc(\.?)$/, ".")
          : "";
      document.body.classList.toggle(
        "aim",
        intent !== "move" && !!selectedUnit && !locked(),
      );
      actions();
    }
    let hover: Tile | null = null,
      drag: { x: number; y: number; moved: boolean } | null = null;
    const canvas = view.canvas;
    touchBoard(
      canvas,
      panMap,
      zoomMap,
      (x, y, element) => {
        const badge = element.closest<HTMLButtonElement>("#markers button");
        if (badge) return badge.click();
        if (revealing) return inspectAt(x, y);
        if (
          element.closest(
            "[data-awacs],[data-drone],[data-enemy-drone],[data-city-preview]",
          )
        )
          return routeTap(element);
        boardTap(x, y);
      },
      signal,
    );
    document.getElementById("sheetDismiss")?.addEventListener(
      "click",
      () => {
        if (aiming) return stopAiming();
        if (scouting !== null || intent !== "move") return choose(selected);
        choose({ tag: "none" });
      },
      { signal },
    );
    canvas.onpointerdown = (e) => {
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, moved: false };
    };
    canvas.onpointermove = (e) => {
      if (drag) {
        const x = e.clientX - drag.x,
          y = e.clientY - drag.y;
        if (drag.moved || Math.hypot(x, y) > 5) {
          drag = { x: e.clientX, y: e.clientY, moved: true };
          panMap(x, y);
          hover = null;
        }
      } else hover = view.pick(e.clientX, e.clientY);
    };
    canvas.onpointerleave = () => (hover = null);
    canvas.onpointercancel = () => (drag = null);
    canvas.onpointerup = (e) => {
      const click = drag && !drag.moved;
      drag = null;
      if (click) boardTap(e.clientX, e.clientY);
    };
    function unitNear(x: number, y: number) {
      return (
        view.pickHull(x, y) ??
        g.units
          .filter((u) => visible(g, u))
          .map((u) => {
            const v = projected(u);
            return {
              u,
              d: Math.hypot(x - v.x, y - v.y + view.scale * 0.35),
            };
          })
          .filter(
            (v) => v.d < view.scale * (v.u.kind === "carrier" ? 1.45 : 0.9),
          )
          .sort((a, b) => a.d - b.d)[0]?.u
      );
    }
    function boardTap(x: number, y: number) {
      hover = null;
      if (revealing) return inspectAt(x, y);
      const p = view.pick(x, y);
      const center = view.project(p.x, p.z, view.groundHeight(p.x, p.z));
      if (Math.hypot(center.x - x, center.y - y) > view.scale * 1.3)
        return notify("Choose a hex inside the map.", true);
      if (intent === "rail") return target(p.id);
      if (
        (aiming || intent === "attack") &&
        contest &&
        !training &&
        seen(g, p) &&
        g.cities.some((c) => c.tile === p.id && c.team === 1) &&
        (aiming || unit()?.kind === "carrier" || unit()?.kind === "cruiser")
      )
        return cityClick(p.id);
      const near = unitNear(x, y);
      if (near) unitClick(near);
      else if (
        (g.op.seats[0].intel.ports.has(p.id) || featured(p.id)) &&
        g.cities.some((c) => c.tile === p.id)
      )
        cityClick(p.id);
      else target(p.id);
    }
    canvas.onwheel = (e) => {
      e.preventDefault();
      zoomMap(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
    };
    const footer = document.querySelector("footer")!;
    footer.addEventListener(
      "wheel",
      (event) => {
        if (!(event.target instanceof Element) || event.deltaX || event.ctrlKey)
          return;
        const row = event.target.closest(
          ".productionItems,.productionTabs,.unitReadout,#actions",
        );
        if (!row || row.scrollWidth <= row.clientWidth) return;
        event.preventDefault();
        row.scrollLeft +=
          event.deltaY *
          (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1);
      },
      { passive: false, signal },
    );
    const measureActionBar = new ResizeObserver(() => {
      const bar = el("actionBar");
      el("message").style.bottom = touch.matches
        ? ""
        : (bar.offsetHeight ? bar.offsetHeight + 24 : 20) + "px";
    });
    measureActionBar.observe(el("actionBar"));
    cleanups.push(() => measureActionBar.disconnect());
    const updateRanges = rangeKey(el("rangeKey"), el("routes"));
    let lastSvg = "";
    let chartSize = -1;
    function drawChart() {
      const { chart } = g.op.seats[0].intel;
      const origin = view.project(0, 0),
        scale = view.scale;
      const path = el("explored");
      if (chartSize !== chart.size) {
        el("uncharted").style.display = "block";
        chartSize = chart.size;
        path.setAttribute(
          "d",
          Array.from(chart, (id) => {
            const p = tiles[id];
            return (
              "M" +
              p.x.toFixed(3) +
              " " +
              (p.z - 1.01).toFixed(3) +
              "l.875 .505v1.01l-.875 .505l-.875 -.505v-1.01Z"
            );
          }).join(""),
        );
      }
      path.setAttribute(
        "transform",
        `translate(${origin.x} ${origin.y}) scale(${scale} ${scale * 0.8})`,
      );
      el("sector").setAttribute(
        "patternTransform",
        `translate(${origin.x} ${origin.y}) scale(${scale / 10})`,
      );
    }
    function strikeArrow(
      start: { x: number; y: number },
      target: StrikeTarget,
      kind: CityStrike,
      queued: boolean,
    ) {
      const v =
        "site" in target ? view.project(target.x, target.z) : projected(target);
      const dx = v.x - start.x,
        dy = v.y - start.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 1) return "";
      const bend =
        (kind === "air" ? -1 : kind === "bomber" ? 0 : 1) *
        Math.min(0.47, 54 / distance);
      const cx = start.x + dx / 2 - dy * bend,
        cy = start.y + dy / 2 + dx * bend;
      const angle = Math.atan2(v.y - cy, v.x - cx);
      const gap =
        kind === "bomber"
          ? Math.min(distance * 0.55, 42)
          : Math.min(distance * 0.32, aiming ? 22 : 16);
      const x = v.x - Math.cos(angle) * gap,
        y = v.y - Math.sin(angle) * gap;
      const path = `M${start.x} ${start.y} Q${cx} ${cy} ${x} ${y}`;
      const color =
        kind === "air" ? "#92f6ff" : kind === "bomber" ? "#d3beff" : "#ffba68";
      const width = queued || aiming ? 3 : 2;
      return `<g ${queued ? "data-city-order" : "data-city-preview"}="${kind}" data-target-id="${target.id}" fill="none">
    <path d="${path}" stroke="#071b2e" opacity=".72" stroke-width="${width + 2}"/>
    <path d="${path}" stroke="${color}" stroke-width="${width}" ${queued ? "" : 'stroke-dasharray="4 5"'}/>
    <g transform="translate(${x} ${y}) rotate(${(angle * 180) / Math.PI})">
      <path d="M3 0 L-11 -7 L-8 0 L-11 7 Z" stroke="#071b2e" stroke-width="1.5" fill="${color}"/>
      ${queued ? "" : `<circle class="strikeTip" cx="-5" r="11" fill="transparent"><title>Queue ${strikeLabel(kind)} · ${"site" in target ? target.city.name : title(target) + " #" + target.id}</title></circle>`}
    </g>
    ${queued ? `<circle cx="${v.x}" cy="${v.y}" r="14" stroke="${color}" stroke-width="2"/>` : ""}
  </g>`;
    }
    function railPreview(ship: Unit, aim: Tile | undefined | null) {
      const origin = view.project(ship.x, ship.z);
      const r = railReach(ship) * Math.sqrt(3) * view.scale;
      let svg =
        intent === "rail"
          ? `<ellipse data-rail-range="" cx="${origin.x}" cy="${origin.y}" rx="${r}" ry="${r * 0.8}" stroke="#88def8" stroke-width="1.5" stroke-dasharray="7 4" fill="#47bdff0b"/>`
          : "";
      if (!aim) return svg;
      const point = view.project(aim.x, aim.z);
      const lit = seen(g, aim);
      const mark = lit ? footprint(g, ship, aim.id) : null;
      if (!mark)
        return (
          svg +
          svgChip(
            point.x,
            point.y - 30,
            !lit ? "Needs vision" : "Out of range or blocked",
          )
        );
      const warning = new Set<number>();
      if (railRule === "friendly") {
        for (const v of g.units) {
          if (
            v === ship ||
            v.team !== ship.team ||
            targetClass(v) === "submarine"
          )
            continue;
          const cell = nearest(v.x, v.z).id;
          if (mark.cells.includes(cell)) warning.add(cell);
        }
        for (const c of g.cities)
          if (c.team === ship.team && wallHP(c) && mark.cells.includes(c.tile))
            warning.add(c.tile);
      }
      const color = warning.size ? "#ff886f" : "#90e8ff";
      svg += `<g data-rail-preview="${aim.id}" data-friendly-risk="${warning.size}" stroke-linejoin="round">`;
      if (railRule === "pulse") {
        const radius = 2 * Math.sqrt(3) * view.scale;
        svg += `<ellipse cx="${point.x}" cy="${point.y}" rx="${radius}" ry="${radius * 0.8}" fill="#9c84ff24" stroke="#ccc3ff" stroke-width="1.5" stroke-dasharray="3 3"/>`;
      }
      for (const id of mark.cells) {
        const cell = tiles[id],
          p = view.project(cell.x, cell.z);
        const ink = warning.has(id)
          ? "#ff583c"
          : id === aim.id
            ? "#ffdb85"
            : mark.splash.includes(id)
              ? "#ffab71"
              : "#82defd";
        svg += `<path d="M0 -1 L.866 -.5 V.5 L0 1 L-.866 .5 V-.5 Z" transform="translate(${p.x} ${p.y}) scale(${view.scale * 0.96} ${view.scale * 0.768})" stroke="${ink}" vector-effect="non-scaling-stroke" stroke-width="1.5" fill="${ink}" fill-opacity="${warning.has(id) ? 0.68 : 0.25}"/>`;
      }
      svg += `<path d="M${origin.x} ${origin.y} L${point.x} ${point.y}" stroke="${color}" stroke-width="2" stroke-dasharray="7 4" />
      <circle cx="${point.x}" cy="${point.y}" r="5" fill="#ffdb85" stroke="#071d2e" stroke-width="1.5"/></g>`;
      if (warning.size)
        svg += svgChip(
          point.x,
          point.y - Math.max(45, view.scale * 2.4),
          "Friendly fire · " + warning.size + " at risk",
        );
      return svg;
    }
    function attackLine(
      from: { x: number; y: number },
      to: { x: number; y: number },
      drop?: { x: number; y: number },
    ) {
      const via = drop ? `L${drop.x} ${drop.y}` : "";
      const marker = drop
        ? `<circle data-drone-drop="" cx="${drop.x}" cy="${drop.y}" r="5" fill="#172936" stroke="#ff684c" stroke-width="2"/>`
        : "";
      return `<g data-attack-line="" pointer-events="none"><path d="M${from.x} ${from.y}${via}L${to.x} ${to.y}" fill="none" stroke="#ff684c" stroke-width="3" stroke-dasharray="7 4"/>${marker}<circle cx="${to.x}" cy="${to.y}" r="24" fill="none" stroke="#ff684c" stroke-width="3"/></g>`;
    }
    function overlay(renderTime: number) {
      const vision = g.op ? sources(g, 0) : [];
      visibleById.clear();
      for (const a of g.units)
        if (visible(g, a, 0, vision)) visibleById.set(a.id, a);
      const u = unit(),
        focused = u ?? receipt();
      const resolving = match?.replaying ?? running();
      const overview =
        !training &&
        !revealing &&
        view.scale < 14 &&
        !resolving &&
        !aiming &&
        scouting === null &&
        intent === "move" &&
        selected.tag === "none";
      const groups = overview
        ? chartGroups(visibleById.values(), view.scale)
        : undefined;
      const routes = el("routes");
      routes.classList.toggle("chartOverview", overview);
      routes.classList.toggle(
        "plotting",
        !!u &&
          !training &&
          !resolving &&
          intent === "move" &&
          scouting === null &&
          !aiming &&
          !!(hover || u.path.length),
      );
      el("markers").classList.toggle("resolving", resolving && !training);
      let svg = "";
      const ellipse = (
        pos: { x: number; z: number },
        radius: number,
        style: string,
      ) => {
        const p = view.project(pos.x, pos.z),
          r = radius * view.scale;
        return `<ellipse cx="${p.x}" cy="${p.y}" rx="${r}" ry="${r * 0.8}" ${style}/>`;
      };
      if (g.op) {
        drawChart();
        if (survival && !revealing) {
          const count = Math.min(
            survival.zones.length,
            activeZoneCount(g.time),
          );
          for (let i = 0; i < count; i++) {
            const tile = tiles[survival.zones[i]];
            const p = view.project(tile.x, tile.z);
            const r = Math.min(32, Math.max(14, view.scale * 0.85));
            svg += `<g data-raider-zone="${i + 1}" transform="translate(${p.x} ${p.y})" aria-label="Raider zone ${i + 1}">
            <path d="M0 -${r} L${r} 0 0 ${r} -${r} 0 Z" fill="#ee623623" stroke="#ff8668" stroke-width="2"/>
            <path d="M0 -5 L5 0 0 5 -5 0 Z" fill="#ff8668" stroke="#371814" stroke-width="1.5"/>
          </g>`;
          }
        }
        for (const e of echoes(g, 0)) {
          const tile = tiles[e.tile],
            p = view.project(tile.x, tile.z),
            ink = e.strength === "strong" ? "#ffd166" : "#b9cbd6";
          svg += ellipse(
            tile,
            e.radius * Math.sqrt(3),
            `data-echo="${e.strength}" stroke="${ink}" stroke-width="2" stroke-dasharray="4 6" fill="${ink}10"`,
          );
          svg += `<text x="${p.x}" y="${p.y - 6}" text-anchor="middle" font-size="14" font-weight="bold" fill="${ink}" stroke="#102638" stroke-width="4" paint-order="stroke">${e.buoy ? "Buoy" : "?"} · ${e.strength} noise</text>`;
        }
        for (const ship of g.units)
          if (ship.blockading === "area") {
            const ink = contested(g, ship) ? "#a9bdc5" : "#ffb84d";
            svg += ellipse(
              ship,
              areaRadius * Math.sqrt(3),
              `data-blockade="area" stroke="${ink}" stroke-width="2" stroke-dasharray="11 5" fill="${ink}12"`,
            );
          }
        const inView = (p: { x: number; z: number }) =>
          fogLifted(g) || vision.some((s) => inSight(g, s, p));
        if (!contest)
          svg += `<defs><mask id="vision"><rect width="100%" height="100%" fill="white"/>${vision
            .map((s) => ellipse(s, s.radius, 'fill="black"'))
            .join(
              "",
            )}</mask></defs><rect data-fog="" mask="url(#vision)" width="100%" height="100%" fill="#071833" opacity=".58"/>`;
        const port = city();
        if (contest && port && port.team === 0) {
          const p = tiles[port.tile],
            start = view.project(p.x, p.z);
          if (!aiming && scouting === null)
            svg += ellipse(
              p,
              cityVision(port, true) * Math.sqrt(3),
              'data-city-vision="" stroke="#a2e5ff" stroke-width="1.5" stroke-dasharray="2 5" fill="none"',
            );
          const sonar = portSonar(port);
          if (sonar && !aiming && scouting === null)
            svg += ellipse(
              p,
              sonar * Math.sqrt(3),
              'data-port-sonar="" stroke="#6ef0d1" stroke-width="1.8" stroke-dasharray="6 4" fill="#6ef0d10a"',
            );
          if (wallHP(port) > 0 && !aiming && supplied(g, port)) {
            svg += ellipse(
              p,
              coastalGuns.range * Math.sqrt(3),
              'data-coastal="" stroke="#ffcc74" stroke-width="1.8" stroke-dasharray="4 5" fill="#ffd7630d"',
            );
          }
          if (
            expandedFleet &&
            supplied(g, port) &&
            scouting === null &&
            coverHexes(g, cityBase(port.tile)) === interceptorRange &&
            (!aiming || aiming === "bomber")
          ) {
            svg += ellipse(
              p,
              interceptorRange * Math.sqrt(3),
              'data-interceptor-range="" stroke="#64ffda" stroke-width="1.5" stroke-dasharray="6 5" fill="none"',
            );
          }
          if (aiming) {
            svg += ellipse(
              p,
              cityRange(g, aiming, cityBase(port.tile)) * Math.sqrt(3),
              'data-city-range="' +
                aiming +
                '" stroke="#ffcb67" stroke-width="2" stroke-dasharray="7 5" fill="#ffc25411"',
            );
            for (const t of g.units)
              if (cityTarget(g, port, aiming, t)) {
                const v = projected(t);
                svg += `<circle data-city-target="${t.id}" cx="${v.x}" cy="${v.y}" r="21" fill="#ff784129" stroke="#ffda64" stroke-width="3"/>`;
              }
          }
          const orders = contest.cityOrders.get(cityBase(port.tile));
          for (const kind of strikeKinds) {
            const order = orders?.[kind];
            if (order) {
              const t =
                order.target < 0
                  ? portTarget(g, order.target)
                  : g.units.find((t) => t.id === order.target);
              if (
                t &&
                ("site" in t ? seen(g, tiles[t.city.tile]) : visible(g, t))
              )
                svg += strikeArrow(start, t, kind, true);
            }
            if (
              locked() ||
              scouting !== null ||
              (aiming ? aiming !== kind : order)
            )
              continue;
            for (const t of openings.get(port.tile)?.[kind] ?? [])
              if (
                "site" in t
                  ? seen(g, tiles[t.city.tile]) &&
                    !sites.some(
                      (site) =>
                        portTargetId(t.city.tile, site) === order?.target,
                    )
                  : t.id !== order?.target && visible(g, t)
              )
                svg += strikeArrow(start, t, kind, false);
          }
        }
        if (u && contest?.options.trials && scouting === null) {
          for (const ship of g.units) {
            if (
              ship.team ||
              (ship.kind !== "supply" && ship.kind !== "landing")
            )
              continue;
            if (
              ship !== u &&
              !(ship.kind === "landing"
                ? u.kind === "armor"
                : u.hp < u.max || u.kind === "carrier")
            )
              continue;
            svg += ellipse(
              ship,
              supportRadius * Math.sqrt(3),
              'data-logistics="" stroke="#86edb4" stroke-width="2" stroke-dasharray="5 4" fill="#74eca914"',
            );
          }
        }
        if (u && u.hp < u.max && scouting === null) {
          for (const c of g.cities) {
            if (c.team !== 0 || !supplied(g, c)) continue;
            const yard = c.buildings.includes("shipyard") && u.kind !== "armor";
            const radius = yard ? shipyardRadius : 2;
            const p = tiles[c.tile];
            if (
              Math.hypot(u.x - p.x, u.z - p.z) >
              (radius + moveLimit(g, u) * (u.kind === "armor" ? 1 : 1.25)) *
                Math.sqrt(3)
            )
              continue;
            svg += ellipse(
              p,
              radius * Math.sqrt(3),
              'data-repair-zone="" stroke="#86edb4" stroke-width="2" stroke-dasharray="5 4" fill="#74eca914"',
            );
          }
        }
        if (u && scouting === null)
          svg += ellipse(
            u,
            unitVision(u) * Math.sqrt(3),
            'data-sight="" stroke="#8be5ff" stroke-width="1.6" stroke-dasharray="2 5" fill="none"',
          );
        if (contest && u && hasRadar(u) && scouting === null) {
          svg += ellipse(
            u,
            contactRange(g, u) * Math.sqrt(3),
            'data-emissions="" stroke="#ffc36e" stroke-width="2" stroke-dasharray="7 6" fill="none"',
          );
        }
        const fleetHome =
          focused?.kind === "carrier" ? focused.id : focused?.leader;
        for (const ally of g.units) {
          if (
            ally.id === fleetHome ||
            ally.team ||
            !provider(ally) ||
            (!screening(g, ally) && (!u || !protects(ally, u)))
          )
            continue;
          const active = screening(g, ally);
          svg += ellipse(
            ally,
            escortRadius * Math.sqrt(3),
            `data-cover="${ally.id}" stroke="#85cbff" stroke-width="${active ? 3 : 1.8}" fill="${active ? "#7cdfff35" : "#7cdfff12"}" stroke-dasharray="${active ? "none" : "7 4"}"`,
          );
        }
        if (
          focused &&
          (focused.kind === "carrier" || focused.leader !== null)
        ) {
          const carrier =
            focused.kind === "carrier"
              ? focused
              : g.units.find((v) => v.id === focused.leader);
          if (carrier) {
            const center = projected(carrier);
            const radius = blockadeRadius(g, carrier);
            if (radius)
              svg += ellipse(
                carrier,
                radius * Math.sqrt(3),
                'data-blockade="fleet" stroke="#ff866d" stroke-width="2" stroke-dasharray="12 4" fill="#ff866d10"',
              );
            svg += ellipse(
              carrier,
              escortRadius * Math.sqrt(3),
              `data-fleet-radius="" data-cover="${carrier.id}" stroke="#63ffdc" stroke-width="${screening(g, carrier) ? 4 : 2.5}" fill="${screening(g, carrier) ? "#34eec935" : "#34eec916"}"`,
            );
            for (const v of formation(g, carrier)) {
              const dest = projected(v);
              const offset = stationAt(v, carrier);
              if (
                !inStation(v, carrier) &&
                !running() &&
                !tiles[nearest(offset.x, offset.z).id].land
              )
                svg += ellipse(
                  offset,
                  0.58,
                  'data-station="" stroke="#ffde92" stroke-width="2" stroke-dasharray="3 3" fill="none"',
                );
              svg += `<line data-fleet-link="${v.id}" x1="${center.x}" y1="${center.y}" x2="${dest.x}" y2="${dest.y}" stroke="${linked(g, v) ? "#63ffdc" : "#ffcb6c"}" stroke-width="2" stroke-dasharray="4 4"/>`;
            }
          }
        }
        if (
          port?.team === 0 &&
          supplied(g, port) &&
          port.buildings.includes("shipyard")
        )
          svg += ellipse(
            tiles[port.tile],
            shipyardRadius * Math.sqrt(3),
            'data-yard="" fill="#56efa011" stroke="#73efae" stroke-width="2" stroke-dasharray="6 3"',
          );
        for (const effect of deflections) {
          const p = view.project(effect.x, effect.z, effect.y);
          svg += `<text x="${p.x}" y="${p.y - 39}" text-anchor="middle" fill="#98ffe0" stroke="#092233" stroke-width="4" paint-order="stroke" font-family="B" font-size="18">${effect.text}</text>`;
        }
        if (g.remote?.projectiles)
          svg += projectileOverlay(
            g.remote.projectiles,
            view.project,
            view.scale,
          );
        for (const r of g.air.rounds) {
          const threatened = g.units.find((v) => v.id === r.to);
          if (r.team && threatened && (r.torpedo || r.missile)) {
            const p = view.project(threatened.x, threatened.z);
            svg += `<g data-warning=""><circle cx="${p.x}" cy="${p.y}" r="26" fill="#fc432930" stroke="#ff8068" stroke-width="3"/><text x="${p.x}" y="${p.y - 35}" text-anchor="middle" fill="#ffab86" stroke="#122835" stroke-width="4" paint-order="stroke" font-size="18" font-family="B">${r.torpedo ? "TORPEDO" : "MISSILE"} ↓</text></g>`;
          }
          if (threatened && r.source === "walls") {
            const start = tiles[cityTileOfBase(r.from)],
              end = view.position(threatened);
            const t = clamp01(
              1 - (r.arrival - renderTime) / coastalGuns.duration,
            );
            const at = (f: number) =>
              view.project(
                start.x + (end.x - start.x) * f,
                start.z + (end.z - start.z) * f,
                0.5 + 1.65 * Math.sin(f * Math.PI),
              );
            if (!r.team || inView(start)) {
              const a = at(Math.max(0, t - 0.17)),
                b = at(t);
              svg += `<g data-coastal-shot=""><path d="M${a.x} ${a.y}L${b.x} ${b.y}" stroke="#ffb648" stroke-width="3"/><circle cx="${b.x}" cy="${b.y}" r="4" fill="#fff8bd" stroke="#bb6726"/></g>`;
            }
            continue;
          }
          if (!threatened || (!r.torpedo && !r.missile)) continue;
          const torpedo = r.torpedo;
          const from = torpedo?.from ?? r.missile!;
          const end = torpedo?.end ?? view.position(threatened);
          const t = clamp01(
            1 - (r.arrival - renderTime) / (torpedo?.duration ?? missileTime),
          );
          const at = (u: number) => {
            const f = torpedo ? u : u * (0.67 + 0.33 * u);
            return {
              x: from.x + (end.x - from.x) * f,
              z: from.z + (end.z - from.z) * f,
            };
          };
          const along = (u: number) => {
            const pos = at(u);
            return view.project(
              pos.x,
              pos.z,
              torpedo ? 0 : 0.46 + Math.sin(Math.PI * u) * 3.5,
            );
          };
          // Keep the incoming warning, but only draw the final approach of an unseen launch.
          const hiddenLaunch = torpedo && r.team && !visibleById.has(r.from);
          const first = hiddenLaunch
            ? 1 -
              (2 * Math.sqrt(3)) / Math.hypot(end.x - from.x, end.z - from.z)
            : 0;
          if (t < first || (!torpedo && r.team && !inView(at(t)))) continue;
          const head = along(t),
            prev = along(Math.max(first, t - 0.015));
          const heading =
            (Math.atan2(head.y - prev.y, head.x - prev.x) * 180) / Math.PI;
          const color = r.team ? "#ff805d" : "#7ffaff";
          if (torpedo && r.team) {
            const q = along(1);
            svg +=
              '<path d="M' +
              head.x +
              " " +
              head.y +
              "L" +
              q.x +
              " " +
              q.y +
              '" stroke="#ff8164" stroke-dasharray="6 4" stroke-width="2"/>';
          }
          svg += torpedo ? '<g data-torpedo="">' : '<g data-missile="">';
          const length = torpedo ? 0.23 : 0.19;
          let lastPoint = head;
          for (let i = 1; i <= 9; i++) {
            const u = t - (length * i) / 9;
            if (!torpedo && r.team && !inView(at(Math.max(0, u)))) break;
            const tail = along(Math.max(first, u));
            const d =
              "M" +
              lastPoint.x +
              " " +
              lastPoint.y +
              "L" +
              tail.x +
              " " +
              tail.y;
            const opacity = 1 - i / 10;
            svg +=
              '<path d="' +
              d +
              '" stroke="' +
              (torpedo ? "#dcffff" : color) +
              '" stroke-linecap="round" stroke-opacity="' +
              opacity +
              '" stroke-width="' +
              (torpedo ? 2 + i * 0.48 : 4 - i * 0.22) +
              '"/>';
            if (torpedo)
              svg +=
                '<circle cx="' +
                tail.x +
                '" cy="' +
                tail.y +
                '" r="' +
                (0.65 + i * 0.13) +
                '" fill="#fff" opacity="' +
                opacity +
                '"/>';
            lastPoint = tail;
            if (u <= first) break;
          }
          svg +=
            '<g transform="translate(' +
            head.x +
            " " +
            head.y +
            ") rotate(" +
            heading +
            ')">' +
            (torpedo
              ? ""
              : '<circle r="7" fill="#ffbd56" opacity=".32"/><path d="M-10 0L-2 -3L6 0L-2 3Z" fill="#fff9cf" stroke="#f6b342"/>') +
            "</g></g>";
        }
        for (const [key, flight] of g.air.flights) {
          const friendly = g.air.fighters.some(
            (f) => !f.team && flight.ids.includes(f.id),
          );
          for (const i of flight.ids.keys()) {
            const p = flightPosition(g, key, flight, i, renderTime);
            if (!p) continue;
            if (inView(p)) continue;
            if (
              !friendly &&
              ![...g.air.flights.values()].some(
                (v) =>
                  v.role === "intercept" &&
                  v.target === key &&
                  Math.hypot(v.aim.x - p.x, v.aim.z - p.z) < 4,
              )
            )
              continue;
            const q = view.project(p.x, p.z, p.y);
            svg += `<text x="${q.x}" y="${q.y}" text-anchor="middle" font-size="17" fill="${friendly ? "#b9f6ff" : "#ff896e"}">✈</text>`;
          }
        }
        for (const ship of visibleById.values())
          if (ship.team && !(g.remote ? seen(g, ship) : inView(ship))) {
            svg += ellipse(
              ship,
              1,
              'data-signal="" stroke="#ff997a" fill="#ad463a" stroke-width="2"',
            );
          }
        for (const [id, last] of g.op.seats[0].intel.contacts) {
          if (visibleById.has(id)) continue;
          const p = view.project(last.x, last.z);
          svg += `<g data-contact="" transform="translate(${p.x} ${p.y})" opacity=".8"><circle r="11" stroke="#ffb69e" fill="#482d39" stroke-dasharray="3 3"/><text y="5" text-anchor="middle" fill="#ffdfc2" font-family="B" font-size="16">?</text><text y="26" text-anchor="middle" stroke="#122c40" stroke-width="3" paint-order="stroke" fill="#ffe3cd" font-family="I" font-size="11">${names[last.kind]} · ${Math.floor(g.time - last.seen)}s ago</text></g>`;
        }
        for (const plane of g.air.fighters) {
          if (!plane.orbit || plane.team !== 0) continue;
          const pos = scoutPosition(g, plane);
          if (!pos) continue;
          const mesh = view.planePosition(plane.id);
          const v = mesh
            ? view.project(mesh.x, mesh.z, mesh.y)
            : view.project(pos.x, pos.z, 3.6);
          const leg = plane.orbit.patrol;
          if (leg && g.time < leg.start + leg.duration) {
            const home = basePosition(g, plane.home);
            const dest = home ? boundedPatrol(home, leg.to) : leg.to;
            const end = view.project(dest.x, dest.z);
            svg += `<path data-patrol-route="" d="M${v.x} ${v.y} L${end.x} ${end.y}" stroke="#7fffe6" stroke-width="2" stroke-dasharray="5 4"/><circle cx="${end.x}" cy="${end.y}" r="6" stroke="#7fffe6" fill="#0e3c4c"/>`;
          }
          svg += `<g style="pointer-events:${scouting === null && !aiming && intent === "move" ? "auto" : "none"};cursor:pointer" data-awacs="${plane.id}"><circle cx="${v.x}" cy="${v.y}" r="12" fill="transparent"/><text x="${v.x}" y="${v.y - 14}" text-anchor="middle" fill="#95ffef" font-family="B" font-size="13" stroke="#082135" stroke-width="3" paint-order="stroke">AWACS · ${plane.hp}</text></g>`;
          if (
            plane.home === u?.id ||
            (port && plane.home === cityBase(port.tile))
          )
            svg += ellipse(
              pos,
              awacsSight * Math.sqrt(3),
              'data-awacs-vision="" stroke="#7fffe6" stroke-width="2" stroke-dasharray="6 5" fill="none"',
            );
        }
        if (u && samRadius(u))
          svg += ellipse(
            u,
            samRadius(u) * Math.sqrt(3),
            'data-sam-cover="" stroke="#9ae4ff" stroke-dasharray="5 4" fill="#86ccff12" stroke-width="2"',
          );
        for (const b of g.buoys ?? []) {
          if (b.team || b.expires <= g.time) continue;
          const t = tiles[b.tile],
            p = view.project(t.x, t.z);
          svg += ellipse(
            t,
            buoyFixRadius * Math.sqrt(3),
            'data-buoy-fix="" fill="#53ffee0d" stroke="#6ddad8" stroke-opacity=".65"',
          );
          svg += ellipse(
            t,
            buoyRadius * Math.sqrt(3),
            'data-buoy="" fill="#53ffee0b" stroke="#6ddad8" stroke-dasharray="3 6"',
          );
          const icon =
            view.scale < 65
              ? '<path d="M-4 1L-2-3H2L4 1V3H-4Z" fill="#ffae54" stroke="#142d34"/><circle cy="-5" r="1.6" fill="#fff0ad"/>'
              : "";
          svg += `<g pointer-events="none" transform="translate(${p.x} ${p.y})">${icon}<text x="10" y="4" fill="#96fff2" font-size="12" stroke="#082135" stroke-width="3" paint-order="stroke">${Math.ceil((b.expires - g.time) / 10)}t</text></g>`;
        }
        const host = selectedHost();
        // A drone's order belongs to its slot, not the host ship's surface target.
        if (!revealing && !locked()) {
          for (const base of droneHosts(g, true)) {
            if (base.team !== 0) continue;
            for (const [slot, drone] of dronesAt(g, base.id).entries()) {
              const preview =
                host?.id === base.id &&
                droneSlot === slot &&
                scouting === "torpedo" &&
                hover &&
                canOrderDrone(
                  g,
                  base,
                  { kind: "torpedo", tile: hover.id },
                  0,
                  slot,
                );
              const tile = preview
                ? hover?.id
                : drone.order?.kind === "torpedo"
                  ? drone.order.tile
                  : undefined;
              if (tile === undefined) continue;
              for (const target of visibleById.values()) {
                if (
                  target.team !== 1 ||
                  !droneDamage(target) ||
                  nearest(target.x, target.z).id !== tile
                )
                  continue;
                const mesh = view.dronePosition(base.id, slot);
                const origin = heliPosition(g, base, slot) ?? base;
                const start = mesh
                  ? view.project(mesh.x, mesh.z, mesh.y)
                  : view.project(origin.x, origin.z);
                const drop = droneDropTile(
                  g,
                  base,
                  slot,
                  tile,
                  g.op.seats[0].intel.chart,
                );
                const via =
                  drop !== undefined && drop !== nearest(origin.x, origin.z).id
                    ? view.project(tiles[drop].x, tiles[drop].z)
                    : undefined;
                svg += attackLine(start, projected(target), via);
                break;
              }
            }
          }
        }
        if (
          !revealing &&
          !training &&
          !aiming &&
          scouting === null &&
          intent === "move"
        ) {
          for (const base of droneHosts(g, true)) {
            for (const [slot, d] of dronesAt(g, base.id).entries()) {
              if (d.state.mode !== "patrol" && d.state.mode !== "return")
                continue;
              const pos = view.dronePosition(base.id, slot);
              if (!pos) continue;
              if (base.team) {
                if (!seen(g, pos)) continue;
                const p = view.project(pos.x, pos.z, pos.y);
                const hp = droneHP(d);
                svg += `<g data-enemy-drone="" data-hp="${hp}" style="pointer-events:auto;cursor:pointer" transform="translate(${p.x} ${p.y})"><circle r="${touch.matches ? 20 : 13}" fill="transparent"/><text y="-16" text-anchor="middle" fill="#ff9e85" font-family="B" font-size="12" stroke="#082135" stroke-width="3" paint-order="stroke">ASW · ${hp}</text></g>`;
                continue;
              }
              const p = view.project(pos.x, pos.z, pos.y);
              const active = host?.id === base.id && focusedDrone === slot;
              const clickable = d.state.mode === "patrol";
              svg += `<g ${clickable ? `data-drone="${base.id}" data-slot="${slot}" style="pointer-events:auto;cursor:pointer"` : 'pointer-events="none"'} transform="translate(${p.x} ${p.y})"><circle r="${touch.matches ? 20 : 13}" fill="transparent" stroke="${active ? "#ffd471" : "none"}"/><text y="-16" text-anchor="middle" fill="${active ? "#ffd471" : "#95ffef"}" font-family="B" font-size="13" stroke="#082135" stroke-width="3" paint-order="stroke">ASW ${slot + 1} · ${droneHP(d)}${d.order ? " ✓" : ""}</text></g>`;
            }
          }
          for (const sample of g.remote?.enemyDrones ?? []) {
            if (sample.lost) continue;
            const p = view.project(
              sample.x,
              sample.z,
              0.09 + 0.42 * sample.lift,
            );
            const hp = Math.max(1, aircraftHP - (sample.wear ?? 0));
            const hpText = sample.wear ? "~" + hp : String(hp);
            svg += `<g data-enemy-drone="" data-hp="${hpText}" style="pointer-events:auto;cursor:pointer" transform="translate(${p.x} ${p.y})"><circle r="${touch.matches ? 20 : 13}" fill="transparent"/><text y="-16" text-anchor="middle" fill="#ff9e85" font-family="B" font-size="12" stroke="#082135" stroke-width="3" paint-order="stroke">ASW · ${hpText}</text></g>`;
          }
        }
        const hostDrones = host ? dronesAt(g, host.id) : [];
        if (host && hostDrones.length) {
          for (const [i, d] of hostDrones.entries()) {
            const pos = heliPosition(g, host, i);
            if (pos && d.state.mode === "patrol")
              svg += ellipse(
                pos,
                droneSight * Math.sqrt(3),
                `${rangeRingAttr("droneSight")} fill="none" stroke="#6ddad8" stroke-dasharray="4 5"`,
              );
            if (d.order && d.order.kind !== "torpedo" && "tile" in d.order)
              svg += ellipse(
                tiles[d.order.tile],
                1,
                `${rangeRingAttr({ unlabelled: true })} fill="#80f6df33" stroke="#80f6df" stroke-width="2"`,
              );
          }
          if (typeof scouting === "string") {
            const origin = heliPosition(g, host, droneSlot) ?? host;
            const tether = droneLimit * Math.sqrt(3);
            if (scouting === "torpedo")
              svg += ellipse(
                origin,
                droneTorpedoRange * Math.sqrt(3),
                `${rangeRingAttr("droneRange")} fill="#ff855309" stroke="#ffad70" stroke-width="2" stroke-dasharray="6 4"`,
              );
            else
              svg +=
                '<defs><clipPath id="droneArea">' +
                ellipse(host, tether, 'fill="white"') +
                "</clipPath></defs>" +
                ellipse(
                  host,
                  tether,
                  `${rangeRingAttr("droneLimit")} stroke="#c5a6ff" stroke-width="2" stroke-dasharray="8 5" fill="none"`,
                ) +
                ellipse(
                  origin,
                  droneRange * Math.sqrt(3),
                  `${rangeRingAttr("droneRange")} clip-path="url(#droneArea)" fill="#ffe0600a" stroke="#ffdb6b" stroke-width="2" stroke-dasharray="6 4"`,
                );
            if (
              scouting !== "torpedo" &&
              hover &&
              canOrderDrone(
                g,
                host,
                { kind: scouting, tile: hover.id },
                0,
                droneSlot,
              )
            ) {
              const color = threatened(g, hover) ? "#ff6954" : "#80f6df";
              if (scouting === "buoy")
                svg += ellipse(
                  hover,
                  buoyFixRadius * Math.sqrt(3),
                  `${rangeRingAttr("buoyFix")} fill="#53ffee12" stroke="${color}" stroke-width="2"`,
                );
              const radius = scouting === "buoy" ? buoyRadius : droneSight;
              const ringKey = scouting === "buoy" ? "buoy" : "droneSight";
              svg += ellipse(
                hover,
                radius * Math.sqrt(3),
                `${rangeRingAttr(ringKey)} fill="none" stroke="${color}" stroke-width="2"`,
              );
            }
          }
        }
        const f = g.air.fighters.find((f) => f.id === scouting);
        const patrol = f?.model === "awacs";
        const origin =
          f && (f.orbit ? scoutPosition(g, f) : basePosition(g, f.home));
        const home = patrol && f && basePosition(g, f.home);
        if (home) {
          const r = patrolLimit * Math.sqrt(3);
          svg +=
            '<defs><clipPath id="patrolArea">' +
            ellipse(home, r, 'fill="white"') +
            "</clipPath></defs>" +
            ellipse(
              home,
              r,
              'data-patrol-limit="" stroke="#c5a6ff" stroke-width="2" stroke-dasharray="8 5" fill="none"',
            );
        }
        if (origin && home && hover && !patrolIssue(origin, home, hover)) {
          svg += ellipse(
            hover,
            awacsSight * Math.sqrt(3),
            'data-patrol-preview="" fill="#65edd717" stroke="#7fffe6" stroke-width="2" stroke-dasharray="6 4"',
          );
          svg += ellipse(
            hover,
            0.55,
            'stroke="#7fffe6" stroke-width="2" fill="#10736f"',
          );
        }
        if (origin)
          svg += ellipse(
            origin,
            (patrol ? patrolRange : scoutHexes(f)) * Math.sqrt(3),
            (home ? 'clip-path="url(#patrolArea)" ' : "") +
              'data-scout="" stroke="#ffdb6b" stroke-dasharray="6 4" stroke-width="2" fill="#ffe06014"',
          );
        for (const a of g.air.fighters)
          if (a.team === 0 && a.scout && !a.scout.returning)
            svg += ellipse(
              a.scout,
              1,
              'stroke="#ffda66" stroke-width="2" fill="none"',
            );
      }
      if (
        scouting === null &&
        u &&
        !guarding(g, u) &&
        intent === "move" &&
        !locked() &&
        !running()
      ) {
        const r = view.scale * 0.94;
        const corners = Array.from({ length: 6 }, (_, i) => [
          Math.sin((i * Math.PI) / 3) * r,
          0.8 * Math.cos((i * Math.PI) / 3) * r,
        ]);
        const dots = compactOrders() && view.scale > 9;
        const points: string[] = [];
        const region = reachable(g, u)
          .filter((t) => g.op.seats[0].intel.chart.has(t.id))
          .map((t) => {
            const p = view.project(t.x, t.z);
            if (dots && !t.land && t.id !== nearest(u.x, u.z).id)
              points.push("M" + p.x.toFixed(1) + "," + p.y.toFixed(1) + "h.01");
            return (
              "M" +
              corners
                .map(
                  ([x, y]) => (p.x + x).toFixed(1) + "," + (p.y + y).toFixed(1),
                )
                .join("L") +
              "Z"
            );
          })
          .join("");
        svg +=
          '<path data-movement="" d="' +
          region +
          '" fill="#7bf9ec" fill-opacity=".17" stroke="#b0fff8" stroke-opacity=".5"/>';
        if (points.length)
          svg += `<path data-move-dots="" d="${points.join("")}" stroke="#bcfff6" stroke-opacity=".85" stroke-width="4.5" stroke-linecap="round"/>`;
      }
      const selectedPort = city();
      const selectedHub =
        u?.kind === "supply" ? nearest(u.x, u.z).id : undefined;
      // Published port locations and shipping corridors, never live ownership.
      if (
        trading &&
        !revealing &&
        (selectedPort === contest.capitals[0] ||
          (!selectedPort && contest.round === 0))
      ) {
        const home = contest.capitals[0].tile;
        if (!chartRoutes || chartOwner !== canal?.team) {
          chartOwner = canal?.team;
          chartRoutes = match?.view.shippingLanes
            ? new Map(match.view.shippingLanes)
            : shippingLanes(
                0,
                home,
                new Set(g.cities.slice(1).map((c) => c.tile)),
                tiles,
                g.grid.neighbors,
              );
        }
        for (const [port, path] of chartRoutes) {
          if (g.lanes.get(port)?.team === 0) continue;
          const points = [home, ...path, port]
            .map((id) => {
              const p = view.project(tiles[id].x, tiles[id].z);
              return p.x.toFixed(1) + "," + p.y.toFixed(1);
            })
            .join(" ");
          svg += `<polyline data-trade-preview="" points="${points}" stroke="#ffdf9a" stroke-opacity=".64" stroke-width="2" stroke-dasharray="2 7" fill="none" stroke-linecap="round"/>`;
        }
      }
      for (const lane of tradeRoutes(g)) {
        const port = lane.port;
        const crownLane =
          crown?.team === 0 &&
          lane.team === 0 &&
          (port === crown.tile || lane.source === crown.tile);
        if (
          !(expedition && !lane.team) &&
          !crownLane &&
          contest &&
          (lane.team || lane.blockedAt === null)
        ) {
          const direct = g.lanes.get(port)?.source === lane.source;
          const relevant =
            selectedPort?.tile === lane.source ||
            selectedPort?.tile === port ||
            selectedHub === lane.source ||
            selectedHub === port;
          if (
            lane.team === 1 &&
            (!g.op.seats[0].intel.ports.has(port) ||
              (!direct && !g.op.seats[0].intel.ports.has(lane.source)))
          )
            continue;
          const feeding =
            contest.network.feeders.get(port) === lane ||
            contest.network.feeders.get(lane.source) === lane;
          if (!direct && !relevant && !feeding) {
            if (
              !lane.team ||
              !u ||
              (u.kind !== "submarine" &&
                u.kind !== "destroyer" &&
                u.kind !== "frigate")
            )
              continue;
            if (
              !lane.path.some(
                (i) =>
                  Math.hypot(tiles[i].x - u.x, tiles[i].z - u.z) <=
                  unitVision(u) * Math.sqrt(3),
              )
            )
              continue;
          }
          if (selectedPort && !lane.team && !relevant) continue;
        }
        const points = [lane.source, ...lane.path, port]
          .map((id) => {
            const p = view.project(tiles[id].x, tiles[id].z);
            return p.x.toFixed(1) + "," + p.y.toFixed(1);
          })
          .join(" ");
        const disconnected =
          contest &&
          (!contest.network.connected.has(port) ||
            !contest.network.connected.has(lane.source));
        const bonus =
          crownLane &&
          contest!.network.crownPartners.has(
            port === crown.tile ? lane.source : port,
          );
        const ink =
          lane.blockedAt !== null
            ? "#ffbc55"
            : disconnected || (crownLane && !bonus)
              ? "#8295a6"
              : lane.team
                ? "#ff7959"
                : "#7ceaff";
        const masked =
          g.op && !((trading || expedition) && !lane.team)
            ? ' clip-path="url(#knownRoute)"'
            : "";
        if (g.op && !svg.includes('id="knownRoute"'))
          svg +=
            '<defs><clipPath id="knownRoute"><use href="#explored"/></clipPath></defs>';
        svg += `<g${masked} class="lane${lane.blockedAt !== null ? " cut" : ""}" ${crownLane ? 'data-crown-route=""' : ""} fill="none" stroke-linejoin="round" stroke-linecap="round"><polyline points="${points}" stroke="#102535" stroke-opacity=".55" stroke-width="6"/><polyline points="${points}" stroke="${ink}" stroke-width="3" stroke-dasharray="7 8" stroke-dashoffset="${!disconnected && lane.blockedAt === null ? -(g.time * 12) % 15 : 0}"/></g>`;
      }
      reserved.length = 0;
      badges.length = 0;
      if (
        focused &&
        !running() &&
        focused.path.length &&
        focused.path.every((i) => g.op.seats[0].intel.chart.has(i))
      ) {
        const { later } = splitRoute(g, focused, focused.path);
        if (later.length) {
          const stop = view.project(later[0].x, later[0].z);
          reserved.push({ x: stop.x, y: stop.y - 12, w: 33, h: 21 });
        }
      }
      for (const a of visibleById.values()) {
        const v = projected(a);
        reserved.push({
          x: v.x,
          y: v.y - view.scale * 0.35,
          w: view.scale * 0.7,
          h: view.scale * 0.62,
        });
      }
      for (const c of g.cities) {
        const keyPort = contest?.objectives.includes(c);
        const capital = contest?.capitals.some((v) => v === c);
        const known = g.op.seats[0].intel.ports.get(c.tile);
        if (
          contest &&
          (trading || annihilation || keyPort || capital) &&
          (known || featured(c.tile))
        ) {
          const p = tiles[c.tile],
            v = view.project(p.x, p.z, known ? 2.6 : 0);
          const r = Math.max(13, view.scale * 1.35);
          const ground = view.project(p.x, p.z, 0.35);
          const label =
            (capital ? "♛ " : trading || annihilation ? "" : "★ ") + c.name;
          const owner = c.canal
            ? c.team
            : (known?.team ??
              (contest.options.markers && !trading ? c.team : -1));
          const tint =
            owner === 0 ? "#67dfff" : owner === 1 ? "#ff9174" : "#ffd369";
          svg += `<g data-objective="${c.name}"><ellipse cx="${ground.x}" cy="${ground.y}" rx="${r}" ry="${r * 0.8}" stroke="${tint}" stroke-dasharray="4 4" stroke-width="2" fill="none"/></g>`;
          if (!known) {
            pin(
              "c" + c.tile,
              label,
              owner,
              v.x,
              v.y,
              false,
              () => cityClick(c.tile),
              -1,
              undefined,
              overview ? (capital ? "♛" : keyPort ? "★" : "◇") : undefined,
            );
            continue;
          }
        }
        if (!known) continue;
        const p = tiles[c.tile],
          v = view.project(p.x, p.z, contest ? 3.1 : 2.6);
        const origin = city();
        if (
          !revealing &&
          c.team === 1 &&
          seen(g, p) &&
          (aiming && origin
            ? openings
                .get(origin.tile)
                ?.[aiming].some((t) => "site" in t && t.city === c)
            : u && intent === "attack" && portOpening(u, c))
        ) {
          const point = view.project(p.x, p.z);
          svg += `<circle data-port-target="${c.tile}" cx="${point.x}" cy="${point.y}" r="22" fill="#ff784129" stroke="#ffda64" stroke-width="3"/>`;
        }
        const lane =
          !contest || c.team === 0 || seen(g, p)
            ? g.lanes.get(c.tile)
            : undefined;
        const feeder = contest?.network.feeders.get(c.tile);
        const alternate =
          feeder && lane && c.team === 0 && feeder.source !== lane.source;
        pin(
          "c" + c.tile,
          (keyPort ? "★ " : capital ? "♛ " : "") +
            c.name +
            (revealing
              ? ""
              : (c === crown && (c.team === 0 || seen(g, p))
                  ? " · " + crownStatus(c)
                  : "") +
                (c !== city() && hasStrike(c.tile) ? " ↗ Strike" : "") +
                (known.level >= 2
                  ? (c.team === 0 || seen(g, p)) && runwayClosed(c)
                    ? " ✈ Closed"
                    : " ✈"
                  : "") +
                (c !== city() &&
                (c.team === 0 || seen(g, p)) &&
                c.buildings.includes("walls")
                  ? expandedFleet
                    ? " · Walls " + Math.ceil(wallHP(c)) + " HP"
                    : " · Walls"
                  : "") +
                (expandedFleet &&
                (c.team === 0 || seen(g, p)) &&
                c !== crown &&
                isolationTurns(c) > 0
                  ? " · Isolated " + isolationTurns(c) + "/5"
                  : "") +
                (g.op && c.team === 0 && tradeBonus(g, c)
                  ? " · ◆+" + tradeBonus(g, c)
                  : "") +
                (alternate ? " · Rerouted" : "") +
                (c !== crown && lane?.blockedAt != null
                  ? lane.reserve > 0
                    ? " · Supply " + durationLabel(lane.reserve)
                    : " · CUT OFF"
                  : "") +
                (c !== crown && c.progress > 0 && (c.team === 0 || seen(g, p))
                  ? (g.claimants[g.cities.indexOf(c)] === 0
                      ? " · Your capture "
                      : " · Enemy capture ") +
                    Math.round(c.progress * 100) +
                    "%" +
                    (portDefended(g, c) ? " · Defended" : "")
                  : "") +
                (c.team === 0 && c.jobs.length && supplied(g, c)
                  ? " · " +
                    c.jobs
                      .map((j) =>
                        j.remaining ? durationLabel(j.remaining) : "Waiting",
                      )
                      .join(" / ")
                  : "")),
          c.canal ? c.team : known.team,
          v.x,
          v.y,
          c === city(),
          () => cityClick(c.tile),
          revealing
            ? -1
            : ((c.team === 0 || seen(g, p)) && c.progress) ||
                (c.jobs[0] && c.team === 0
                  ? 1 - c.jobs[0].remaining / c.jobs[0].duration
                  : -1),
          known.level,
          overview
            ? c.progress > 0 && (known.team === 0 || seen(g, p))
              ? "⚑ " + Math.round(c.progress * 100) + "%"
              : lane?.blockedAt != null
                ? "Cut"
                : capital
                  ? "♛ " + c.name
                  : keyPort
                    ? "★"
                    : "◆"
            : undefined,
        );
      }
      for (const [key, b] of marker)
        if (key.startsWith("u") && !visibleById.has(Number(key.slice(1)))) {
          b.remove();
          marker.delete(key);
          compact.delete(key);
        }
      for (const a of visibleById.values()) {
        const v = projected(a);
        const group = groups?.get(a.id);
        if (group) {
          if (group.anchor.id !== a.id) {
            const member = marker.get("u" + a.id);
            if (member) member.hidden = true;
          } else {
            const center = view.project(group.x, group.z);
            pin(
              "u" + a.id,
              "Zoom to " +
                group.count +
                (a.team ? " enemy" : " friendly") +
                " units",
              a.team,
              center.x,
              center.y,
              false,
              () => {
                manualCamera();
                view.center(group.x, group.z);
                if (view.scale < 24) view.magnify(24 / view.scale);
              },
              -1,
              undefined,
              String(group.count),
            );
          }
          continue;
        }
        const state = !a.team && progress(a);
        // Never draw a route to an unseen flagship or show hidden members.
        const enemyLeader =
          a.team && a.leader !== null && scouting === null
            ? visibleById.get(a.leader)
            : undefined;
        if (
          enemyLeader &&
          enemyLeader.team === a.team &&
          protects(enemyLeader, a)
        ) {
          const center = projected(enemyLeader);
          svg += `<line data-enemy-fleet-link="" x1="${center.x}" y1="${center.y}" x2="${v.x}" y2="${v.y}" stroke="#ff927c" stroke-width="2" stroke-dasharray="4 4"/>`;
        }
        const source = city();
        const orders = source && contest?.cityOrders.get(cityBase(source.tile));
        const canTarget = !!(
          aiming &&
          source &&
          cityTarget(g, source, aiming, a)
        );
        const marked =
          canTarget ||
          orders?.air?.target === a.id ||
          orders?.bomber?.target === a.id ||
          orders?.battery?.target === a.id;

        svg += pin(
          "u" + a.id,
          (g.op.flagships[a.team] === a.id ? "Flagship · Carrier" : title(a)) +
            (!a.team && rank(g, a) > 0 ? " " + "★".repeat(rank(g, a)) : "") +
            (a.kind === "carrier"
              ? " " +
                (g.op.flagships[a.team] === a.id ? "" : a.id) +
                " ✈ " +
                (expandedFleet
                  ? stationed(g, a.id).filter((f) => f.model !== "awacs").length
                  : available(g, a.id).length) +
                (guarding(g, a) ? " · Guard" : "")
              : "") +
            (a.jammedUntil !== undefined
              ? " · EMP " + Math.ceil(a.jammedUntil - g.time) + "s"
              : "") +
            ((a.kind === "cruiser" || a.kind === "battleship") &&
            !a.team &&
            a.reloadAt > g.time
              ? " · " + Math.ceil(a.reloadAt - g.time) + "s"
              : "") +
            (!a.team && a.radarOff && u !== a ? " · EMCON" : "") +
            (a.sonar
              ? " · SONAR"
              : !a.team && passiveContact(g, a)
                ? " · SUB NEARBY"
                : "") +
            (a.kind === "submarine" && !a.team && visible(g, a, 1)
              ? " · Detected"
              : "") +
            (a.blockading
              ? contested(g, a)
                ? " · CONTESTED"
                : a.blockading === "area"
                  ? " · PUBLIC BLOCKADE"
                  : " · BLOCKADE"
              : a.stance === "hold"
                ? " · HOLD"
                : "") +
            (alerts.active(a.id)
              ? " · Alert on"
              : alerts.pending.has(a.id)
                ? " · Alert!"
                : "") +
            (enemyLeader ? " · Escort" : "") +
            (state ? " · " + state : "") +
            (marked ? " #" + a.id : ""),
          a.team,
          v.x,
          v.y + view.scale * 0.85,
          a === u,
          () => unitClick(a),
          a.hp / a.max,
        );
        if (!a.team && a.leader !== null) {
          const badge = marker.get("u" + a.id);
          if (badge)
            badge.classList.add(linked(g, a) ? "inFormation" : "regrouping");
        }
        if (!revealing && !a.team && a.hp < a.max) {
          const forecast = repairForecast(g, a);
          if (forecast && !forecast.amount && (a === u || u?.kind === "supply"))
            svg += `<text data-repair-paused="" x="${v.x + 12}" y="${v.y - 12}" fill="#ffd39d" font-family="B" font-size="14" stroke="#072839" stroke-width="3" paint-order="stroke">No repair · ${forecast.site}</text>`;
          if (forecast?.amount)
            svg += `<text data-healing="${a.id}" x="${v.x + 12}" y="${v.y - 12}" fill="#89ffc0" font-family="B" font-size="15" stroke="#072839" stroke-width="3" paint-order="stroke">✚${forecast.amount}${a === u || u?.kind === "supply" ? " · " + (forecast.reason || "Idle") : ""}</text>`;
        }
        if (canTarget) marker.get("u" + a.id)?.classList.add("strikeTarget");
        if (u && intent === "fleet" && a.team) {
          const { ships, missiles } = fleetPreview(g, u, a);
          const count = ships.length;
          if (count) {
            marker.get("u" + a.id)?.classList.add("validTarget");
            svg += `<text data-fleet-target="${a.id}" x="${v.x}" y="${v.y - 18}" text-anchor="middle" font-family="B" font-size="17" fill="#ffde95" stroke="#081d31" stroke-width="4" paint-order="stroke">${count} ${count === 1 ? "ship" : "ships"}${missileNote(missiles)}</text>`;
          }
        }
        if (
          u &&
          intent === "attack" &&
          canHit(u, a) &&
          (u.kind !== "submarine" || openWater(g.grid, u, a))
        )
          marker.get("u" + a.id)?.classList.add("validTarget");
        if (a.submerged) {
          svg += `<ellipse cx="${v.x}" cy="${v.y}" rx="${Math.max(12, view.scale * 0.85)}" ry="${Math.max(8, view.scale * 0.58)}" data-deep="" stroke="#85eeff" stroke-width="1.8" stroke-dasharray="3 4" fill="#092c6040"/>`;
        }
        if (a.team || scouting !== null) continue;
        if (
          a === u &&
          intent !== "rail" &&
          a.railTarget === undefined &&
          a.kind !== "supply" &&
          a.kind !== "armor" &&
          !atSea(a) &&
          !transfer(a) &&
          (a.kind !== "carrier" ||
            available(g, a.id).length ||
            interceptors(g, a.id).length)
        ) {
          if (g.op && (a.sonar || hasActiveSonar(a.kind))) {
            const radius = sonarRadius * Math.sqrt(3) * view.scale;
            svg += `<ellipse data-sonar="${a.sonar ? "active" : "passive"}" ${a.sonar ? "" : 'stroke-dasharray="4 6"'} cx="${v.x}" cy="${v.y}" rx="${radius}" ry="${radius * 0.8}" stroke="#76ffda" stroke-width="2" fill="#76ffda14"/>`;
          }
          if (a.kind === "battleship" && a.stance === "auto")
            svg += ellipse(
              a,
              secondaryGun.hexes * Math.sqrt(3),
              'data-reach="Auto gun" stroke="#ffc487" stroke-width="1.6" stroke-dasharray="3 4" fill="none"',
            );
          const protecting =
            (guarding(g, a) ||
              (a.kind === "carrier" && !available(g, a.id).length)) &&
            intent !== "attack";
          if (
            expandedFleet &&
            a.kind === "carrier" &&
            !protecting &&
            a.stance === "auto" &&
            coverHexes(g, a.id) === interceptorRange
          ) {
            svg += ellipse(
              a,
              interceptorRange * Math.sqrt(3),
              'data-interceptor-range="" stroke="#64ffda" stroke-width="1.5" stroke-dasharray="6 5" fill="none"',
            );
          }
          const r =
            (protecting
              ? coverHexes(g, a.id) * Math.sqrt(3)
              : attackRange(g, a)) * view.scale;
          const stroke = protecting
            ? "#64ffda"
            : a.stance === "hold"
              ? "#bbcbdb"
              : intent === "attack" || a.target !== null
                ? "#ff795b"
                : "#fff6cb";
          const reach = protecting
            ? "Air defense"
            : a.kind === "carrier"
              ? "Air strike"
              : a.kind === "battleship"
                ? "Railgun"
                : "Attack";
          svg += `<ellipse data-reach="${reach}" cx="${v.x}" cy="${v.y}" rx="${r}" ry="${r * 0.8}" fill="${stroke}12" stroke="${stroke}" stroke-width="1.6" stroke-dasharray="4 5"/>`;
        }
        const enemy =
          a.target !== null && a.target < 0
            ? a.team === 0 && portTarget(g, a.target)
            : g.units.find((e) => e.id === a.target);
        if (
          enemy &&
          ("site" in enemy
            ? seen(g, tiles[enemy.city.tile])
            : visible(g, enemy))
        ) {
          const q =
            "site" in enemy ? view.project(enemy.x, enemy.z) : projected(enemy);
          svg += attackLine(v, q);
        }
        if (a === u)
          svg +=
            '<ellipse cx="' +
            v.x +
            '" cy="' +
            v.y +
            '" rx="' +
            view.scale * 1.35 +
            '" ry="' +
            view.scale +
            '" stroke="#a2eaff" fill="#64daff14" stroke-width="1.7"/>';
        let terrainTip: { x: number; y: number; hint: string } | undefined;
        if (
          contest &&
          hover &&
          intent === "move" &&
          a === u &&
          g.op.seats[0].intel.chart.has(hover.id) &&
          !locked()
        ) {
          const q = view.project(
            hover.x,
            hover.z,
            a.kind === "armor" ? view.groundHeight(hover.x, hover.z) : 0,
          );
          const tip = hover.lock
            ? hover.lock.team === 1
              ? "Twin Locks · Closed to your fleet"
              : "Twin Locks · Passage open"
            : hover.mountain || (a.kind === "armor" && !!hover.elevation)
              ? a.kind === "armor"
                ? isPeak(hover)
                  ? "Peak · Impassable to mobile AA units"
                  : "Hillside · Mobile AA units can climb up to 20°"
                : "Mountain · Blocks surface sight"
              : hover.land
                ? "Land"
                : a.kind !== "armor" && fastWaters(g, a.team)?.has(hover.id)
                  ? `Trade lane · ${travelCost(a, hover, g)} a hex`
                  : hover.littoral
                    ? "Coast · 1.5 a hex · slow"
                    : "Open sea · 0.8 a hex · fast";
          const hint =
            a.kind === "armor" &&
            !hover.land &&
            logisticsAt(g, a, "landing", hover)
              ? "Assisted · 1 a hex"
              : a.kind === "armor" && !hover.land
                ? "Embarked · 2 a hex"
                : tip;
          terrainTip = { ...q, hint };
        }
        const preview =
          hover &&
          intent === "move" &&
          a === u &&
          !locked() &&
          (a.kind !== "armor" ||
            a.target === null ||
            a.targetMode !== "pursue");
        const dest = preview ? hover!.id : a.waypoint;
        const unknown = dest !== null && !g.op.seats[0].intel.chart.has(dest);
        const path = preview ? (unknown ? [] : route(a, hover!.id, g)) : a.path;
        if (!path.length && !terrainTip && !unknown) continue;
        const { now, later } = splitRoute(g, a, path);
        const point = (p: { x: number; z: number }) =>
          view.project(
            p.x,
            p.z,
            a.kind === "armor" ? view.groundHeight(p.x, p.z) : 0,
          );
        // Put the labels on the outside of the two markers, even on southbound routes.
        const stopAbove =
          later.length && terrainTip && terrainTip.y > point(now.at(-1) ?? a).y;
        if (terrainTip)
          svg += svgChip(
            terrainTip.x,
            terrainTip.y + (stopAbove ? 30 : -30),
            terrainTip.hint,
          );
        if (
          (preview || path.length) &&
          (unknown || path.some((i) => !g.op.seats[0].intel.chart.has(i)))
        ) {
          const p = tiles[dest ?? path.at(-1)!],
            q = view.project(p.x, p.z);
          svg += `<path data-explore="" d="M${v.x} ${v.y}L${q.x} ${q.y}" stroke="${preview ? "#fff" : "#ffda66"}" stroke-width="2" stroke-dasharray="4 6"/><circle cx="${q.x}" cy="${q.y}" r="6" stroke="#ffda66" fill="#14384b"/>`;
          continue;
        }
        if (!path.length) continue;
        if (a === focused && a.submerged) {
          const first = path.find((i) => tiles[i].littoral);
          if (first !== undefined) {
            const t = tiles[first],
              q = view.project(t.x, t.z);
            svg += `<g data-forced-shallow="" transform="translate(${q.x} ${q.y})"><circle r="7" fill="#122331" stroke="#ffba69" stroke-width="2"/><path d="M0 7V17" stroke="#ffba69" stroke-width="2"/><rect x="-46" y="17" width="92" height="20" rx="3" fill="#ffba69"/><text y="31" text-anchor="middle" font-family="I" font-size="11" fill="#102535">Forced shallow</text></g>`;
          }
        }
        if (a === focused && a.kind === "armor") {
          let land = nearest(a.x, a.z).land;
          for (const id of path) {
            const p = tiles[id];
            if (p.land === land) continue;
            land = p.land;
            const q = view.project(p.x, p.z),
              label = land ? "Land" : "Board";
            const shift = land ? 0 : q.x < innerWidth / 2 ? 52 : -52;
            svg +=
              '<g transform="translate(' +
              q.x +
              "," +
              q.y +
              ')"><circle r="5" fill="#ffce50"/><path d="M0 0L' +
              shift +
              ' -26" stroke="#ffce50" stroke-width="2"/><g transform="translate(' +
              shift +
              ' 0)"><rect x="-24" y="-44" width="48" height="20" rx="4" fill="#ffce50"/><text y="-30" fill="#102535" text-anchor="middle" font-family="I" font-size="11">' +
              label +
              "</text></g></g>";
          }
        }
        const coords = (pts: { x: number; y: number }[]) =>
          pts.map((p) => p.x + "," + p.y).join(" ");
        const current = [v, ...now.slice(1).map(point)];
        const stop = current.at(-1)!;
        const color = a === focused ? "#ffda70" : "#c9eeff";
        if (later.length) {
          const tail = later.map(point),
            end = tail.at(-1)!;
          if (
            a === focused &&
            !resolving &&
            !training &&
            Math.hypot(end.x - stop.x, end.y - stop.y) > 72
          ) {
            const eta = sailingEta(g, a, path);
            if (eta)
              svg += svgChip(
                end.x,
                end.y + (terrainTip && !stopAbove ? 28 : -28),
                "≈ " + eta + " turns",
              );
          }
          svg +=
            '<polyline data-later="" points="' +
            coords(tail) +
            '" stroke="' +
            color +
            '" stroke-width="3" stroke-dasharray="3 7" fill="none" opacity=".85"/><circle cx="' +
            end.x +
            '" cy="' +
            end.y +
            '" r="6" stroke="white" stroke-width="2" fill="#21405a"/>';
        }
        if (movement(g, a) > 0) {
          svg +=
            '<polyline points="' +
            coords(current) +
            '" stroke="' +
            color +
            '" stroke-width="3" fill="none"/><circle cx="' +
            stop.x +
            '" cy="' +
            stop.y +
            '" r="7" stroke="#173547" stroke-width="2" fill="' +
            color +
            '"/>';
          if (later.length && a === focused && !running())
            svg += svgChip(
              stop.x,
              stop.y + (stopAbove ? -26 : 26),
              "This turn",
              "mist",
            );
        }
      }
      if (expandedFleet) {
        if (
          !locked() &&
          focused?.kind === "battleship" &&
          (intent === "rail" || focused.railTarget !== undefined)
        )
          svg += railPreview(
            focused,
            intent === "rail" ? hover : tiles[focused.railTarget!],
          );
      }
      layoutBadges();
      if (lastSvg !== svg) {
        el("routes").innerHTML = svg;
        updateRanges(
          view.scale,
          !training && !!(focused || city() || scouting !== null),
        );
        lastSvg = svg;
      }
    }
    const shownLaserBlocks = new WeakSet<object>();
    let deflections: {
      x: number;
      z: number;
      y?: number;
      until: number;
      text: string;
    }[] = [];
    const ranks = new Map<number, number>();
    const developed = new Map<number, string>();
    let playback = 3;
    let last = 0,
      acc = 0,
      lastUi = -100;
    const lessonCoach = training
      ? coach(training, marker, view, target, go, resolveTurn, signal)
      : null;
    function homeView() {
      manualCamera();
      if (lessonCoach) lessonCoach.center();
      else view.home();
    }
    // Reveal map: after the match, the whole final board without fog. It never
    // steps the world or accepts orders. Esc or Back to results returns.
    const teamNames = match?.names ?? ["You", survival ? "Raiders" : "Rival"];
    let lifted = false,
      reported = false,
      inspected: { tag: "unit" | "city"; id: number } | null = null;
    const resultDialog = () => document.querySelector("dialog")!;
    // A private match can reveal only if the server sent its final board.
    const canReveal = () =>
      g.winner !== null && !!contest && (!match || !!match.view.reveal);
    function revealBoard() {
      if (!canReveal()) return;
      if (!lifted) {
        const reveal = match?.view.reveal;
        if (reveal) syncSeat(g, reveal);
        lifted = liftFog(g);
      }
      selected = { tag: "none" };
      aiming = strikeVisit = null;
      scouting = null;
      pendingDroneRisk = null;
      intent = "move";
      hover = null;
      revealing = true;
      inspect(null);
      resultDialog().close();
      document.body.classList.add("revealing");
      el("revealBar").hidden = false;
      const result =
        g.winner === -1 ? "Draw" : g.winner === 0 ? "Victory" : "Defeat";
      el("revealResult").textContent = survival
        ? "Last Stand · " + survivalClock(g.time)
        : campaign
          ? result + " · " + formats[contest!.options.format!].title
          : result +
            " · " +
            contest!.points[0] +
            " – " +
            contest!.points[1] +
            " VP";
      el("revealTurn").textContent =
        "Turn " + (contest!.history.turns.at(-1)?.turn ?? contest!.round);
      const count = (team: 0 | 1 | -1) => {
        const ports = g.cities.filter((c) => c.team === team).length;
        const ships = g.units.filter((u) => u.team === team && u.hp > 0).length;
        const plural = (n: number, word: string) =>
          n + " " + word + (n === 1 ? "" : "s");
        return team === -1
          ? plural(ports, "port")
          : plural(ports, "port") + " · " + plural(ships, "unit");
      };
      el("revealYours").textContent = teamNames[0] + " · " + count(0);
      el("revealRival").textContent = teamNames[1] + " · " + count(1);
      el("revealNeutral").textContent = "Neutral · " + count(-1);
      director.interrupt();
      tabNavigation = false;
      el("revealBack").focus({ preventScroll: true });
      scheduleFrame();
    }
    function backToResults() {
      if (!revealing) return;
      revealing = false;
      inspect(null);
      document.body.classList.remove("revealing");
      el("revealBar").hidden = true;
      const dialog = resultDialog();
      dialog.showModal();
      dialog.querySelector<HTMLElement>("[data-reveal]")?.focus();
    }
    el("revealBack").onclick = backToResults;
    // Frame the whole chart below the reveal bar. Landscape screens see all of
    // it; portrait phones zoom until it fills most of the height, then pan.
    function fitBoard() {
      view.magnify(1e-3);
      const top = el("revealBar").getBoundingClientRect().bottom + 12,
        bottom = innerHeight - 16;
      const span = () => {
        const a = view.project(tiles[0].x, tiles[0].z),
          b = view.project(
            tiles[tiles.length - 1].x,
            tiles[tiles.length - 1].z,
          );
        return {
          w: Math.abs(b.x - a.x),
          h: Math.abs(b.y - a.y),
          y: (a.y + b.y) / 2,
        };
      };
      const portrait = innerHeight > innerWidth * 1.2;
      for (let i = 0; i < 3; i++) {
        const { w, h } = span();
        const k = portrait
          ? ((bottom - top) * 0.78) / h
          : Math.min((bottom - top) / h, (innerWidth - 32) / w);
        if (Math.abs(k - 1) < 0.03) break;
        view.magnify(k);
      }
      view.pan(0, (top + bottom) / 2 - span().y);
    }
    el("revealFit").onclick = fitBoard;
    // Camera keys still pan and zoom. Every other shortcut stays inert.
    window.addEventListener(
      "keydown",
      (e) => {
        if (!revealing) return;
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopImmediatePropagation();
          backToResults();
          return;
        }
        if (
          e.key === "Tab" ||
          (e.target instanceof HTMLButtonElement &&
            ["Enter", " "].includes(e.key)) ||
          e.key.startsWith("Arrow") ||
          ["Home", "+", "=", "-"].includes(e.key)
        )
          return;
        e.stopImmediatePropagation();
      },
      { capture: true, signal },
    );
    function inspection(): Inspection | undefined {
      if (!inspected) return undefined;
      const id = inspected.id;
      if (inspected.tag === "unit") {
        const u = g.units.find((u) => u.id === id && u.hp > 0);
        return u && inspectUnit(u, names[u.kind], teamNames);
      }
      const c = g.cities.find((c) => c.tile === id);
      return c && inspectPort(g, c, teamNames);
    }
    function inspect(target: typeof inspected) {
      inspected = target;
      const card = el("revealInspect");
      const info = inspection();
      card.hidden = !info;
      if (!info) return card.replaceChildren();
      card.dataset.team = String(info.team);
      const part = (className: string, text: string) => {
        const node = document.createElement("span");
        node.className = className;
        node.textContent = text;
        return node;
      };
      const parts = [
        part("revealKicker", info.kicker),
        part("revealName", info.title),
        part("revealDetail", info.detail),
      ];
      if (info.meter !== undefined) {
        const meter = part("revealMeter", "");
        meter.setAttribute("role", "meter");
        meter.setAttribute("aria-label", "Health");
        meter.setAttribute("aria-valuemin", "0");
        meter.setAttribute("aria-valuemax", "100");
        meter.setAttribute(
          "aria-valuenow",
          String(Math.round(info.meter * 100)),
        );
        meter.style.setProperty("--fill", String(info.meter));
        parts.push(meter);
      }
      card.replaceChildren(...parts);
    }
    function inspectAt(x: number, y: number) {
      const near = unitNear(x, y);
      if (near) return inspect({ tag: "unit", id: near.id });
      const p = view.pick(x, y);
      const port = g.cities.find((c) => c.tile === p.id);
      if (port) return inspect({ tag: "city", id: port.tile });
      // Zoomed out, pieces are tiny: take the closest one within a finger's reach.
      const reach = touch.matches ? 30 : 20;
      const closest = [
        ...g.units
          .filter((u) => u.hp > 0)
          .map((u) => ({
            pick: { tag: "unit", id: u.id } as const,
            at: projected(u),
          })),
        ...g.cities.map((c) => ({
          pick: { tag: "city", id: c.tile } as const,
          at: view.project(tiles[c.tile].x, tiles[c.tile].z),
        })),
      ]
        .map((o) => ({ ...o, d: Math.hypot(o.at.x - x, o.at.y - y) }))
        .filter((o) => o.d < reach)
        .sort((a, b) => a.d - b.d)[0];
      inspect(closest?.pick ?? null);
    }
    function frame(ms: number) {
      if (disposed) return;
      const trial = lightingControls?.trial;
      if (trial) {
        const result = trial(ms, document.hidden);
        if (result) {
          lightingControls.clearTrial();
          if (result === "standard") {
            lighting.value = "standard";
            view.setCinematic(null);
            el("cinemaOptions").hidden = true;
            defaultCamera();
            writeSessionStorage("tidefront.cinemaSlow", "1");
          }
        }
      }
      const dt = Math.min(0.2, (ms - last) / 1000);
      last = ms;
      if (arrows.size) panKeys(650 * Math.min(dt, 0.05));
      if (revealing) {
        // Same board, camera and labels. Only the renderer clock advances.
        view.draw(ms / 1000, dt, combatTime(g), true);
        overlay(combatTime(g));
        drawMinimap?.(ms);
        scheduleFrame();
        return;
      }
      const active = match?.replaying ?? running();
      const watching = active && touch.matches && camera.value === "follow";
      getSheet?.()?.setWatchingBattle(watching);
      const replaySpeed = director.update(g, view, {
        active,
        follow: camera.value === "follow",
        slowMotion: speed.value === "slow",
        dt,
        width: innerWidth,
        height: innerHeight,
      });
      const quiet =
        running() &&
        locked() &&
        !g.units.some(
          (u) =>
            u.path.length &&
            (u.remaining > 0 || (u.crossing && u.path[0] === u.crossing.to)) &&
            !u.blocked,
        ) &&
        !g.air.flights.size &&
        !g.air.fighters.some((f) => f.transit || f.scout) &&
        !g.air.rounds.length &&
        !g.units.some((u) =>
          g.units.some(
            (v) =>
              v.team !== u.team &&
              Math.hypot(v.x - u.x, v.z - u.z) <= attackRange(g, u, v),
          ),
        );
      for (const beam of g.samEffects ?? []) {
        if (
          beam.missed ||
          beam.missileHeight === undefined ||
          shownLaserBlocks.has(beam)
        )
          continue;
        shownLaserBlocks.add(beam);
        deflections.push({
          ...beam.to,
          y: beam.missileHeight,
          until: ms + 1300,
          text: "Missile intercepted",
        });
      }
      if (deflections.length)
        deflections = deflections.filter((e) => e.until > ms);
      const warning = g.air.rounds.some(
        (r) => r.team && (r.torpedo || r.missile),
      );
      const flying = g.air.fighters.some(
        (f) =>
          !f.team &&
          (f.scout ||
            f.transit ||
            (f.orbit?.patrol &&
              g.time < f.orbit.patrol.start + f.orbit.patrol.duration) ||
            flightFor(g, f)),
      );
      const pace = returningOnly()
        ? 6
        : warning
          ? 1.75
          : flying
            ? 2.75
            : quiet
              ? 6
              : 4;
      playback += (pace - playback) * (1 - Math.exp(-dt * 7));
      if (running()) acc += dt * (locked() ? playback * replaySpeed : 1);
      while (acc >= 0.05 && running() && g.winner === null) {
        acc -= 0.05;
        const prev = g.units,
          owned = g.cities.filter((c) => !c.team).length,
          enemyOwned = g.cities.filter((c) => c.team === 1).length;
        const tank = unit() ?? receipt(),
          wasSea = tank && atSea(tank),
          nextId = g.nextId;
        const previousTarget = tank?.target;
        const arrivals = g.air.fighters.filter(
          (f) =>
            f.team === 0 && f.transit && f.transit.arrival <= g.time + 0.05001,
        );
        const fighterId = g.air.nextId;
        const wasSpotted =
          g.op &&
          g.units.some((u) => u.id === g.op.flagships[1] && visible(g, u));
        const diving = g.units.filter((v) => !v.team && v.submerged);
        view.beforeStep();
        tick(g, 0.05, "turn");
        if (logOpening) {
          logOpening = false;
          log?.("opening");
        }
        if (diving.some((v) => !v.submerged && inShallows(v)))
          notify("Submarine entered littoral water · Forced shallow", true);
        if (!g.settling && g.time % 10 === 0 && lastEchoTurn !== g.time) {
          lastEchoTurn = g.time;
          const heard = echoes(g, 0);
          if (heard.length) {
            const high = heard.some((e) => e.strength === "strong");
            tone(high ? 940 : 670, 0.48, high ? 0.07 : 0.04, high ? 905 : 645);
          }
        }
        alerts.update(g);
        if (contest)
          for (const r of contest.strikeReports) {
            const name = g.cities.find((c) => c.tile === r.tile)!.name;
            const msg =
              name +
              " · " +
              strikeLabel(r.kind) +
              (r.launched
                ? " launched"
                : " cancelled · Target or base unavailable");
            if (previousTurn)
              previousTurn.launches.push({ tile: r.tile, message: msg });
            else notify(msg, !r.launched);
          }
        if (
          [...g.op.seats[0].intel.contacts.values()].some(
            (p) => p.seen === g.time && p.kind === "carrier",
          ) &&
          !wasSpotted
        )
          notify("Red flagship spotted!");
        if (arrivals.some((f) => !f.transit && f.hp > 0))
          notify("Aircraft transfer complete");
        if (
          g.air.fighters.some((f) => !f.team && f.home < 0 && f.id >= fighterId)
        )
          notify("Aircraft ready at airfield");
        const hits = g.air.impacts.map((hit) => hit.id);
        for (const hit of g.air.impacts) {
          // A sinking friendly may have been our last sight source here.
          const lit = seen(g, hit);
          if (hit.kind === "site" && (lit || !hit.team)) {
            const site = portTarget(g, hit.id);
            if (site)
              notify(
                site.city.name +
                  " · " +
                  (!hit.damage
                    ? "Missile intercepted"
                    : site.site +
                      " −" +
                      hit.damage +
                      " HP" +
                      (site.site === "runway" && runwayClosed(site.city)
                        ? " · Grounded"
                        : "")),
              );
          }
          if (!hit.team || lit) director.hit(hit.x, hit.z, hit.heavy);
          if (lit) view.burst(hit.x, hit.z, false, hit.heavy);
        }
        for (const event of g.air.events) {
          if (seen(g, event)) director.hit(event.x, event.z);
          const friendly = owner(g, event.attacker) === 0;
          // Trial strike exchanges flash on the aircraft, not at first detection.
          if (!expandedFleet || event.scoutTeam !== undefined)
            view.burst(event.x, event.z, true);
          notify(
            event.surveillance
              ? "AWACS intercepted · −50 HP"
              : event.scoutTeam !== undefined
                ? (event.scoutTeam ? "Enemy scout" : "Our scout") +
                  (event.blocked
                    ? " turned back by air defense"
                    : " damaged but broke through")
                : event.screened
                  ? (friendly ? "Our" : "Enemy") +
                    " escorts engaged " +
                    event.screened +
                    " · " +
                    event.blocked +
                    " stopped"
                  : event.blocked
                    ? (friendly ? "Enemy air defense" : "Air defense") +
                      " stopped " +
                      event.blocked +
                      " aircraft"
                    : "Strike broke through air defense",
          );
          if (seen(g, event)) play("aa", event.x, event.z);
        }
        for (const { target, threat } of g.air.saves) {
          if (!visible(g, target)) continue;
          deflections.push({
            x: target.x,
            z: target.z,
            until: ms + 1300,
            text: threat === "torpedo" ? "Torpedo blocked" : "Missile blocked",
          });
          play("aa", target.x, target.z);
        }
        if (g.air.losses.some((f) => !f.team))
          notify(
            g.air.losses.some((f) => !f.team && f.model === "awacs")
              ? "AWACS lost"
              : "Fighter lost · Build replacements at an airfield",
            true,
          );
        if (previousTarget != null && tank?.target === null)
          notify(
            g.units.some((v) => v.id === previousTarget)
              ? g.op
                ? "Contact lost · Auto fire resumed"
                : "Target out of reach · Auto fire resumed"
              : "Target destroyed · Auto fire resumed",
          );
        if (tank && tank.kind === "armor" && wasSea !== atSea(tank))
          notify(
            atSea(tank)
              ? "Mobile AA embarked · Sailing in a landing craft"
              : "Mobile AA landed · Ready next turn",
          );
        const ready = g.units.find((v) => v.id >= nextId && !v.team);
        if (ready)
          notify(
            names[ready.kind] +
              " ready · Select its blue label to give orders.",
          );
        if (g.op) {
          for (const ship of g.units) {
            const shipRank = rank(g, ship);
            if (ship.team || !shipRank || ranks.get(ship.id) === shipRank)
              continue;
            ranks.set(ship.id, shipRank);
            notify(names[ship.kind] + " · " + rankLabel(ship));
          }
          for (const port of g.cities) {
            if (port.team) continue;
            const latest = port.buildings.at(-1);
            if (!latest || developed.get(port.tile) === latest) continue;
            developed.set(port.tile, latest);
            notify(
              port.name +
                " · " +
                names[latest] +
                " ready · " +
                benefit(port.tile, latest),
            );
          }
        }
        if (railRule === "pulse")
          for (const a of g.units) {
            if (a.disruptedAt === g.time && visible(g, a))
              deflections.push({
                x: a.x,
                z: a.z,
                until: ms + 1400,
                text: "EMP · Shot lost",
              });
          }
        for (const shot of g.shots) {
          const a = prev.find((v) => v.id === shot.from),
            b = prev.find((v) => v.id === shot.to);
          if (a && b && visible(g, a) && visible(g, b)) {
            director.hit(b.x, b.z);
            view.shot(a, b);
          }
        }
        for (const id of hits) {
          marker
            .get("u" + id)
            ?.animate(
              [{ filter: "brightness(3)" }, { filter: "brightness(1)" }],
              {
                duration: 380,
              },
            );
        }
        const nextOwned = g.cities.filter((c) => !c.team).length;
        if (nextOwned !== owned) {
          tone(520, 0.5, 0.08, 1400);
          // Only escalate music when an owned or enemy-held port changes hands, not neutral expansion.
          if (
            nextOwned < owned ||
            g.cities.filter((c) => c.team === 1).length < enemyOwned
          ) {
            musicEvent();
          }
        }
        if (
          g.winner !== null ||
          (until !== null && !g.settling && g.time >= until - 0.0001)
        )
          log?.("resolved");
        if (until !== null && !g.settling && g.time >= until - 0.0001) {
          until = null;
          admiral?.prepareTurn();
          if (training) lastUi = -Infinity;
          recap();
          tone(480, 0.28);
          acc = 0;
        }
      }
      match?.frame(
        ms,
        (x, z, kind) => {
          director.hit(x, z, kind === "heavy");
          if (kind === "blocked" || kind === "miss") {
            deflections.push({
              x,
              z,
              until: ms + 850,
              text: kind === "blocked" ? "Intercepted" : "Miss",
            });
            play(kind === "blocked" ? "aa" : "splash", x, z);
          } else {
            view.burst(x, z, kind === "air", kind === "heavy");
          }
        },
        replaySpeed,
      );
      const now = combatTime(g);
      const renderTime = running() ? Math.max(0, now + acc - 0.05) : now;
      view.draw(ms / 1000, dt, renderTime, !locked());
      updateMix(
        false,
        sampleMusicContext(
          g,
          active,
          contest?.round ?? Math.floor(g.time / 10) + 1,
        ),
      );
      overlay(renderTime);
      drawMinimap?.(ms);
      if (ms - lastUi > 125) {
        refresh();
        lastUi = ms;
      }
      if (lessonCoach) {
        el("objective").textContent = "Training";
        const activeUnit = unit()?.id;
        const activeCity = city()?.tile;
        lessonCoach.update({
          ...(activeUnit !== undefined ? { unit: activeUnit } : {}),
          ...(activeCity !== undefined ? { city: activeCity } : {}),
          scouting: typeof scouting === "number" ? scouting : null,
          attacking: intent !== "move",
          production,
          locked: locked(),
        });
      }
      tracker?.observe();
      if (g.winner !== null) {
        const dialog = document.querySelector("dialog")!;
        const result =
          g.winner === -1 ? "Draw" : g.winner === 0 ? "Victory" : "Defeat";
        if (contest?.history.turns.length) {
          if (reported) return;
          reported = true;
          showMatchReport(dialog, {
            turns: contest.history.turns,
            names: teamNames,
            result,
            reason: contest.reason,
            menu: back.href,
            multiplayer: !!match,
            elapsed: Date.now() - matchStarted,
            ...(survival ? { survived: survivalClock(g.time) } : {}),
            mode: formats[contest.options.format ?? "domination"].title,
            ...(canReveal() ? { onReveal: revealBoard } : {}),
          });
          return;
        }
        dialog.querySelector("h1")!.textContent = result;
        dialog.querySelector("p")!.textContent = contest?.reason ?? "";
        dialog
          .querySelector("p")!
          .append(" · " + matchDuration(Date.now() - matchStarted));
        dialog.showModal();
        return;
      }
      scheduleFrame();
    }
    const back = el("backToMenu") as HTMLAnchorElement;
    const nav = back.closest("nav")!;
    nav.addEventListener(
      "click",
      (e) => {
        if (
          e.target instanceof HTMLButtonElement &&
          e.target.id !== "audio" &&
          !e.target.hasAttribute("data-keep-menu")
        )
          nav.hidePopover();
      },
      { signal },
    );
    if (!match)
      back.addEventListener("click", () => noteRoute("menu"), { signal });
    if (match) {
      back.onclick = () => {
        if (g.winner !== null) return true;
        if (!confirm("Leave this match? This ends the game for both players."))
          return false;
        tracker?.leave("forfeit");
        match.leave();
        return true;
      };
      el("reset").hidden = true;
      const status = el("peerStatus");
      const reset = document.createElement("button");
      reset.className = el("reset").className;
      reset.textContent = "Reset orders";
      reset.onclick = () => match.reset();
      nav.insertBefore(reset, back);
      el("replay").onclick = () => location.assign(back.href);
      el("replay").textContent = "Back to menu";
      showDamage(match.view.damage ?? []);
      const update = (sync: boolean) => {
        status.textContent = match.status;
        reset.disabled = match.locked;
        if (sync) {
          showReport(false);
          showDamage(match.view.damage ?? []);
          selected = { tag: "none" };
          skipped.clear();
          aiming = null;
          scouting = null;
          strikeVisit = null;
          intent = "move";
          lastActions = "";
          alerts.update(g);
          tone(480, 0.28);
        }
        refresh();
      };
      cleanups.push(match.listen(update));
      cleanups.push(() => match.disconnect());
      update(false);
    }
    if (
      contest &&
      crown &&
      !match &&
      !training &&
      localModes(location.hostname)
    ) {
      // The local build watcher copies the balance file on save. Never swap
      // rules in the middle of simultaneous orders or replay prior scores.
      const active = () => g.winner === null && document.body.contains(early);
      const poll = Effect.gen(function* () {
        yield* Effect.sleep("2 seconds");
        if (!active() || running() || document.hidden) return;
        const rules = yield* Effect.tryPromise(() =>
          fetch("/assets/crown.json", { cache: "no-store" }),
        ).pipe(
          Effect.flatMap((res) =>
            res.ok
              ? Effect.tryPromise(() => res.json() as Promise<unknown>)
              : Effect.succeed(null),
          ),
          Effect.option,
        );
        if (
          Option.isNone(rules) ||
          running() ||
          !active() ||
          !applyCrownRules(contest, rules.value)
        )
          return;
        winPoints = contest.rules.target;
        crown.progress = crownProgress(crown, contest.rules);
        for (const node of document.querySelectorAll("[data-format-rule]"))
          node.textContent = crownDescription(contest.rules);
        for (const node of document.querySelectorAll("[data-vp-target]"))
          node.textContent = String(winPoints);
        notify("Crown rules updated · " + winPoints + " VP to win");
        refresh();
      });
      pollFiber = Effect.runFork(
        Effect.whileLoop({
          while: () => !disposed && active(),
          body: () => poll,
          step: () => {},
        }),
      );
    }
    refresh();
    scheduleFrame();
  });
  if (Result.isFailure(init)) {
    dispose();
    throw init.failure;
  }
  return dispose;
}
