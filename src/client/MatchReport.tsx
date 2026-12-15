import { useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { Map as MapIcon } from "lucide-react";
import type { Totals, TurnSample } from "../game/history";
import { noteRoute } from "./analytics/capture";

const allMetrics = [
  [
    "points",
    "Victory points",
    "Supplied star cities earn points at the end of each turn.",
  ],
  [
    "kills",
    "Units killed",
    "Enemy ships, mobile AA units and aircraft destroyed in combat.",
  ],
  [
    "losses",
    "Units lost",
    "All losses, including aircraft stranded when a base fell.",
  ],
  [
    "income",
    "Gold per turn",
    "Income from cities, industry and trade at this turn.",
  ],
  ["gold", "Treasury", "Gold on hand after purchases and income."],
  [
    "cities",
    "Cities",
    "All cities held, including the capital and star cities.",
  ],
  [
    "stars",
    "Star cities",
    "Star cities held, including those cut off from supply.",
  ],
  [
    "supplied",
    "Supplied stars",
    "Only these stars count toward victory points.",
  ],
  [
    "ships",
    "Ships",
    "Active naval units, including submarines. Embarked mobile AA units are excluded.",
  ],
  [
    "aircraft",
    "Aircraft",
    "Fighters and AWACS, including those on deck and under repair.",
  ],
] as const satisfies readonly (readonly [keyof Totals, string, string])[];

type Props = {
  turns: TurnSample[];
  names: readonly string[];
  result: string;
  reason: string;
  menu: string;
  multiplayer: boolean;
  elapsed: number;
  mode: string;
  survived?: string;
  /** Opens the fog-free final board. Omitted when it cannot be revealed. */
  onReveal?: () => void;
};

const colors = ["#8cc4ff", "#ff9078"];
const fmt = new Intl.NumberFormat("en-US");
const format = (n: number) => fmt.format(n);

type Highlight = {
  index: number;
  metric: keyof Totals;
  title: string;
};

function highlights(
  turns: TurnSample[],
  names: readonly string[],
): Highlight[] {
  const first = turns.findIndex((s) =>
    s.sides.some((team) => team.supplied > 0),
  );
  const losses = turns.map(({ sides }, i) =>
    i === 0
      ? 0
      : sides.reduce(
          (total, side, t) =>
            total + side.losses - turns[i - 1].sides[t].losses,
          0,
        ),
  );
  const peak = losses.reduce((best, n, i) => (n > losses[best] ? i : best), 0);
  const events: Highlight[] = [];
  if (first >= 0) {
    const sides = turns[first].sides;
    const who = sides.every((s) => s.supplied > 0)
      ? "Both sides"
      : names[sides[0].supplied ? 0 : 1];
    events.push({
      index: first,
      metric: "supplied",
      title: who + " · First supplied ★",
    });
  }
  if (peak > 0) {
    events.push({
      index: peak,
      metric: "losses",
      title:
        format(losses[peak]) +
        (losses[peak] === 1 ? " unit lost" : " units lost") +
        " in one turn",
    });
  }
  return events.sort((a, b) => a.index - b.index);
}

function focusReport(node: HTMLDivElement | null) {
  node?.focus({ preventScroll: true });
}

/** One line on how the match was decided, in the players' names. */
export function verdict(result: string, reason: string, names: readonly string[]) {
  if (!reason.startsWith("Domination")) return reason;
  if (result === "Draw") return "Both fleets reached 100 VP together.";
  const winner = result === "Victory" ? names[0] : names[1];
  return winner === "You"
    ? "You reached 100 VP first."
    : winner + " reached 100 VP first.";
}

export function matchDuration(ms: number) {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return (hours ? hours + "h " : "") + minutes + "m " + (seconds % 60) + "s";
}

function Report({
  turns,
  names,
  result,
  reason,
  menu,
  multiplayer,
  elapsed,
  mode,
  survived,
  onReveal,
}: Props) {
  const last = turns.length - 1;
  const final = turns[last];
  const survival = survived !== undefined;
  const campaign = survival || mode === "Expedition" || mode === "Annihilation";
  const metrics = campaign ? allMetrics.filter(([key]) => key !== "points" && ((!survival && mode !== "Annihilation") || (key !== "stars" && key !== "supplied"))) : allMetrics;
  const [metric, setMetric] = useState<keyof Totals>(campaign ? "kills" : "points");
  const [index, setIndex] = useState(last);
  const sample = turns[index];
  const [, label, description] = metrics.find(([key]) => key === metric)!;
  const peak = turns.reduce(
    (max, s) => Math.max(max, s.sides[0][metric], s.sides[1][metric]),
    1,
  );
  const magnitude = 10 ** Math.floor(Math.log10(peak));
  const step = Math.max(
    1,
    [0.2, 0.25, 0.5, 1, 2, 5]
      .map((f) => f * magnitude)
      .find((n) => n * 5 >= peak)!,
  );
  const interval = Math.ceil(step);
  const rows = Math.max(2, Math.ceil(peak / interval));
  const max = Math.max(2, Math.min(rows * interval, Math.ceil(peak * 1.05)));
  const gridCount = Math.floor(max / interval) + 1;
  const x = (i: number) => (last ? (i / last) * 100 : 0);
  const y = (n: number) => 100 - (n / max) * 100;
  const spacing =
    [1, 2, 5, 10, 20, 50, 100].find((n) => n * 5 >= last) ??
    Math.ceil(last / 5);
  const ticks = turns.flatMap(({ turn }, i) =>
    i === 0 ||
    i === last ||
    (turn % spacing === 0 && last - i >= Math.max(spacing / 2, last / 10))
      ? [i]
      : [],
  );
  const events = useMemo(() => highlights(turns, names), [turns, names])
    .filter((event) => metrics.some(([key]) => key === event.metric));
  const winner = result === "Victory" ? 0 : result === "Defeat" ? 1 : -1;
  const time = index === 0 ? "Start" : "Turn " + sample.turn;
  const path = (side: number) =>
    turns.map((s, i) => x(i) + "," + y(s.sides[side][metric])).join(" ");
  const read = (node: HTMLElement, clientX: number) => {
    const rect = node.getBoundingClientRect();
    setIndex(
      Math.max(
        0,
        Math.min(last, Math.round((last * (clientX - rect.left)) / rect.width)),
      ),
    );
  };
  return (
    <div
      tabIndex={-1}
      ref={focusReport}
      className="bg-hull text-left font-sans text-foam tabular-nums outline-none"
      onKeyDown={(e) => {
        if (e.target instanceof HTMLSelectElement) return;
        if (e.key === "ArrowRight") setIndex(Math.min(last, index + 1));
        else if (e.key === "ArrowLeft") setIndex(Math.max(0, index - 1));
        else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          const current = metrics.findIndex(([key]) => key === metric);
          const delta = e.key === "ArrowDown" ? 1 : -1;
          setMetric(
            metrics[(current + delta + metrics.length) % metrics.length][0],
          );
        } else if (e.key === "Home") setIndex(0);
        else if (e.key === "End") setIndex(last);
        else if (e.key.toLowerCase() === "m" && onReveal && !e.repeat)
          onReveal();
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div
        className="report-masthead grid gap-x-8 gap-y-5 px-5 pt-5 pb-5 sm:px-8 sm:pt-7 md:grid-cols-[minmax(0,1fr)_auto] md:items-end"
        data-result={result.toLowerCase()}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-semibold uppercase tracking-[.18em] text-brass">
            <span>{mode}</span>
            <span aria-hidden="true" className="h-px w-5 bg-brass/50" />
            <span>Turn {final.turn}</span>
            <span data-duration="" className="whitespace-nowrap tabular-nums text-foam">{survival ? "Session" : "Time"} {matchDuration(elapsed)}</span>
          </div>
          <h1 className="mt-3.5 text-[58px] leading-[.92] sm:mt-4 sm:text-[84px]">
            {survived ?? result}
          </h1>
          <p className="report-verdict mt-2 mb-0 max-w-[34ch] text-[17px] leading-snug text-foam/85">
            {survival ? "Time held before your capital fell." : verdict(result, reason, names)}
          </p>
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-3 text-center sm:gap-5">
          {final.sides.map((s, t) => (
            <div
              key={t}
              className={
                t ? "col-start-3 row-start-1" : "col-start-1 row-start-1"
              }
              style={{ color: colors[t] }}
            >
              <div
                className="max-w-32 truncate text-xs font-semibold"
                title={names[t]}
              >
                {names[t]}
                {t === 0 && multiplayer ? " (you)" : ""}
              </div>
              <div
                className="font-display text-4xl font-bold leading-none sm:text-[60px]"
                style={{ opacity: winner >= 0 && winner !== t ? 0.68 : 1 }}
              >
                {format(campaign ? s.kills : s.points)}
              </div>
            </div>
          ))}
          <div className="col-start-2 row-start-1 pb-2 text-xs font-semibold tracking-wider text-mist sm:pb-4">
            {campaign ? "Kills" : "VP"}
          </div>
        </div>
      </div>
      <div className="grid md:grid-cols-[280px_minmax(0,1fr)]">
        <div className="order-2 grid grid-cols-1 content-start gap-0.5 bg-abyss/60 p-3 md:order-1">
          <div className="grid grid-cols-[1fr_62px_62px] px-3 py-2 text-right text-[11px] font-semibold text-mist">
            <div className="text-left uppercase tracking-wider">
              {index === last ? "Final" : time}
            </div>
            {names.map((name, i) => (
              <div
                key={i}
                className="truncate pl-2"
                title={name}
                style={{ color: colors[i] }}
              >
                {name}
              </div>
            ))}
          </div>
          {metrics.map(([key, title]) => (
            <button
              key={key}
              type="button"
              data-stat={key}
              aria-pressed={key === metric}
              onClick={() => setMetric(key)}
              className="hud-btn grid h-9 grid-cols-[1fr_62px_62px] items-center rounded-[4px]! px-3! text-right text-[13px]! hover:bg-deck! aria-pressed:bg-deck! aria-pressed:shadow-[inset_3px_0_#ffd27a]"
            >
              <div
                className={
                  key === metric ? "text-left text-brass" : "text-left"
                }
              >
                {title}
              </div>
              <div className="text-ally">{format(sample.sides[0][key])}</div>
              <div className="text-coral">{format(sample.sides[1][key])}</div>
            </button>
          ))}
        </div>
        <div className="order-1 min-w-0 px-5 py-5 md:order-2 md:px-8">
          <div className="flex items-center justify-between gap-2">
            <h2 className="m-0 hidden font-display text-3xl font-semibold md:block">
              {label}
            </h2>
            <select
              aria-label="Chart metric"
              className="min-w-0 rounded-md border-rule-strong bg-deck px-2 py-1 font-display text-xl text-foam md:hidden"
              value={metric}
              onChange={(event) => {
                const entry = metrics.find(
                  ([key]) => key === event.target.value,
                );
                if (entry) setMetric(entry[0]);
              }}
            >
              {metrics.map(([key, title]) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
            </select>
            <div className="text-xs text-brass">{time}</div>
          </div>
          <p className="mt-1 mb-4 text-xs leading-relaxed text-mist">
            {description}
          </p>
          <div className="flex gap-6 text-sm">
            {sample.sides.map((s, t) => (
              <div
                key={t}
                className="flex min-w-0 items-center gap-2"
                style={{ color: colors[t] }}
              >
                <div
                  className="w-5 shrink-0 border-t-2"
                  style={{ borderTopStyle: t ? "dashed" : "solid" }}
                />
                <div className="truncate">{names[t]}</div>
                <strong data-value={t}>{format(s[metric])}</strong>
              </div>
            ))}
          </div>
          <div
            className="relative mt-7 mr-3 mb-8 ml-11 h-[clamp(140px,24dvh,192px)] md:h-[clamp(160px,27dvh,236px)] cursor-crosshair touch-none select-none"
            role="slider"
            aria-label={label + " by turn"}
            aria-valuemin={0}
            aria-valuemax={last}
            aria-valuenow={index}
            aria-valuetext={
              time +
              ", " +
              sample.sides.map((s, i) => names[i] + " " + s[metric]).join(", ")
            }
            tabIndex={0}
            onPointerMove={(e) => read(e.currentTarget, e.clientX)}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              read(e.currentTarget, e.clientX);
            }}
          >
            {Array.from({ length: gridCount }, (_, r) => (
              <div
                key={r}
                className="absolute w-full border-0 border-t border-dashed border-rule-strong/50"
                style={{ top: y(r * interval) + "%" }}
              >
                <div className="absolute right-full mr-2 -translate-y-1/2 text-[11px] text-mist">
                  {format(r * interval)}
                </div>
              </div>
            ))}
            {ticks.map((tick) => {
              return (
                <div
                  key={tick}
                  className="absolute top-full mt-2 -translate-x-1/2 text-[11px] text-mist"
                  style={{ left: x(tick) + "%" }}
                >
                  {tick ? turns[tick].turn : "Start"}
                </div>
              );
            })}
            <svg
              aria-hidden="true"
              width="100%"
              height="100%"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              overflow="visible"
            >
              {winner >= 0 && (
                <>
                  <defs>
                    <linearGradient id="scoreWash" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor={colors[winner]}
                        stopOpacity=".26"
                      />
                      <stop
                        offset="100%"
                        stopColor={colors[winner]}
                        stopOpacity=".02"
                      />
                    </linearGradient>
                  </defs>
                  <polygon
                    points={"0,100 " + path(winner) + " 100,100"}
                    fill="url(#scoreWash)"
                  />
                </>
              )}
              {colors.map((color, t) => (
                <polyline
                  key={t}
                  points={path(t)}
                  fill="none"
                  stroke={color}
                  strokeWidth={t ? 2.5 : 3}
                  strokeDasharray={t ? "7 5" : undefined}
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>
            <div
              className="absolute inset-y-0 w-px bg-brass/60"
              style={{ left: x(index) + "%" }}
            >
              {sample.sides.map((s, t) => (
                <div
                  key={t}
                  className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-solid border-hull"
                  style={{
                    top: y(s[metric]) + "%",
                    background: colors[t],
                    width: t ? 9 : 14,
                    height: t ? 9 : 14,
                  }}
                />
              ))}
            </div>
          </div>
          <div className="text-center text-[11px] text-mist">Turn</div>
          {events.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {events.map((event) => (
                <button
                  key={event.metric}
                  type="button"
                  className="hud-btn flex min-w-0 items-center gap-2 rounded-[4px]! bg-deck! px-3! py-2! text-xs! hover:bg-deck-hover!"
                  onClick={() => {
                    setMetric(event.metric);
                    setIndex(event.index);
                  }}
                >
                  <div className="shrink-0 font-semibold text-brass">
                    T{turns[event.index].turn}
                  </div>
                  <div className="truncate">{event.title}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="report-actions sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-x-5 gap-y-3 border-0 border-t border-solid border-rule bg-hull px-4 py-3 sm:px-7">
        <div className="mr-auto hidden text-xs text-mist lg:block">
          ← → Compare turns　 ↑ ↓ Change metric
          {onReveal ? "　 M Reveal map" : ""}
        </div>
        {onReveal && (
          <button
            type="button"
            data-reveal=""
            aria-keyshortcuts="M"
            onClick={onReveal}
            className="reveal-cta group flex h-[52px] min-w-0 flex-[1_1_100%] items-center gap-3 border border-solid border-brass/55! bg-brass/10! py-1! pr-4! pl-1! text-left hover:bg-brass/20! focus-visible:outline-2 focus-visible:outline-brass sm:flex-none"
          >
              <MapIcon aria-hidden="true" className="static mx-2 size-5 text-brass" />
            <span className="grid min-w-0 gap-0.5 leading-none">
              <span className="font-display text-[21px] font-semibold text-brass">
                Reveal map
              </span>
              <span className="truncate text-[11.5px] text-mist">
                Every fleet and port · No fog
              </span>
            </span>
          </button>
        )}
        <div className="flex items-center gap-5">
          {!multiplayer && (
            <a
              className="text-sm text-foam no-underline hover:underline"
              href={menu}
            >
              Main menu
            </a>
          )}
          <button
            id="replay"
            type="button"
            className="rounded-[4px]! bg-brass! text-abyss! px-5! py-2! font-display! text-xl! font-semibold!"
            onClick={() => {
              if (multiplayer) return location.assign(menu);
              noteRoute("rematch");
              location.reload();
            }}
          >
            {multiplayer ? "Back to menu" : "Play again"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function showReport(dialog: HTMLDialogElement, props: Props) {
  dialog.className =
    "w-[min(1000px,96vw)] max-w-none max-h-[94dvh] overflow-auto p-0! border-rule-strong! bg-hull! shadow-2xl outline-none backdrop:bg-abyss/95! backdrop:backdrop-blur-sm";
  dialog.setAttribute("aria-label", "Match results");
  dialog.oncancel = (e) => e.preventDefault();
  createRoot(dialog).render(<Report {...props} />);
  dialog.showModal();
}
