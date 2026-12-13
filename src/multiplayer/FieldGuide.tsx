import type { ReactNode } from "react";
import { payout } from "../game/domination";
import { roles } from "../game/fleet";
import {
  unlockLevel,
  buildQuote,
  captureSeconds,
  startingHP,
} from "../game/isles";
import { aircraftHP } from "../game/air";
import { missions } from "../game/missions";
import { reserveSeconds } from "../game/supply";

const mode = missions.domination;

// domination.ts: a turn is 10 seconds of game time (Math.floor(g.time / 10)),
// and holding the enemy capital wins at 30 seconds of occupation.
const turnSeconds = 10;
const capitalTurns = 30 / turnSeconds;
const reserveTurns = reserveSeconds / turnSeconds;
const captureTurns = captureSeconds / turnSeconds;
// isles.ts captureDuration: walls stretch a capture to 30 seconds.
const walledTurns = 30 / turnSeconds;

const scoring = [2, 3, 4, 5].map((stars) => ({ stars, vp: payout(stars) }));
const topPayout = Math.max(...scoring.map((row) => row.vp));

const aircraftRoles = {
  fighter: "Scout, strike or intercept enemy aircraft",
  interceptor: "Defend your airspace or escort a strike wing",
  bomber: "Launch long-range strikes from city airfields",
  awacs: "Deploy on patrol to reveal distant hexes",
};

const units = (
  [
    ["supply", "Supply ship · trials"],
    ["landing", "Amphibious assault · trials"],
    ["frigate", "Frigate · trials"],
    ["destroyer", "Destroyer"],
    ["armor", "Tank"],
    ["cruiser", "Cruiser"],
    ["submarine", "Submarine"],
    ["carrier", "Carrier"],
    ["battleship", "Battleship · trials"],
    ["fighter", "Multirole fighter"],
    ["awacs", "AWACS"],
    ["interceptor", "Interceptor · trials"],
    ["bomber", "Stealth bomber · trials"],
  ] as const
).map(([kind, name]) => {
  const level = unlockLevel(kind);
  const aircraft =
    kind === "fighter" ||
    kind === "awacs" ||
    kind === "interceptor" ||
    kind === "bomber";
  return {
    kind,
    name,
    role: aircraft ? aircraftRoles[kind] : roles[kind],
    level,
    cost: buildQuote(
      {
        level,
        buildings:
          kind === "bomber"
            ? ["aviation"]
            : kind === "battleship"
              ? ["shipyard"]
              : [],
      },
      kind,
      true,
    ).paid,
    hp: aircraft ? aircraftHP : startingHP(kind, true),
  };
});

const steps: ReadonlyArray<{ title: string; body: ReactNode }> = [
  {
    title: "Give orders, then end the turn",
    body: "Select a unit, then click a destination or target. Enter cycles through ready orders. In multiplayer, both sides submit before the turn plays out.",
  },
  {
    title: "Capture star cities",
    body: `In Fleet trials, combine frigates, destroyers and landed tanks. Damage walls and cut supply to weaken a port. Standard games take ${captureTurns} uncontested turns, or ${walledTurns} against walls.`,
  },
  {
    title: "Keep the lanes open",
    body: `If every route home is blocked, a port normally has ${reserveTurns} turn${reserveTurns === 1 ? "" : "s"} of reserves before income and scoring stop. Depots buy more time.`,
  },
  {
    title: "Grow your ports",
    body: "Spend credits on upgrades, buildings and new ships. Higher-level ports unlock cruisers, submarines and carriers.",
  },
];

function Heading({ children }: { children: ReactNode }) {
  return (
    <h3 className="m-0 font-display text-[22px] leading-none font-semibold text-foam">
      {children}
    </h3>
  );
}

