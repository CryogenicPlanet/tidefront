import { glossary } from "./glossary";
import type { ReactNode } from "react";
import { payout } from "../game/domination";
import { roles } from "../game/fleet";
import { unlockLevel, buildQuote } from "../game/isles";
import {
  aircraft,
  droneSpec,
  surfaceUnits,
  unitMaxHP,
  type AirKind,
  type PlayableKind,
  type SurfaceKind,
} from "../game/unit-spec";
import { formats } from "../game/experiments";
import { missions } from "../game/missions";
import { shots } from "./GameArt";

const mode = missions.domination;
const betaModes = [
  "crown",
  "trade",
  "expedition",
  "annihilation",
  "survival",
] as const;

// domination.ts: a turn is 10 seconds of game time (Math.floor(g.time / 10)),
// and holding the enemy capital wins at 30 seconds of occupation.
const turnSeconds = 10;
const capitalTurns = 30 / turnSeconds;

const scoring = [2, 3, 4, 5].map((stars) => ({ stars, vp: payout(stars) }));
const topPayout = Math.max(...scoring.map((row) => row.vp));

const unitRoleDescriptions: Record<PlayableKind, string> = {
  ...roles,
  multirole: "Scout, strike or intercept enemy aircraft",
  interceptor: "Defend your airspace or escort a strike wing",
  bomber: "Launch long-range strikes from city airfields",
  awacs: "Deploy on patrol to reveal distant hexes",
  drone:
    "Spot submarines, drop sonobuoys and launch torpedoes from ships or runways",
};

const unitOrder = [
  "supply",
  "landing",
  "frigate",
  "destroyer",
  "armor",
  "cruiser",
  "submarine",
  "carrier",
  "battleship",
  "multirole",
  "awacs",
  "interceptor",
  "bomber",
  "drone",
] as const satisfies readonly PlayableKind[];

type AssertNever<T extends never> = T;
export type AllGuideUnitsListed = AssertNever<
  Exclude<PlayableKind, (typeof unitOrder)[number]>
>;

const units = unitOrder.map((kind) => {
  if (kind === "drone") {
    return {
      kind,
      name: droneSpec.label,
      role: unitRoleDescriptions.drone,
      level: droneSpec.unlockLevel,
      cost: droneSpec.cost.contest,
      hp: unitMaxHP("drone", true),
    };
  }
  if (kind in surfaceUnits) {
    const surface = kind as SurfaceKind;
    const level = unlockLevel(surface);
    return {
      kind: surface,
      name: surfaceUnits[surface].label,
      role: unitRoleDescriptions[surface],
      level,
      cost: buildQuote(
        { level, buildings: surface === "battleship" ? ["shipyard"] : [] },
        surface,
        true,
      ).paid,
      hp: unitMaxHP(surface, true),
    };
  }
  const air = kind as AirKind;
  const spec = aircraft[air];
  const level = unlockLevel(spec.jobKind);
  return {
    kind: spec.jobKind,
    name: spec.label,
    role: unitRoleDescriptions[air],
    level,
    cost: buildQuote(
      { level, buildings: air === "bomber" ? ["aviation"] : [] },
      spec.jobKind,
      true,
    ).paid,
    hp: unitMaxHP(air, true),
  };
});

const steps: ReadonlyArray<{ title: string; body: ReactNode }> = [
  {
    title: "Give orders, then end the turn",
    body: "Select a unit, then click a destination or target. Enter cycles through ready orders. In multiplayer, both sides submit before the turn plays out.",
  },
  {
    title: "Capture star cities",
    body: "Combine destroyers, frigates and landed mobile AA units to take a port. Damage its walls and cut its supply to weaken it first.",
  },
  {
    title: "Keep the lanes open",
    body: "A port cut off from your network stops scoring after two full turns of isolation. Depots buy more time.",
  },
  {
    title: "Grow your ports",
    body: "Spend credits on upgrades, buildings and new ships. Higher-level ports unlock cruisers, submarines and carriers.",
  },
];

function Heading({ children }: { children: ReactNode }) {
  return (
    <h3 className="m-0 border-t border-parch/15 pt-4 font-serif text-[28px] leading-none font-normal tracking-[-0.01em] text-parch">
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
              className="font-serif text-[19px] leading-6 text-star tabular-nums"
            >
              {i + 1}
            </span>
            <span className="grid gap-1">
              <span className="text-[15.5px] leading-6 font-medium text-parch">
                {step.title}
              </span>
              <span className="text-[13.5px] leading-relaxed text-parch/70 text-pretty">
                {step.body}
              </span>
            </span>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="w-fit cursor-pointer text-sm text-star underline underline-offset-4"
        aria-controls="glossary"
        onClick={() => document.getElementById("glossary")?.focus()}
      >
        Browse the glossary ↓
      </button>
    </div>
  );
}

