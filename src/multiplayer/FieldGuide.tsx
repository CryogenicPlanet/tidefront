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
import { guideArt } from "./TitleArt";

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
    <h3 className="m-0 border-t-[3px] border-ink pt-3 font-display text-[26px] leading-none font-bold tracking-[0.04em] uppercase text-ink">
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
              className="grid size-6 place-items-center bg-ink font-display text-[14px] font-semibold text-ivory"
            >
              {i + 1}
            </span>
            <span className="grid gap-1">
              <span className="font-display text-[18px] leading-6 font-semibold text-ink">
                {step.title}
              </span>
              <span className="text-[13.5px] leading-relaxed text-ink/75 text-pretty">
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
      <p className="text-[13.5px] leading-relaxed text-ink/75 text-pretty">
        Each turn, supplied star cities pay victory points. One star alone
        scores nothing.
      </p>
      <table className="w-full border-collapse text-[14px]">
        <caption className="sr-only">Victory points per turn</caption>
        <thead>
          <tr className="text-[12px] text-ink/60">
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
            <tr key={row.stars} className="border-t border-ink/15">
              <th
                scope="row"
                className="w-[64px] py-1.5 text-left font-display text-[17px] font-semibold text-ink"
              >
                {row.stars}★
              </th>
              <td className="py-1.5">
                <span className="flex items-center justify-end gap-3">
                  <span
                    aria-hidden="true"
                    className="h-2 flex-1 overflow-hidden bg-ink/10"
                  >
                    <span
                      className="block h-full bg-vermilion"
                      style={{ width: `${(row.vp / topPayout) * 100}%` }}
                    />
                  </span>
                  <span className="w-6 text-right font-display text-[17px] font-semibold text-ink tabular-nums">
                    {row.vp}
                  </span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="grid gap-2 border border-ink/15 bg-ink/[0.05] px-3.5 py-3">
        <span className="text-[12px] text-ink/60">Win by either</span>
        <span className="flex items-baseline gap-2.5 text-[14px] text-ink">
          <span aria-hidden="true" className="text-ink">
            ★
          </span>
          {mode.goal}
        </span>
        <span className="flex items-baseline gap-2.5 text-[14px] text-ink">
          <span aria-hidden="true" className="text-vermilion">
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
          <tr className="text-[12px] text-ink/60">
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
            <tr key={u.kind} className="border-t border-ink/15 align-top">
              <th scope="row" className="py-2 text-left font-normal">
                <span className="block font-display text-[17px] leading-5 font-semibold text-ink">
                  {u.name}
                </span>
                <span className="block text-[13px] leading-snug text-ink/75">
                  {u.role}
                </span>
              </th>
              <td className="py-2 pl-3 text-right whitespace-nowrap text-ink/75 tabular-nums">
                Lv {u.level}
              </td>
              <td className="py-2 pl-3 text-right text-ink tabular-nums">
                {u.cost}
              </td>
              <td className="py-2 pl-3 text-right text-ink/75 tabular-nums">
                {u.hp}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[12.5px] leading-normal text-ink/60">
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
      className="scroll-mt-0 bg-ivory text-ink"
    >
      <div className="relative h-[clamp(260px,52svh,560px)] w-full overflow-hidden bg-ink">
        <img
          src={guideArt}
          width={1456}
          height={816}
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          className="absolute inset-0 block size-full object-cover object-[50%_58%]"
        />
        <span
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-ink/85 via-ink/10 to-transparent"
        />
        <header className="absolute inset-x-0 bottom-0 mx-auto flex max-w-[1360px] flex-wrap items-end justify-between gap-6 px-5 pb-8 sm:px-8 lg:px-12">
          <div className="grid gap-3">
            <span className="flex items-center gap-2.5 font-display text-[14px] font-semibold tracking-[0.2em] text-ivory uppercase">
              <span aria-hidden="true" className="size-2.5 bg-vermilion" />
              Field guide
            </span>
            <h2
              id={`${id}-title`}
              className="font-display text-[min(12vw,76px)] leading-[0.88] font-bold tracking-[0.005em] text-ivory uppercase [text-shadow:0_2px_24px_#0d2230]"
            >
              {mode.title}
            </h2>
          </div>
          <button
            type="button"
            className="cursor-pointer bg-ink px-3 py-2 font-display text-[14px] font-semibold tracking-[0.14em] text-ivory uppercase transition-colors hover:bg-vermilion hover:text-ink"
            onClick={() => document.getElementById("lobby")?.scrollIntoView()}
          >
            Back to menu ↑
          </button>
        </header>
        <span
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-[3px] bg-vermilion"
        />
      </div>
      <div className="mx-auto max-w-[1360px] px-5 py-10 sm:px-8 lg:px-12 lg:py-14">
        <div className="grid gap-x-12 gap-y-10 md:grid-cols-2 xl:grid-cols-[1.15fr_0.85fr_1.2fr]">
          <HowToPlay />
          <Scoring />
          <div className="md:col-span-2 xl:col-span-1">
            <UnitRoles />
          </div>
        </div>
      </div>
    </section>
  );
}