function HowToPlay() {
  return (
    <div className="grid content-start gap-4">
      <Heading>How to play</Heading>
      <ol className="m-0 grid list-none gap-3.5 p-0">
        {steps.map((step, i) => (
          <li key={step.title} className="grid grid-cols-[24px_1fr] gap-x-3">
            <span
              aria-hidden="true"
              className="grid size-6 place-items-center rounded-full border border-rule-strong font-display text-[14px] font-semibold text-mist"
            >
              {i + 1}
            </span>
            <span className="grid gap-1">
              <span className="font-display text-[18px] leading-6 font-semibold text-foam">
                {step.title}
              </span>
              <span className="text-[13.5px] leading-relaxed text-mist text-pretty">
                {step.body}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Scoring() {
  return (
    <div className="grid content-start gap-4">
      <Heading>Scoring</Heading>
      <p className="text-[13.5px] leading-relaxed text-mist text-pretty">
        Each turn, supplied star cities pay victory points. One star alone
        scores nothing.
      </p>
      <table className="w-full border-collapse text-[14px]">
        <caption className="sr-only">Victory points per turn</caption>
        <thead>
          <tr className="text-[12px] text-haze">
            <th
              scope="col"
              className="pb-1.5 text-left font-normal whitespace-nowrap"
            >
              Supplied stars
            </th>
            <th scope="col" className="pb-1.5 text-right font-normal">
              VP per turn
            </th>
          </tr>
        </thead>
        <tbody>
          {scoring.map((row) => (
            <tr key={row.stars} className="border-t border-rule">
              <th
                scope="row"
                className="w-[64px] py-1.5 text-left font-display text-[17px] font-semibold text-brass"
              >
                {row.stars}★
              </th>
              <td className="py-1.5">
                <span className="flex items-center justify-end gap-3">
                  <span
                    aria-hidden="true"
                    className="h-1.5 flex-1 overflow-hidden rounded-full bg-deck"
                  >
                    <span
                      className="block h-full rounded-full bg-brass/70"
                      style={{ width: `${(row.vp / topPayout) * 100}%` }}
                    />
                  </span>
                  <span className="w-6 text-right font-display text-[17px] font-semibold text-foam tabular-nums">
                    {row.vp}
                  </span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="grid gap-2 rounded-md border border-rule bg-abyss/50 px-3.5 py-3">
        <span className="text-[12px] text-haze">Win by either</span>
        <span className="flex items-baseline gap-2.5 text-[14px] text-foam">
          <span aria-hidden="true" className="text-brass">
            ★
          </span>
          {mode.goal}
        </span>
        <span className="flex items-baseline gap-2.5 text-[14px] text-foam">
          <span aria-hidden="true" className="text-coral">
            ♛
          </span>
          Hold the enemy capital for {capitalTurns} turns
        </span>
      </div>
    </div>
  );
}

function UnitRoles() {
  return (
    <div className="grid content-start gap-4">
      <Heading>Unit roles</Heading>
      <table className="w-full border-collapse text-[14px]">
        <caption className="sr-only">
          Units with their role, unlock level, cost and hit points
        </caption>
        <thead>
          <tr className="text-[12px] text-haze">
            <th scope="col" className="pb-1.5 text-left font-normal">
              Unit
            </th>
            <th scope="col" className="pb-1.5 pl-3 text-right font-normal">
              Port
            </th>
            <th scope="col" className="pb-1.5 pl-3 text-right font-normal">
              Cost
            </th>
            <th scope="col" className="pb-1.5 pl-3 text-right font-normal">
              HP
            </th>
          </tr>
        </thead>
        <tbody>
          {units.map((u) => (
            <tr key={u.kind} className="border-t border-rule align-top">
              <th scope="row" className="py-2 text-left font-normal">
                <span className="block font-display text-[17px] leading-5 font-semibold text-foam">
                  {u.name}
                </span>
                <span className="block text-[13px] leading-snug text-mist">
                  {u.role}
                </span>
              </th>
              <td className="py-2 pl-3 text-right whitespace-nowrap text-mist tabular-nums">
                Lv {u.level}
              </td>
              <td className="py-2 pl-3 text-right text-brass tabular-nums">
                {u.cost}
              </td>
              <td className="py-2 pl-3 text-right text-mist tabular-nums">
                {u.hp}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[12.5px] leading-normal text-haze">
        Prices include required upgrades. Battleships need a Shipyard and
        stealth bombers need Airfield works. Choose Custom game to enable Fleet
        trials. Without trials, destroyers have {startingHP("destroyer", false)}{" "}
        HP and trial units are unavailable.
      </p>
    </div>
  );
}

export function FieldGuide({ id }: { id: string }): ReactNode {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="mt-3 scroll-mt-3 rounded-xl border border-rule bg-hull p-5 sm:mt-6 sm:scroll-mt-6 sm:p-8 lg:px-12 lg:py-10"
    >
      <header className="flex items-center justify-between border-b border-rule pb-5">
        <div className="grid gap-2">
          <span className="text-[11.5px] font-medium tracking-[0.12em] text-brass uppercase">
            Field guide
          </span>
          <h2
            id={`${id}-title`}
            className="font-display text-[30px] leading-none font-semibold text-foam"
          >
            {mode.title}
          </h2>
        </div>
        <button
          type="button"
          className="cursor-pointer text-[13px] text-mist underline underline-offset-4 hover:text-foam"
          onClick={() => document.getElementById("lobby")?.scrollIntoView()}
        >
          Back to menu ↑
        </button>
      </header>
      <div className="grid gap-x-10 gap-y-8 pt-6 md:grid-cols-2 xl:grid-cols-[1.15fr_0.85fr_1.2fr]">
        <HowToPlay />
        <Scoring />
        <div className="md:col-span-2 xl:col-span-1">
          <UnitRoles />
        </div>
      </div>
    </section>
  );
}