function Scoring() {
  return (
    <div className="grid content-start gap-4">
      <Heading>Scoring</Heading>
      <p className="text-[13.5px] leading-relaxed text-parch/70 text-pretty">
        Each turn, supplied star cities pay victory points. One star alone
        scores nothing.
      </p>
      <table className="w-full border-collapse text-[14px]">
        <caption className="sr-only">Victory points per turn</caption>
        <thead>
          <tr className="text-[12px] text-slate">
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
            <tr key={row.stars} className="border-t border-parch/10">
              <th
                scope="row"
                className="w-[64px] py-1.5 text-left font-serif text-[18px] text-parch"
              >
                {row.stars}★
              </th>
              <td className="py-1.5">
                <span className="flex items-center justify-end gap-3">
                  <span
                    aria-hidden="true"
                    className="h-1.5 flex-1 overflow-hidden rounded-full bg-parch/10"
                  >
                    <span
                      className="block h-full rounded-full bg-star"
                      style={{ width: `${(row.vp / topPayout) * 100}%` }}
                    />
                  </span>
                  <span className="w-6 text-right font-serif text-[18px] text-parch tabular-nums">
                    {row.vp}
                  </span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="grid gap-2 border border-parch/10 bg-sea-deep/60 rounded-md px-3.5 py-3">
        <span className="text-[12px] text-slate">Win by either</span>
        <span className="flex items-baseline gap-2.5 text-[14px] text-parch">
          <span aria-hidden="true" className="text-star">
            ★
          </span>
          {mode.goal}
        </span>
        <span className="flex items-baseline gap-2.5 text-[14px] text-parch">
          <span aria-hidden="true" className="text-ember">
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
          <tr className="text-[12px] text-slate">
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
            <tr key={u.kind} className="border-t border-parch/10 align-top">
              <th scope="row" className="py-2 text-left font-normal">
                <span className="block font-serif text-[18px] leading-6 text-parch">
                  {u.name}
                </span>
                <span className="block text-[13px] leading-snug text-parch/70">
                  {u.role}
                </span>
              </th>
              <td className="py-2 pl-3 text-right whitespace-nowrap text-parch/70 tabular-nums">
                Lv {u.level}
              </td>
              <td className="py-2 pl-3 text-right text-parch tabular-nums">
                {u.cost}
              </td>
              <td className="py-2 pl-3 text-right text-parch/70 tabular-nums">
                {u.hp}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[12.5px] leading-normal text-slate">
        Prices show the unit cost at its first eligible level, excluding
        building and upgrade costs. Battleships need a Shipyard and stealth
        bombers need Airfield works.
      </p>
      <p className="text-[12.5px] leading-normal text-slate">
        Select a cruiser, carrier or airfield and target a visible rival port.
        Hit walls to weaken air defense or crater the runway to ground aircraft.
        Larger ports, towers and Airfield works increase defense. A supplied,
        uncontested port restores 10 runway HP each turn without a hit. A closed
        runway reopens at 40 HP.
      </p>
      <p className="text-[12.5px] leading-normal text-slate">
        Air cover counts ready multirole fighters as one and interceptors as
        two. Twice the opposing score gives air superiority. Four points with no
        known opposition gives supremacy. Fog can hide more aircraft, and port
        defenses still fire.
      </p>
    </div>
  );
}

