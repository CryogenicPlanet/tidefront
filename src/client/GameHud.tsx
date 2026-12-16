import {
  Bell,
  ChartNoAxesColumn,
  ChevronLeft,
  ChevronUp,
  Ellipsis,
  Expand,
  House,
  Map as MapIcon,
  Plane,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { formats, victoryTarget, type Format } from "../game/experiments";
import "./illustrated.css";
import "./phone.css";
import "./reveal.css";
import { Button } from "../components/ui/button";
import { MenuSettings } from "./MenuSettings";
import { RotateCcw, LogOut } from "lucide-react";
import { createSheetController, type SheetController } from "./mobile-sheet";

function MapLayers() {
  return (
    <>
      <svg
        id="uncharted"
        width="100%"
        height="100%"
        style={{ display: "none" }}
      >
        <defs>
          <linearGradient id="deep" x2="0.3" y2="1">
            <stop stopColor="#143b54" />
            <stop offset="1" stopColor="#0a233b" />
          </linearGradient>
          <pattern
            id="sector"
            width="68"
            height="54.4"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M68 0H0V54.4"
              fill="none"
              stroke="#86cde4"
              strokeOpacity=".13"
            />
            <path
              d="M0 4V0H4M64 0H68V4M0 50V54H4M64 54H68V50"
              fill="none"
              stroke="#86cde4"
              strokeOpacity=".2"
            />
          </pattern>
          <mask id="charted">
            <rect width="100%" height="100%" fill="white" />
            <path id="explored" fill="black" />
          </mask>
        </defs>
        <g mask="url(#charted)">
          <rect width="100%" height="100%" fill="url(#deep)" />
          <rect width="100%" height="100%" fill="url(#sector)" />
        </g>
      </svg>
      <svg id="routes" width="100%" height="100%"></svg>
      <div id="markers"></div>
    </>
  );
}

function Scoreboard({ format }: Pick<Ruleset, "format">) {
  return (
    <>
      <header className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-start justify-between">
        <button
          id="logo"
          popoverTarget="gameMenu"
          aria-label="Game menu"
          aria-keyshortcuts="Escape"
          title="Menu · Esc"
          className="hud-btn hud-panel pointer-events-auto flex h-11 items-center gap-2.5 rounded-xl pr-2 pl-3 font-sans text-[14px] font-medium text-foam hover:bg-deck"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className="static size-4 fill-none stroke-mist stroke-[1.6]"
            strokeLinecap="round"
          >
            <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
          </svg>
          Menu
          <kbd className="rounded-md border border-rule px-1.5 py-0.5 font-sans text-[11px] text-mist">
            Esc
          </kbd>
          <span hidden></span>
        </button>
        <div
          data-format={format}
          className="goal hud-panel rounded-none! pointer-events-auto absolute top-0 left-1/2 flex h-12 -translate-x-1/2 items-stretch overflow-hidden"
        >
          <b
            id="blue"
            className="flex max-w-[24vw] items-center gap-2 px-4 font-display text-[15px] font-semibold whitespace-nowrap text-foam"
          ></b>
          <div
            id="objective"
            className="flex items-center border-x border-rule px-4 font-sans text-[12.5px] whitespace-nowrap text-mist"
          >
            Hold 3 cities for 30s
          </div>
          {format === "survival" ? (
            <button
              id="red"
              type="button"
              className="hud-btn cursor-pointer px-4 text-foam hover:bg-deck"
            />
          ) : (
            <b
              id="red"
              className="flex max-w-[24vw] items-center gap-2 px-4 font-display text-[15px] font-semibold whitespace-nowrap text-foam"
            ></b>
          )}
        </div>
        <div
          id="cash"
          title="Credits"
          className="hud-panel pointer-events-auto flex h-11 items-center gap-2 rounded-xl px-4 font-display text-[21px] font-semibold text-brass tabular-nums"
        ></div>
      </header>
      <div
        id="peerStatus"
        role="status"
        className="hud-panel absolute top-[72px] left-1/2 z-[9] max-w-[55vw] -translate-x-1/2 rounded-full px-4 py-2 text-center font-sans text-[13px] text-brass empty:hidden"
      ></div>
    </>
  );
}

function GameMenu() {
  const action =
    "h-9 border border-solid border-input bg-deck px-1 text-[13px] text-foam hover:bg-deck-hover focus-visible:ring-brass/60 active:translate-y-0 phone:min-h-11";
  return (
    <>
      <nav
        id="gameMenu"
        aria-label="Game menu"
        popover="auto"
        className="hud-panel fixed inset-auto top-[64px] left-3 m-0 hidden w-[336px] max-w-[calc(100vw-24px)] grid-cols-2 gap-1.5 overflow-x-hidden overscroll-contain rounded-xl bg-hull p-3 font-sans text-sm before:hidden! [&:popover-open]:grid [&_svg]:pointer-events-none [&_svg]:static"
      >
        <header className="col-span-2 flex items-center justify-between pb-1 pl-2">
          <div className="font-[family-name:var(--hud-serif)] text-2xl leading-none">
            Game menu
          </div>
          <Button
            aria-label="Close game menu"
            popoverTarget="gameMenu"
            popoverTargetAction="hide"
            variant="ghost"
            size="icon"
            className="hud-btn text-mist hover:text-foam phone:size-11"
          >
            <X size={18} />
          </Button>
        </header>
        <Button
          id="briefingButton"
          popoverTarget="briefing"
          hidden
          variant="outline"
          className={action}
        >
          How to win
        </Button>
        <Button
          id="rulesButton"
          popoverTarget="rules"
          hidden
          variant="outline"
          className={action}
        >
          Full rules
        </Button>
        <Button
          id="damageToggle"
          popoverTarget="damageGuide"
          variant="outline"
          className={action}
        >
          Damage guide
        </Button>
        <Button
          id="simpleControls"
          hidden
          aria-pressed="false"
          variant="outline"
          className={
            action +
            " aria-pressed:border-teal/40 aria-pressed:bg-teal/10 aria-pressed:text-teal"
          }
        >
          Simple controls
        </Button>
        <MenuSettings />
        <div className="col-span-2 mx-2 my-1 h-px bg-rule" />
        <Button id="reset" variant="outline" className={action}>
          <RotateCcw /> Restart
        </Button>
        <Button
          asChild
          variant="outline"
          className={action + " text-brass no-underline"}
        >
          <a id="backToMenu" href="/">
            <LogOut /> Main menu
          </a>
        </Button>
      </nav>
      <div id="cycle" hidden>
        <button
          id="recap"
          hidden
          aria-expanded="false"
          aria-controls="events"
        ></button>
        <div id="events" hidden></div>
      </div>
      <section
        id="portStrike"
        popover="auto"
        aria-labelledby="portStrikeName"
        className="hud-panel fixed inset-0 m-auto hidden h-fit max-h-[94dvh] w-[min(380px,calc(100vw-2rem))] gap-3 overflow-y-auto bg-hull p-4 text-foam backdrop:bg-abyss/55 [&:popover-open]:grid"
      >
        <div className="flex items-center justify-between gap-2">
          <span id="portStrikeName" className="font-serif text-2xl" />
          <Button
            variant="ghost"
            aria-label="Close port details"
            popoverTarget="portStrike"
            popoverTargetAction="hide"
            className="size-11"
          >
            <X />
          </Button>
        </div>
        <div className="border-y border-rule py-3 text-sm">
          <div id="portAirspace" className="font-medium text-brass" />
          <div id="portCoverage" className="mt-1 text-mist" />
        </div>
        <div id="portInstruction" className="text-sm" />
        {(["runway", "walls"] as const).map((site) => (
          <Button
            key={site}
            id={"strike-" + site}
            variant="outline"
            className="grid h-auto min-h-12 justify-items-start justify-stretch gap-1 whitespace-normal p-3 text-left disabled:opacity-70"
          >
            <span className="flex w-full justify-between gap-2">
              {site === "runway" ? "Runway" : "Walls"}
              <span className="text-brass" id={"hp-" + site} />
            </span>
            <span className="text-xs font-normal text-mist">
              {site === "runway"
                ? "At 0 HP flights stop. Supplied runways repair 10 HP per turn and reopen at 40 HP."
                : "Damage reduces air defense and makes the port easier to capture."}
            </span>
          </Button>
        ))}
      </section>
      <section
        id="damageGuide"
        popover="auto"
        aria-label="Damage guide"
        className="hud-panel fixed inset-auto top-[64px] left-3 m-0 hidden max-h-[calc(100vh-84px)] w-[min(400px,calc(100vw-24px))] flex-col gap-3 overflow-y-auto rounded-xl bg-hull p-4 font-sans text-[13px] leading-relaxed text-mist [&:popover-open]:flex [&_h3]:m-0 [&_h3]:mt-1 [&_h3]:font-sans [&_h3]:text-[11.5px] [&_h3]:font-medium [&_h3]:tracking-[0.12em] [&_h3]:text-brass [&_h3]:uppercase [&_p]:m-0 [&_table]:w-full [&_table]:border-collapse [&_table]:tabular-nums [&_tbody_th]:text-[13px] [&_tbody_th]:text-foam [&_tbody_tr]:border-t [&_tbody_tr]:border-rule [&_td]:py-1.5 [&_td]:pl-2 [&_td]:text-right [&_td]:text-foam [&_td.guideRole]:pt-0 [&_td.guideRole]:pl-0 [&_td.guideRole]:text-left [&_td.guideRole]:text-[12px] [&_td.guideRole]:text-mist [&_td.none]:text-haze [&_th]:py-1.5 [&_th]:text-right [&_th]:font-medium [&_th:first-child]:text-left [&_thead_th]:text-[11.5px] [&_thead_th]:text-haze [&_tr:has(.guideRole)]:border-t-0"
      ></section>
    </>
  );
}

type Ruleset = { format: Format; trials: boolean };

function Briefing({ format, trials }: Ruleset) {
  const survival = format === "survival";
  const campaign =
    survival || format === "expedition" || format === "annihilation";
  return (
    <>
      <section
        id="briefing"
        popover="auto"
        aria-labelledby="briefingTitle"
        className="hud-panel fixed inset-0 m-auto hidden h-fit max-h-[94dvh] overflow-y-auto w-[min(460px,calc(100vw-2rem))] gap-5 rounded-2xl bg-hull p-6 backdrop:bg-abyss/55 [&:popover-open]:grid"
      >
        <header className="static grid gap-1.5">
          <span className="font-sans text-[13px] font-medium text-brass">
            {formats[format].title}
          </span>
          <h2
            id="briefingTitle"
            className="m-0 font-display text-[30px] leading-none font-semibold text-foam"
          >
            {formats[format].goal}
          </h2>
        </header>
        <div
          aria-hidden="true"
          className="flex items-center gap-2.5 rounded-xl border border-rule bg-abyss/60 px-4 py-3.5"
        >
          <span className="flex h-7 shrink-0 items-center gap-1.5 rounded-[7px] whitespace-nowrap border border-brass bg-brass/15 px-2.5 font-sans text-[14px] font-semibold text-brass-soft shadow-[0_0_0_3px_#ffd27a1f]">
            <span className="size-[7px] rounded-full bg-haze"></span>
            {survival
              ? "♛ Capital"
              : campaign
                ? "Orders"
                : format === "trade"
                  ? "Port"
                  : format === "crown"
                    ? "★ Central port"
                    : "★ Star port"}
          </span>
          <span
            id="briefingFog"
            className="font-sans text-[12.5px] leading-snug text-mist"
          >
            Star ports start hidden in the fog. Once scouted they get a gold
            tag.
          </span>
        </div>
        <ol className="m-0 grid list-none gap-4 p-0">
          <li className="grid grid-cols-[28px_1fr] gap-x-3 gap-y-1">
            <b className="row-span-2 grid size-7 place-items-center rounded-full border border-rule-strong font-display text-[15px] font-semibold text-mist">
              1
            </b>
            <strong className="font-display text-[19px] leading-7 font-semibold text-foam">
              Give your first order
            </strong>
            <p className="m-0 font-sans text-[13.5px] leading-relaxed text-mist">
              {survival
                ? "Select the zone count up top to find the red diamonds. Send ships between these entry points and your capital."
                : format === "expedition"
                  ? "Take Meridian with your carrier group’s escorts. Your rear guard protects the capital, and a lone submarine starts beyond Meridian on the rival side."
                  : format === "annihilation"
                    ? "Expand for income and reinforcements. Keep a destroyer or landed mobile AA unit available to take the last enemy port."
                    : format === "crown"
                      ? "Send a destroyer, frigate or landed mobile AA unit to the Crown. Leave one there to keep it."
                      : trials
                        ? "Select a destroyer or frigate, then choose a neutral port. End turn to sail. Stay beside the port to capture it."
                        : "Select a destroyer, then choose a neutral port. End turn to sail. Stay beside it for 2 full turns to capture it."}
            </p>
          </li>
          <li className="grid grid-cols-[28px_1fr] gap-x-3 gap-y-1">
            <b className="row-span-2 grid size-7 place-items-center rounded-full border border-rule-strong font-display text-[15px] font-semibold text-mist">
              2
            </b>
            <strong className="font-display text-[19px] leading-7 font-semibold text-foam">
              {survival
                ? "Hold the capital"
                : campaign
                  ? "Victory condition"
                  : "Keep them supplied"}
            </strong>
            <p className="m-0 font-sans text-[13.5px] leading-relaxed text-mist">
              {survival ? (
                "The clock stops as soon as raiders take your capital. Keep a ship close to interrupt their capture."
              ) : (
                <span data-format-rule>{formats[format].rule}</span>
              )}
            </p>
          </li>
          <li className="grid grid-cols-[28px_1fr] gap-x-3 gap-y-1">
            <b className="row-span-2 grid size-7 place-items-center rounded-full border border-rule-strong font-display text-[15px] font-semibold text-mist">
              3
            </b>
            <strong className="font-display text-[19px] leading-7 font-semibold text-foam">
              {survival ? (
                "Count every second"
              ) : campaign ? (
                "Watch the top bar"
              ) : (
                <>
                  First to <span data-vp-target>{victoryTarget(format)}</span>{" "}
                  VP wins
                </>
              )}
            </strong>
            <p className="m-0 font-sans text-[13.5px] leading-relaxed text-mist">
              {survival
                ? "Each turn adds 10 seconds. Carriers arrive at 4:00, battleships at 6:00, multiple carrier groups at 8:00 and armadas at 10:00."
                : format === "expedition"
                  ? "The timer shows uninterrupted control. Level 2 ports relay across gaps of up to 44 hexes. Supply ships bridge up to 18."
                  : format === "annihilation"
                    ? "The counters show surviving units. Holding a capital alone cannot win."
                    : "Scores appear at the top of the screen. Holding the enemy ♛ capital for 3 turns also wins."}
            </p>
          </li>
        </ol>
        <p className="hidden pointer-coarse:block text-sm text-brass">
          Tap to select and give orders. Drag to pan. Pinch to zoom.
        </p>
        <footer className="static flex items-center justify-between gap-3">
          <button
            popoverTarget="rules"
            className="hud-btn font-sans text-[13px] text-mist underline-offset-4 hover:text-foam hover:underline"
          >
            Full rules
          </button>
          <button
            popoverTarget="briefing"
            popoverTargetAction="hide"
            autoFocus
            className="cmd cmd-lit h-11"
          >
            Start planning
          </button>
        </footer>
      </section>
    </>
  );
}

function Rules({ format, trials }: Ruleset) {
  return (
    <>
      <section
        id="rules"
        popover="auto"
        aria-labelledby="rulesTitle"
        className="hud-panel fixed inset-0 m-auto hidden max-h-[86vh] w-[min(880px,calc(100vw-2rem))] grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-2xl bg-hull p-0 backdrop:bg-abyss/60 [&:popover-open]:grid"
      >
        <header className="static flex items-center justify-between border-b border-rule px-6 py-4">
          <div className="grid gap-1">
            <span className="font-sans text-[13px] font-medium text-brass">
              Full rules
            </span>
            <h2
              id="rulesTitle"
              className="m-0 font-display text-[28px] leading-none font-semibold text-foam"
            >
              {formats[format].title}
            </h2>
          </div>
          <button
            popoverTarget="rules"
            popoverTargetAction="hide"
            aria-label="Close"
            className="hud-btn grid size-8 place-items-center rounded-lg text-[15px] text-mist hover:bg-deck hover:text-foam"
          >
            ✕
          </button>
        </header>
        <div className="overflow-y-auto px-6 pt-5 pb-1 font-sans text-[13.5px] leading-relaxed text-mist [&_b]:font-medium [&_b]:text-foam [&_h3]:m-0 [&_h3]:font-sans [&_h3]:text-[11.5px] [&_h3]:font-medium [&_h3]:tracking-[0.12em] [&_h3]:text-brass [&_h3]:uppercase [&_li]:relative [&_li]:pl-3.5 [&_li]:before:absolute [&_li]:before:top-[0.7em] [&_li]:before:left-0 [&_li]:before:size-1 [&_li]:before:rounded-full [&_li]:before:bg-rule-strong [&_ul]:m-0 [&_ul]:grid [&_ul]:list-none [&_ul]:gap-1.5 [&_ul]:p-0">
          <div className="columns-2 gap-x-8">
            <section className="static mb-6 grid break-inside-avoid content-start gap-2.5">
              <h3>{format === "survival" ? "Survival" : "Winning"}</h3>
              {format === "domination" && (
                <div
                  className="flex flex-wrap gap-1.5"
                  aria-label="VP per turn"
                >
                  <span className="rounded-md border border-brass/40 bg-brass/10 px-2 py-1 font-sans text-[12.5px] font-medium text-brass-soft tabular-nums">
                    2★ +2 VP
                  </span>
                  <span className="rounded-md border border-brass/40 bg-brass/10 px-2 py-1 font-sans text-[12.5px] font-medium text-brass-soft tabular-nums">
                    3★ +5 VP
                  </span>
                  <span className="rounded-md border border-brass/40 bg-brass/10 px-2 py-1 font-sans text-[12.5px] font-medium text-brass-soft tabular-nums">
                    4★ +8 VP
                  </span>
                  <span className="rounded-md border border-brass/40 bg-brass/10 px-2 py-1 font-sans text-[12.5px] font-medium text-brass-soft tabular-nums">
                    5★ +11 VP
                  </span>
                </div>
              )}
              <ul>
                <li>
                  <span data-format-rule>{formats[format].rule}</span>{" "}
                  {format !== "survival" &&
                    format !== "expedition" &&
                    format !== "annihilation" && (
                      <>
                        <b>
                          First to{" "}
                          <span data-vp-target>{victoryTarget(format)}</span> VP
                        </b>{" "}
                        wins.
                      </>
                    )}
                </li>
                {format === "survival" ? (
                  <>
                    <li>
                      Each full turn lasts <b>10 seconds</b> of game time.
                      Planning and playback speed do not affect your score.
                    </li>
                    <li>
                      Raider fleets grow continuously. Red diamonds mark active
                      sea zones. Raiders start without cities, but can take
                      ports and build reinforcements there.
                    </li>
                    <li>
                      Capture neutral ports to fund your defense. Keep your
                      capital guarded even when you expand.
                    </li>
                  </>
                ) : format === "expedition" ? (
                  <li>
                    Upgrade outposts to level 2 to relay supply across gaps up
                    to 44 hexes. Supply ships relay up to 18 sea steps.
                    Eliminating all rival ports and units also wins.
                  </li>
                ) : (
                  format !== "annihilation" && (
                    <li>
                      Or capture the enemy capital ♛ and{" "}
                      <b>keep it for three more turns</b>.
                    </li>
                  )
                )}
                <li>Losing a flagship alone never ends this match.</li>
              </ul>
            </section>
            <section className="static mb-6 grid break-inside-avoid content-start gap-2.5">
              <h3>Capturing ports</h3>
              {format === "crown" && (
                <p>
                  At the Crown, one capture unit from each side stops scoring
                  and resets the takeover. Extra units, walls and experience do
                  not change its timer. Upgrade a port to level 2 to open more
                  routes. Cyan lines count toward the bonus, amber lines are
                  blocked, and grey lines add no VP. The usual rules below apply
                  to other ports.
                </p>
              )}
              <ul>
                <li>
                  {trials ? (
                    <>
                      Bring{" "}
                      <b>frigates, destroyers or landed mobile AA units</b>{" "}
                      alongside. A fresh destroyer takes two turns for a neutral
                      port, three for a supplied enemy port or five against
                      intact walls. Reinforcements and veteran crews speed
                      capture. Injuries slow it down. Cut supply or damage walls
                      to weaken resistance.
                    </>
                  ) : (
                    <>
                      Send a <b>destroyer or landed mobile AA unit</b> to a
                      port. Stay uncontested for <b>two turns</b> to capture it,
                      or three with walls.
                    </>
                  )}
                </li>
                <li>
                  Aircraft evacuate to the nearest friendly airfield or carrier
                  with space. Transfers take one turn.
                </li>
                <li>
                  Newly captured ports <b>recover for two turns</b>: unit orders
                  take one extra turn and cannot be rushed. Buildings and
                  upgrades run normally.
                </li>
              </ul>
            </section>
            <section className="static mb-6 grid break-inside-avoid content-start gap-2.5">
              <h3>Supply and trade</h3>
              <ul>
                <li>
                  <b>Level 2 cities relay supplies</b> from your capital. Select
                  a city to see its routes. One open path keeps it supplied.
                </li>
                <li>
                  {format === "trade"
                    ? "Gold dots preview potential routes from home. Cyan routes are open, amber routes are blocked. Supply ships only relay up to 8 hexes. Isolated ports lose VP income immediately but can use reserves for production."
                    : "When all paths close, trade stops first, then scoring and production stop as reserves run out."}
                </li>
                <li>
                  Trade ports earn full partner bonuses through four
                  connections, then one more credit per two additional
                  connections.
                </li>
              </ul>
            </section>
            <section className="static mb-6 grid break-inside-avoid content-start gap-2.5">
              <h3>Cities and production</h3>
              <ul>
                <li>
                  <b>Level 2</b> unlocks submarines, cruisers and aircraft.
                </li>
                <li>
                  <b>Level 3</b> unlocks carriers after recovery, gives 5% off
                  units and adds a second build slot.
                </li>
                <li>
                  <b>Level 4</b> gives 10% off units and cuts ship production by
                  one more turn, down to a minimum of one.
                </li>
                <li>
                  Shipyards cut one turn from all ship builds, down to one turn.
                  From level 3 they launch veteran ships (+1 move). Level 4
                  shipyards train visiting idle ships within three hexes (+20 XP
                  per turn up to Veteran).
                </li>
                <li>
                  Airfield works give 5, 6 and 8 combat slots at levels 2, 3 and
                  4, cut aircraft costs by a third and halve build time. Idle
                  aircraft repair 50 HP per turn at level 2, 60 at level 3 and
                  fully at level 4.
                </li>
                <li>
                  In Fleet trials, level 4 ports need a Shipyard for battleships
                  and Airfield works for stealth bombers.
                </li>
                <li>
                  Rush completes one job per city each turn for extra credits.
                </li>
              </ul>
            </section>
            <section className="static mb-6 grid break-inside-avoid content-start gap-2.5">
              <h3>Movement and terrain</h3>
              <ul>
                <li>
                  <b>Open sea is fast</b>: deep blue water costs ships 0.8 a
                  hex. <b>Teal coastal water is slow</b> at 1.5 a hex. On your
                  connected, unblocked trade lanes ships pay 0.6 offshore or 1
                  on the coast.
                </li>
                <li>
                  Ships launch up to 4 connected water hexes from a crowded
                  port. Amber routes are blocked.
                </li>
                <li>
                  Snowy ridges block surface vision; aircraft see over them.
                  Crossing a ridge reduces cruiser and city missile range by
                  40%.
                </li>
              </ul>
            </section>
            <section className="static mb-6 grid break-inside-avoid content-start gap-2.5">
              <h3>Sensors and vision</h3>
              <ul>
                <li>
                  <b>EMCON</b> switches ship radar off. Quiet ships see 3 hexes.
                </li>
                <li>
                  Blue shows vision, amber shows ship contact range. Base
                  contact range is 3; <b>radar adds 3</b>, active sonar adds 4
                  and a defense boost adds 2.
                </li>
                <li>
                  Restored radar stays on for one turn. Cities and aircraft keep
                  their own sight.
                </li>
                <li>
                  Cities see 4 hexes at level 1 and gain one hex per level. An
                  Observation tower adds 4 more. Ridges still block city vision.
                </li>
                <li>
                  AWACS patrols can move 14 hexes from their current position
                  and stay within 28 of home.
                </li>
              </ul>
            </section>
            <section className="static mb-6 grid break-inside-avoid content-start gap-2.5">
              <h3>Submarines and blockades</h3>
              <ul>
                <li>
                  Independent frigates close only their own route hex.
                  Destroyers cover radius 1. Both need active signals. A
                  defending destroyer within 2 hexes contests the raid.
                </li>
                <li>
                  Port sonar spots surfaced and submerged subs. Level 2 or
                  higher gives radius 1, a shipyard gives 2 and an observation
                  tower gives 4. Only the longest range applies.
                </li>
                <li>
                  <b>Covert blockade</b> covers radius 1. <b>Area blockade</b>{" "}
                  makes your sub public and closes routes within 3 hexes until
                  an enemy surface ship enters.
                </li>
                <li>
                  Destroyers and subs within 2 hexes can spot a blockading
                  submarine.
                </li>
                <li>
                  A dashed noise ring marks a possible contact; only confirmed
                  contacts can be targeted. Moving several turns in a row,
                  firing and active sonar raise noise. Coastal water adds
                  stealth.
                </li>
                <li>
                  The <b>coral ring</b> marks a fleet blockade: a carrier with
                  one linked escort within 3 hexes closes enemy routes within 4
                  hexes. Each extra escort in formation adds 1. The carrier is
                  visible to ships at least that far. Silence the whole group to
                  lift it.
                </li>
              </ul>
            </section>
            <section className="static mb-6 grid break-inside-avoid content-start gap-2.5">
              <h3>Controls</h3>
              <ul className="touchControls">
                <li>
                  Drag to pan and pinch to zoom. Tap the house to return to your
                  capital.
                </li>
                <li>
                  Tap a unit and then a destination. Tap Orders to fold the
                  panel for a clear view, or × to cancel or deselect.
                </li>
                <li>
                  Use the gold button to visit ready units and cities. End turn
                  sends your orders.
                </li>
              </ul>
              <dl className="m-0 grid pointer-coarse:hidden grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-2 [&_dd]:m-0 [&_kbd]:rounded-md [&_kbd]:border [&_kbd]:border-rule-strong [&_kbd]:bg-deck [&_kbd]:px-1.5 [&_kbd]:py-0.5 [&_kbd]:font-sans [&_kbd]:text-[11.5px] [&_kbd]:whitespace-nowrap [&_kbd]:text-foam">
                <div className="contents">
                  <dt>
                    <kbd>← ↑ → ↓</kbd>
                  </dt>
                  <dd>Pan the map</dd>
                </div>
                <div className="contents">
                  <dt>
                    <kbd>+ / −</kbd>
                  </dt>
                  <dd>Zoom</dd>
                </div>
                <div className="contents">
                  <dt>
                    <kbd>Home</kbd>
                  </dt>
                  <dd>Jump to your capital</dd>
                </div>
                <div className="contents">
                  <dt>
                    <kbd>Enter</kbd>
                  </dt>
                  <dd>Visit the next ready unit or city, then end the turn</dd>
                </div>
                <div className="contents">
                  <dt>
                    <kbd>Shift + Enter</kbd>
                  </dt>
                  <dd>End the turn early</dd>
                </div>
                <div className="contents">
                  <dt>
                    <kbd>A</kbd>
                  </dt>
                  <dd>Toggle Alert on the selected unit</dd>
                </div>
                <div className="contents">
                  <dt>
                    <kbd>Esc</kbd>
                  </dt>
                  <dd>Cancel, deselect, or open the menu</dd>
                </div>
              </dl>
              <p className="m-0 text-[12.5px] text-haze">
                Alerted units leave the ready queue until they spot a new enemy
                or come under attack. Passing a unit leaves its orders
                unchanged.
              </p>
            </section>
          </div>
        </div>
      </section>
    </>
  );
}

function MapInfo({ touch }: { touch: boolean }) {
  // Phones list the flight deck's controls first and fold the range legend
  // away under its own heading; desktops float both beside the map.
  if (touch)
    return (
      <div id="mapInfo">
        <section id="hangar" aria-label="Planes" hidden></section>
        <details id="rangeLegend">
          <summary>Map ranges</summary>
          <aside id="rangeKey" aria-label="Map ranges in hexes" hidden></aside>
        </details>
      </div>
    );
  return (
    <div id="mapInfo">
      <aside id="rangeKey" aria-label="Map ranges in hexes" hidden></aside>
      <section id="hangar" hidden></section>
    </div>
  );
}

function MapControls({ touch }: { touch: boolean }) {
  return (
    <>
      <aside className="hud-panel absolute top-[68px] right-3 z-10 flex flex-col gap-0.5 rounded-xl p-1">
        <button
          id="home"
          title="Center on home port (Home)"
          aria-keyshortcuts="Home"
          hidden
          aria-label="Center on home port"
          className="hud-btn grid size-9 place-items-center rounded-lg text-[17px] text-foam hover:bg-deck"
        >
          {touch ? <House aria-hidden className="mapGlyph" /> : "⌂"}
        </button>
        <button
          id="plus"
          title="Zoom in (+)"
          className="hud-btn grid size-9 place-items-center rounded-lg text-[19px] text-foam hover:bg-deck"
        >
          +
        </button>
        <button
          id="minus"
          title="Zoom out (−)"
          className="hud-btn grid size-9 place-items-center rounded-lg text-[19px] text-foam hover:bg-deck"
        >
          −
        </button>
      </aside>
      {!touch && <MapInfo touch={false} />}
      <section
        id="minimap"
        hidden
        aria-label="Minimap"
        className="pointer-events-none absolute right-3 bottom-[170px] z-[8] grid w-[clamp(168px,14vw,224px)] justify-items-end gap-1.5"
      >
        <button
          aria-expanded={!touch}
          aria-controls="overview"
          aria-label={touch ? "Minimap" : undefined}
          className="hud-btn hud-panel pointer-events-auto h-7 rounded-lg px-2.5 font-sans text-[12px] text-mist hover:text-foam"
        >
          {touch ? (
            <>
              <MapIcon aria-hidden className="mapGlyph" />
              <span className="mapCaption">Map</span>
            </>
          ) : (
            "Map −"
          )}
        </button>
        <div className="hud-panel pointer-events-auto relative w-full overflow-hidden rounded-xl has-[canvas[hidden]]:hidden">
          <canvas
            id="overview"
            hidden={touch}
            aria-label="Move the camera"
            title={
              touch
                ? "Tap or drag to pan"
                : "Click or drag to pan · Scroll to zoom"
            }
            className="static block w-full cursor-crosshair"
          ></canvas>
          <i className="absolute rounded-[2px] border border-brass shadow-[0_0_0_500px_#03111e30]"></i>
        </div>
      </section>
    </>
  );
}

/** On phones the name and hull stay put while the orders and the flight
 * deck scroll beneath them, so no control floats over the list. */
function SheetBody({
  touch,
  children,
}: {
  touch: boolean;
  children: ReactNode;
}) {
  return touch ? <div className="sheetBody">{children}</div> : <>{children}</>;
}

function CommandDock({
  touch,
  onSheet,
}: {
  touch: boolean;
  onSheet?: (controller: SheetController | null) => void;
}) {
  const bindUnitSheet = (sheet: HTMLElement | null) => {
    if (!sheet) return;
    const controller = createSheetController(sheet);
    onSheet?.(controller);
    return () => {
      onSheet?.(null);
      controller.dispose();
    };
  };
  return (
    <>
      <footer className="pointer-events-none absolute inset-x-3 bottom-3 z-10 grid grid-cols-[auto_minmax(0,1fr)_minmax(196px,216px)] items-end gap-4">
        {/* One command window per selection, after console battle menus:
            who it is and its health, the sensors tab, the order list, then
            the defense choice. Stats stay folded under Details. */}
        <div
          id="unitWindow"
          ref={touch ? bindUnitSheet : undefined}
          className="cmd-window pointer-events-auto col-start-1 grid max-h-[calc(100dvh-96px)] w-[300px] overflow-y-auto [&:has(#selection:empty):has(#actions:empty)]:hidden [.cityDock_&]:w-[340px]"
        >
          {touch && (
            <div className="sheetHeader">
              <button id="sheetBack" hidden aria-label="Back to orders">
                <ChevronLeft aria-hidden className="sheetGlyph" />
                <span>Orders</span>
              </button>
              <button
                id="sheetToggle"
                aria-expanded="true"
                aria-controls="actionBar mapInfo"
                title="Swipe up for every order, down to fold"
              >
                Orders
              </button>
              <button
                id="sheetExpand"
                aria-expanded="false"
                aria-controls="actionBar mapInfo"
              >
                <ChevronUp aria-hidden className="sheetGlyph" />
              </button>
              <button id="sheetDismiss" aria-label="Clear selection">
                <X aria-hidden className="sheetGlyph" />
              </button>
            </div>
          )}
          <div id="selection" className="empty:hidden"></div>
          <SheetBody touch={touch}>
            <div id="actionBar" className="has-[#actions:empty]:hidden">
              <div id="actions"></div>
              <div className="cmd-window-foot">
                <button
                  id="orderDetails"
                  className="hud-action"
                  hidden
                  aria-expanded="false"
                >
                  <Ellipsis className="orderGlyph" aria-hidden />
                  <span id="orderCaption">More orders</span>
                </button>
                {touch && (
                  <button
                    id="planesButton"
                    className="hud-action"
                    hidden
                    aria-expanded="false"
                    aria-controls="hangar"
                  >
                    <Plane className="orderGlyph" aria-hidden />
                    <span>Planes</span>
                  </button>
                )}
                <button
                  id="unitAlert"
                  aria-keyshortcuts="A"
                  hidden
                  aria-pressed="false"
                  title="Skip this unit until it spots a new enemy or comes under attack"
                  className="hud-action"
                >
                  <Bell className="orderGlyph" aria-hidden />
                  <span id="alertCaption">Alert</span>
                </button>
                <button
                  type="button"
                  className="hud-action cmd-details"
                  aria-expanded="false"
                  onClick={(event) => {
                    const open = event.currentTarget
                      .closest("#unitWindow")
                      ?.classList.toggle("details");
                    event.currentTarget.setAttribute(
                      "aria-expanded",
                      String(!!open),
                    );
                  }}
                >
                  <ChartNoAxesColumn className="orderGlyph" aria-hidden />
                  <span>Stats</span>
                </button>
              </div>
            </div>
            {touch && <MapInfo touch />}
          </SheetBody>
        </div>
        <div
          id="message"
          className="col-start-2 max-w-[560px] justify-self-start font-sans text-[14px] leading-snug text-foam empty:hidden"
        ></div>
        <div className="cmd-window pointer-events-auto col-start-3 grid gap-2.5 p-3">
          <div
            id="phase"
            className="flex items-baseline justify-between px-1 font-display text-[17px] font-semibold text-foam [&_small]:font-sans [&_small]:text-[12px] [&_small]:font-normal [&_small]:text-mist"
          ></div>
          <div id="turnControls" className="grid gap-1">
            <button id="go" className="cmd cmd-lit h-12 w-full"></button>
            <button
              id="endEarly"
              hidden
              aria-keyshortcuts="Shift+Enter"
              className="hud-btn flex h-7 items-center justify-center gap-1.5 font-sans text-[11.5px] font-semibold tracking-[0.14em] text-mist uppercase hover:text-foam"
            >
              End turn
              <kbd className="kbd">Shift</kbd>
              <kbd className="kbd">↵</kbd>
            </button>
          </div>
        </div>
      </footer>
    </>
  );
}

/** Shown only after the match, while the final board is revealed. */
function RevealBar() {
  return (
    <>
      <section
        id="revealBar"
        hidden
        aria-label="Final board"
        className="hud-panel fixed top-3 left-1/2 z-30 grid w-[min(760px,calc(100vw-24px))] -translate-x-1/2 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-2.5 font-sans"
      >
        <div className="grid min-w-0 gap-1">
          <div className="flex items-center gap-2 text-[10.5px] font-semibold tracking-[.18em] whitespace-nowrap text-brass uppercase">
            <MapIcon aria-hidden className="static size-3.5 stroke-[2.2]" />
            Final board
            <span className="revealTurn">· Fog lifted</span>
            <span aria-hidden className="revealTurn h-px w-4 bg-brass/45" />
            <span id="revealTurn" className="revealTurn"></span>
          </div>
          <strong
            id="revealResult"
            className="truncate font-[family-name:var(--hud-serif)] text-[20px] leading-none font-normal text-foam"
          ></strong>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            id="revealFit"
            type="button"
            title="Show the whole map"
            aria-label="Whole map"
            className="hud-btn flex h-10 items-center gap-1.5 border border-solid border-rule px-3 text-[13px] text-foam hover:bg-deck"
          >
            <Expand aria-hidden className="static size-4" />
            <span className="revealLabel">Whole map</span>
          </button>
          <button
            id="revealBack"
            type="button"
            aria-keyshortcuts="Escape"
            className="flex h-10 items-center gap-1.5 bg-brass px-3.5 font-display text-[17px] font-semibold text-abyss hover:bg-brass-soft"
          >
            <ChevronLeft aria-hidden className="static size-4 stroke-[2.5]" />
            Results
            <kbd className="revealEsc rounded-[3px] border border-solid border-abyss/30 px-1 font-sans text-[10px] font-semibold">
              Esc
            </kbd>
          </button>
        </div>
        <ul className="revealKey col-span-2 m-0 flex list-none flex-wrap gap-x-4 gap-y-1 border-0 border-t border-solid border-rule p-0 pt-2">
          <li data-team="0">
            <i /> <span id="revealYours"></span>
          </li>
          <li data-team="1">
            <i /> <span id="revealRival"></span>
          </li>
          <li data-team="-1">
            <i /> <span id="revealNeutral"></span>
          </li>
          <li className="revealHint">Select a port or ship for details</li>
        </ul>
      </section>
      <aside
        id="revealInspect"
        hidden
        aria-live="polite"
        className="hud-panel fixed bottom-3 left-1/2 z-30 flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 flex-wrap items-baseline gap-x-3 gap-y-2 py-2.5 pr-4 pl-3 font-sans"
      ></aside>
    </>
  );
}

function ResultsDialog() {
  return (
    <>
      <dialog>
        <h1></h1>
        <p></p>
        <button id="replay">Play again</button>
      </dialog>
    </>
  );
}

export function GameHud({
  format,
  trials,
  onSheet,
}: Ruleset & { onSheet?: (controller: SheetController | null) => void }) {
  const touch = matchMedia("(pointer: coarse)").matches;
  return (
    <>
      <MapLayers />
      <Scoreboard format={format} />
      <GameMenu />
      <Briefing format={format} trials={trials} />
      <Rules format={format} trials={trials} />
      <MapControls touch={touch} />
      <CommandDock touch={touch} {...(onSheet ? { onSheet } : {})} />
      <ResultsDialog />
      <RevealBar />
    </>
  );
}