function Glossary() {
  return (
    <section
      id="glossary"
      aria-labelledby="glossary-title"
      tabIndex={-1}
      className="mt-14 grid scroll-mt-8 gap-8 border-t border-star/50 pt-8 outline-none lg:grid-cols-[1fr_2fr] lg:gap-16"
    >
      <div>
        <h3
          id="glossary-title"
          className="m-0 font-serif text-4xl font-light text-parch"
        >
          Glossary
        </h3>
        <p className="mt-3 max-w-sm text-sm leading-relaxed text-parch/70">
          Look up a unit, check how bonuses combine or work out why a port
          stopped scoring.
        </p>
        <a
          className="mt-4 inline-block text-sm text-star underline underline-offset-4"
          href="/llms.txt"
        >
          Plain text for AI agents ↗
        </a>
      </div>
      <div>
        {glossary.map(({ title, entries }) => (
          <details key={title} className="group border-b border-parch/15">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 font-serif text-2xl text-parch hover:text-star [&::-webkit-details-marker]:hidden">
              {title}
              <span
                aria-hidden="true"
                className="font-sans text-xl text-star group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <dl className="m-0 grid gap-6 pb-8">
              {entries.map(([term, text]) => (
                <div
                  key={term}
                  className="grid gap-1 sm:grid-cols-[1fr_2fr] sm:gap-6"
                >
                  <dt className="text-sm font-medium leading-6 text-star">
                    {term}
                  </dt>
                  <dd className="m-0 max-w-prose text-sm leading-6 text-parch/80">
                    {text}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        ))}
      </div>
    </section>
  );
}

export function FieldGuide({ id }: { id: string }): ReactNode {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-0 border-t border-parch/10 bg-sea-deep text-parch"
    >
      <div className="mx-auto grid max-w-[1440px] gap-6 px-2 pt-16 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4 px-3 sm:px-0">
          <h2
            id={`${id}-title`}
            className="m-0 font-display text-[clamp(40px,6vw,88px)] leading-[0.9] font-bold tracking-[0.01em] text-parch uppercase"
          >
            Game modes
          </h2>
          <button
            type="button"
            className="cmd h-9 [--cmd:var(--color-parch)]"
            onClick={() => document.getElementById("lobby")?.scrollIntoView()}
          >
            Back to menu
          </button>
        </div>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)]">
          <div className="relative h-[clamp(240px,44svh,480px)] overflow-hidden bg-sea">
            <img
              src={shots.strait.src}
              width={2400}
              height={1350}
              alt={shots.strait.alt}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 block size-full object-cover object-[50%_50%]"
            />
            <span
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-sea-deep/90 via-sea-deep/10 to-transparent"
            />
            <div className="absolute inset-x-0 bottom-0 grid gap-2 px-5 pb-7 sm:px-10">
              <p className="m-0 flex items-center gap-2.5 text-[12px] font-semibold tracking-[0.2em] text-star uppercase">
                <span aria-hidden="true" className="size-1.5 bg-star" />
                Live now
              </p>
              <h3 className="m-0 font-display text-[clamp(36px,5vw,68px)] leading-[0.9] font-bold text-parch uppercase [text-shadow:0_2px_24px_#07121a]">
                {mode.title}
              </h3>
              <p className="m-0 max-w-[48ch] text-[15px] leading-relaxed text-parch/80 [text-shadow:0_1px_14px_#07121a]">
                Reach 100 points or hold the enemy capital for three turns.
              </p>
            </div>
          </div>
          <div className="relative grid min-h-[200px] place-content-center overflow-hidden border border-parch/20 bg-sea p-8 text-center">
            <img
              src={shots.east.src}
              width={2400}
              height={1350}
              alt=""
              loading="lazy"
              decoding="async"
              className="absolute inset-0 block size-full object-cover opacity-25 blur-[2px] grayscale-[60%]"
            />
            <div className="relative grid gap-2">
              <p className="m-0 text-[12px] font-semibold tracking-[0.2em] text-shoal uppercase">
                Beta · Solo
              </p>
              <ul className="m-0 grid list-none gap-1.5 p-0 font-display text-[clamp(28px,2.6vw,40px)] leading-[0.95] font-bold text-parch uppercase">
                {betaModes.map((format) => (
                  <li key={format}>{formats[format].title}</li>
                ))}
              </ul>
              <p className="m-0 pt-1 text-[13.5px] leading-snug text-parch/75">
                Play solo, then open Advanced settings.
              </p>
            </div>
          </div>
        </div>
        <p className="m-0 px-3 text-[12px] font-semibold tracking-[0.2em] text-star uppercase sm:px-0">
          {mode.title} · Field guide
        </p>
      </div>
      <div className="mx-auto max-w-[1440px] px-5 py-12 sm:px-8 lg:px-10 lg:pb-24">
        <div className="grid gap-x-12 gap-y-10 md:grid-cols-2 xl:grid-cols-[1.15fr_0.85fr_1.2fr]">
          <HowToPlay />
          <Scoring />
          <div className="md:col-span-2 xl:col-span-1">
            <UnitRoles />
          </div>
        </div>
        <Glossary />
      </div>
    </section>
  );
}
