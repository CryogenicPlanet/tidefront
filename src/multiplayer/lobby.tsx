import { lessonURL, lessons } from "../game/tutorial";
import { completedLessons } from "../client/Tutorial";
import { connectRoom, seatKey, newToken, savedSeat } from "./connection";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";
import { Button } from "../components/ui/button";
import { Checkbox } from "../components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../components/ui/collapsible";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { defaults, portCounts, startingMap } from "../game/archipelago-map";
import { formats, type Format } from "../game/experiments";
import type { Reply } from "./duel";
import { FieldGuide } from "./FieldGuide";
import { GameShot, fleetShots, turnShots, type Shot } from "./GameArt";

type FirstState = Extract<Reply, { type: "state" }>;
type LobbyProps = {
  code: string;
  onStart: (socket: WebSocket, firstState: FirstState) => void;
  failure?: string;
};

type Stage =
  | { kind: "home" }
  | { kind: "local" }
  | { kind: "setup" }
  | { kind: "connecting" }
  | { kind: "waiting"; invite: string }
  | { kind: "failed"; message: string };

const nameKey = "tidefront.playerName";

function storedName(): string {
  try {
    return localStorage.getItem(nameKey) ?? "";
  } catch {
    return "";
  }
}

const randomSeed = () => String(1 + Math.floor(Math.random() * 2147483646));

function mapParams(form: HTMLFormElement) {
  const fields = new FormData(form);
  const params = new URLSearchParams();
  for (const key of ["size", "ports", "sea", "variation", "islets", "rough"]) {
    params.set(key, String(fields.get(key) ?? "0"));
  }
  return params;
}

// Lobby treatments layered over the shadcn components. Newsreader carries
// titles, Inter carries everything you read or press. Sentence case only.
const ui = {
  label: "text-[13px] font-medium text-slate",
  field:
    "h-10 rounded-md border-parch/15 bg-sea-deep/70 text-parch text-[14px] md:text-[14px] dark:bg-sea-deep/70 hover:border-parch/30 transition-colors",
  primary: "cmd cmd-lit h-12 w-full",
  quiet: "cmd h-10",
  link: "text-[14px] text-parch/70 underline decoration-parch/25 underline-offset-4 transition-colors hover:text-parch hover:decoration-star",
  notice: "text-[14px] leading-normal text-shoal",
  title: "font-serif font-normal tracking-[-0.01em] text-parch",
};

type Option = { readonly value: string; readonly label: string };

function SelectField({
  label,
  name,
  defaultValue,
  options,
  onChange,
}: {
  label: string;
  name: string;
  defaultValue: string;
  options: ReadonlyArray<Option>;
  onChange?: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="grid min-w-0 grid-cols-1 gap-1.5">
      <Label htmlFor={id} className={ui.label}>
        {label}
      </Label>
      <Select name={name} defaultValue={defaultValue} onValueChange={onChange}>
        <SelectTrigger
          id={id}
          className={`${ui.field} w-full min-w-0 max-sm:px-2 max-sm:gap-1 max-sm:text-[13px]`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function CheckField({
  label,
  name,
  defaultChecked,
  onChange,
}: {
  label: string;
  name: string;
  defaultChecked: boolean;
  onChange?: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-2.5">
      <Checkbox
        id={id}
        name={name}
        value="1"
        onCheckedChange={(value) => onChange?.(value === true)}
        defaultChecked={defaultChecked}
      />
      <Label
        htmlFor={id}
        className="cursor-pointer text-[14px] leading-snug font-normal text-parch"
      >
        {label}
      </Label>
    </div>
  );
}

function MapSettings({ solo = false }: { solo?: boolean }) {
  const [size, setSize] = useState<string>(startingMap.size);
  const compact = size === "compact";
  return (
    <div className="grid grid-cols-1 min-[380px]:grid-cols-[1.3fr_1fr] gap-x-3 gap-y-4">
      <SelectField
        label="Map size"
        name="size"
        defaultValue={startingMap.size}
        onChange={setSize}
        options={[
          { value: "compact", label: "Compact, 73 × 45" },
          { value: "large", label: "Large, 97 × 57" },
          { value: "vast", label: "Vast, 121 × 73" },
          ...(solo ? [{ value: "grand", label: "Grand, 161 × 97" }] : []),
        ]}
      />
      <SelectField
        key={compact ? "compact" : "standard"}
        label="Ports"
        name="ports"
        defaultValue={String(compact ? startingMap.ports : defaults.ports)}
        options={portCounts(size).map((n) => ({
          value: String(n),
          label: String(n),
        }))}
      />
      <SelectField
        label="Sea type"
        name="sea"
        defaultValue={defaults.sea}
        options={[
          { value: "random", label: "Random" },
          { value: "ocean", label: "Open ocean" },
          { value: "ridges", label: "Mountain straits" },
          { value: "banks", label: "Shallow banks" },
        ]}
      />
      <SelectField
        label="Variation"
        name="variation"
        defaultValue={defaults.variation}
        options={[
          { value: "low", label: "Low" },
          { value: "medium", label: "Medium" },
          { value: "high", label: "High" },
        ]}
      />
      <CheckField
        label="Irregular coastlines"
        name="rough"
        defaultChecked={defaults.rough}
      />
      <CheckField
        label="Extra islets"
        name="islets"
        defaultChecked={defaults.islets}
      />
    </div>
  );
}

function PanelHead({
  title,
  tone = "text-parch",
  children,
}: {
  title: string;
  tone?: string;
  children?: ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <h2
        className={`font-serif text-[40px] leading-[1.02] font-normal tracking-[-0.015em] ${tone}`}
      >
        {title}
      </h2>
      {children && (
        <p className="max-w-[48ch] text-[15px] leading-relaxed text-parch/75 text-pretty">
          {children}
        </p>
      )}
    </div>
  );
}

function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <button
      type="button"
      onClick={onBack}
      className={`${ui.link} cursor-pointer justify-self-start`}
    >
      Back to menu
    </button>
  );
}

/** The gentle default and the full setup, as a two-way switch. */
function ModeSwitch({
  custom,
  onChange,
}: {
  custom: boolean;
  onChange: (custom: boolean) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Game setup"
      className="grid grid-cols-2 gap-1 rounded-[3px] border border-parch/15 bg-sea-deep/60 p-1"
    >
      {(["First game", "Custom game"] as const).map((title, i) => (
        <button
          key={title}
          type="button"
          aria-pressed={custom === !!i}
          onClick={() => onChange(!!i)}
          className="h-9 cursor-pointer rounded-[2px] text-[12.5px] font-semibold tracking-[0.16em] text-parch/60 uppercase transition-colors hover:text-parch aria-pressed:bg-star aria-pressed:text-sea"
        >
          {title}
        </button>
      ))}
    </div>
  );
}

/** What the one-click game sets up, and the three moves of a first turn. */
function FirstGameChart() {
  const facts = [
    ["Map", "Compact"],
    ["Ports", String(startingMap.ports)],
    ["Star ports", "5"],
    ["Controls", "Guided"],
  ] as const;
  return (
    <div className="grid gap-5">
      <dl className="grid grid-cols-4 gap-px overflow-hidden rounded-lg border border-parch/12 bg-parch/12 max-[420px]:grid-cols-2">
        {facts.map(([term, value]) => (
          <div key={term} className="grid gap-1 bg-sea-deep/85 px-3 py-2.5">
            <dt className="text-[12px] text-slate">{term}</dt>
            <dd className="m-0 font-serif text-[19px] leading-tight text-parch">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-2.5">
        <p className="text-[13px] text-slate">Your first turn</p>
        <ol className="m-0 grid list-none gap-2 p-0">
          {[
            "Select the highlighted destroyer.",
            "Click a neutral port to plot its course.",
            "End the turn and watch both fleets sail.",
          ].map((step, i) => (
            <li
              key={step}
              className="grid grid-cols-[22px_1fr] items-baseline gap-x-3 text-[14.5px] leading-snug text-parch/90"
            >
              <span
                aria-hidden="true"
                className="font-serif text-[17px] text-star tabular-nums"
              >
                {i + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

const victoryRules: ReadonlyArray<{ value: Format; blurb: string }> = [
  { value: "domination", blurb: "Hold supplied star ports. First to 100 VP." },
  { value: "crown", blurb: "One gold port at the centre pays 10 VP a turn." },
  { value: "trade", blurb: "Every supplied port in your network scores." },
];

/** Victory rules as a radio list, so each choice explains itself. */
function VictoryRules() {
  const id = useId();
  return (
    <fieldset className="m-0 grid min-w-0 gap-1.5 border-0 p-0">
      <legend className={`${ui.label} mb-1.5 p-0`}>Victory rules</legend>
      {victoryRules.map((rule, i) => (
        <div
          key={rule.value}
          className="relative grid grid-cols-[14px_1fr] items-baseline gap-x-3 rounded-md border border-parch/12 bg-sea-deep/60 px-3 py-2 transition-colors hover:border-parch/30 has-[:checked]:border-star/70 has-[:checked]:bg-star/[0.07] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-parch"
        >
          <input
            type="radio"
            name="format"
            value={rule.value}
            id={`${id}-${rule.value}`}
            defaultChecked={i === 0}
            aria-describedby={`${id}-${rule.value}-d`}
            className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0"
          />
          <span
            aria-hidden="true"
            className="size-3 translate-y-[1px] rounded-full border border-parch/40 peer-checked:border-star peer-checked:bg-star peer-checked:shadow-[inset_0_0_0_2px_var(--color-sea-deep)]"
          />
          <span className="grid gap-0.5">
            <label
              htmlFor={`${id}-${rule.value}`}
              className="font-serif text-[17px] leading-tight text-parch"
            >
              {formats[rule.value].title}
            </label>
            <span
              id={`${id}-${rule.value}-d`}
              className="text-[12.5px] leading-snug text-slate"
            >
              {rule.blurb}
            </span>
          </span>
        </div>
      ))}
    </fieldset>
  );
}

function LocalSetup({
  custom,
  onCustom,
  onBack,
}: {
  custom: boolean;
  onCustom: (custom: boolean) => void;
  onBack: () => void;
}) {
  const [trials, setTrials] = useState(true);
  const [seed, setSeed] = useState(randomSeed);

  return (
    <div className="grid gap-5">
      <PanelHead title="Play solo">
        {custom
          ? undefined
          : "You plan, the computer plans, then both fleets move together. The first game marks everything you need on the chart."}
      </PanelHead>
      <form
        method="get"
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          const params = new URLSearchParams({ mission: "domination", seed });
          if (!custom) {
            params.set("size", startingMap.size);
            params.set("ports", String(startingMap.ports));
            params.set("markers", "1");
            params.set("guided", "1");
            location.search = params.toString();
            return;
          }
          mapParams(event.currentTarget).forEach((value, key) =>
            params.set(key, value),
          );
          params.set(
            "markers",
            new FormData(event.currentTarget).has("markers") ? "1" : "0",
          );
          const fields = new FormData(event.currentTarget);
          if (fields.has("trials")) {
            params.set("trials", "1");
            params.set("rail", String(fields.get("rail") ?? "friendly"));
          }
          for (const key of ["layout", "format"])
            params.set(key, String(fields.get(key)));
          location.search = params.toString();
        }}
      >
        <ModeSwitch custom={custom} onChange={onCustom} />
        {!custom && <FirstGameChart />}
        <fieldset
          disabled={!custom}
          className={
            custom
              ? "m-0 grid min-w-0 gap-x-8 gap-y-5 border-0 p-0 md:grid-cols-2"
              : "hidden"
          }
        >
          <div className="grid min-w-0 content-start gap-4">
            <VictoryRules />
            <SelectField
              label="Island shape"
              name="layout"
              defaultValue="classic"
              options={[
                { value: "classic", label: "Archipelago" },
                { value: "fjords", label: "Fjords" },
                { value: "atolls", label: "Atolls" },
                { value: "canal", label: "Twin Locks canal" },
              ]}
            />
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
              <div className="grid gap-1.5">
                <Label htmlFor="mapSeed" className={ui.label}>
                  Seed
                </Label>
                <Input
                  id="mapSeed"
                  name="seed"
                  min="1"
                  max="2147483646"
                  type="number"
                  value={seed}
                  onChange={(e) => setSeed(e.target.value)}
                  required
                  className={`${ui.field} tabular-nums`}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => setSeed(randomSeed())}
                className={ui.quiet}
              >
                New seed
              </Button>
            </div>
          </div>
          <div className="grid min-w-0 content-start gap-4">
            <MapSettings solo />
            <CheckField
              label="Show objectives and capitals through fog"
              name="markers"
              defaultChecked={defaults.markers}
            />
            <div className="grid gap-2.5 rounded-md border border-parch/12 bg-sea-deep/60 p-3">
              <CheckField
                label="Fleet trials"
                name="trials"
                onChange={setTrials}
                defaultChecked
              />
              <p className="m-0 text-[12.5px] leading-relaxed text-slate">
                Open with five ship classes. Level 4 ports build battleships or
                stealth bombers.
              </p>
              {trials && (
                <SelectField
                  label="Railgun effect"
                  name="rail"
                  defaultValue="friendly"
                  options={[
                    { value: "friendly", label: "Friendly fire" },
                    { value: "standard", label: "Enemies only" },
                    { value: "pulse", label: "Sensor pulse" },
                  ]}
                />
              )}
            </div>
          </div>
        </fieldset>
        <div
          className={
            custom
              ? "sticky bottom-0 z-20 -mx-6 grid bg-gradient-to-t from-tide via-tide/95 to-transparent px-6 pt-4 pb-1 sm:-mx-8 sm:px-8"
              : "grid"
          }
        >
          <Button type="submit" className={ui.primary}>
            Start game
          </Button>
        </div>
      </form>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <BackButton onBack={onBack} />
        {!custom && (
          <a className={ui.link} href={lessonURL(0)}>
            Practice in the tutorial first
          </a>
        )}
      </div>
    </div>
  );
}

function Invite({ link }: { link: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState(
    "Send this private link to a friend or an AI agent.",
  );

  async function copy() {
    input.current?.select();
    try {
      await navigator.clipboard.writeText(link);
      setNotice("Link copied. Waiting for your opponent.");
    } catch {
      setNotice("Select the link above and copy it.");
    }
  }

  return (
    <div className="grid gap-3 rounded-lg border border-shoal/35 bg-shoal/[0.06] p-4">
      <span className={ui.label}>Private invite</span>
      <div className="flex gap-2">
        <Input
          ref={input}
          id="invite"
          readOnly
          aria-label="Private invite link"
          value={link}
          onClick={(e) => e.currentTarget.select()}
          className={`${ui.field} text-ellipsis`}
        />
        <Button
          variant="outline"
          onClick={copy}
          className="cmd h-10 shrink-0 [--cmd:var(--color-shoal)]"
        >
          Copy invite
        </Button>
      </div>
      <p role="status" className={`${ui.notice} flex items-center gap-2.5`}>
        <span
          aria-hidden="true"
          className="size-[7px] shrink-0 rounded-full bg-shoal motion-safe:animate-[beacon_2.4s_ease-in-out_infinite]"
        />
        {notice}
      </p>
    </div>
  );
}

/** How a private match runs. A real sequence, so it is numbered. */
function FriendSteps({ invited }: { invited: boolean }) {
  const steps = invited
    ? ["Pick a name", "Join the room", "Plan your turns together"]
    : ["Host a room", "Send the link", "Plan your turns together"];
  return (
    <ol className="m-0 grid list-none gap-2 p-0">
      {steps.map((step, i) => (
        <li
          key={step}
          className="grid grid-cols-[22px_1fr] items-baseline gap-x-3 text-[14.5px] text-parch/90"
        >
          <span
            aria-hidden="true"
            className="font-serif text-[17px] text-star tabular-nums"
          >
            {i + 1}
          </span>
          {step}
        </li>
      ))}
    </ol>
  );
}

/** One line of the title menu. The first is lit until you point elsewhere. */
function MenuRow({
  title,
  detail,
  onClick,
  lit = false,
  children,
}: {
  title: string;
  detail: string;
  onClick: () => void;
  lit?: boolean;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`cmd-row ${lit ? "cmd-row-lit" : ""}`}
    >
      <span className="flex items-center justify-between gap-4">
        <span className="cmd-row-title">{title}</span>
        {children}
      </span>
      <span className="cmd-row-detail">{detail}</span>
    </button>
  );
}

/** Six marks, one per tutorial mission, filled as they are completed. */
function LessonMarks({ progress }: { progress: number }) {
  const done = lessons.filter((_, i) => progress & (1 << i)).length;
  return (
    <span
      className="flex items-center gap-1"
      role="img"
      aria-label={`${done} of ${lessons.length} missions complete`}
    >
      {lessons.map((lesson, i) => (
        <span
          key={lesson}
          className={`h-1.5 w-3 rounded-full ${progress & (1 << i) ? "bg-shoal" : "bg-parch/15"}`}
        />
      ))}
    </span>
  );
}

/** The wordmark: a gold hex, the same mark as a star port on the chart. */
function Wordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <svg
        aria-hidden="true"
        viewBox="0 0 20 22"
        className="h-[22px] w-5 fill-star"
      >
        <path d="M10 0l10 5.5v11L10 22 0 16.5v-11z" />
      </svg>
      <span className="font-serif text-[24px] leading-none tracking-[-0.01em] text-parch">
        Tidefront
      </span>
    </span>
  );
}

/** The opening fleet, cut from the live board, strung along a trade lane. */
function FleetLane() {
  const roles: Record<(typeof fleetShots)[number]["kind"], string> = {
    carrier: "A mobile airfield. Keep escorts close.",
    destroyer: "Captures ports and hunts submarines.",
    frigate: "Fast scout with air cover for the fleet.",
    cruiser: "The longest guns at sea. Needs a spotter.",
    submarine: "A hidden raider that cuts trade lanes.",
  };
  return (
    <section aria-labelledby="fleetTitle" className="grid gap-8">
      <div className="grid max-w-[60ch] gap-2">
        <h2 id="fleetTitle" className={`${ui.title} text-[34px] leading-tight`}>
          The fleet you start with
        </h2>
        <p className="text-[15px] leading-relaxed text-parch/70">
          Five hulls in Fleet trials, each with one job. Every picture on this
          page is the game itself, captured mid-match.
        </p>
      </div>
      <ul className="relative m-0 grid list-none grid-cols-2 gap-x-5 gap-y-8 p-0 md:grid-cols-5">
        {fleetShots.map((ship) => (
          <li key={ship.kind} className="relative grid content-start gap-3">
            <div className="relative">
              <span
                aria-hidden="true"
                className="absolute inset-x-[-10px] top-1/2 hidden border-t border-dashed border-star/45 md:block"
              />
              <img
              src={ship.src}
              alt={`A ${ship.name.toLowerCase()} on the chart-room sea`}
              width={400}
              height={300}
              loading="lazy"
              decoding="async"
              className="relative aspect-[4/3] h-auto w-full rounded-lg border border-parch/15 object-cover shadow-[0_18px_40px_-22px_#000]"
            />
            </div>
            <div className="grid gap-1">
              <h3 className="font-serif text-[20px] leading-tight text-parch">
                {ship.name}
              </h3>
              <p className="text-[13.5px] leading-snug text-slate">
                {roles[ship.kind]}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One turn of an air strike, four frames from the same live replay. */
function TurnStrip() {
  return (
    <section aria-labelledby="turnTitle" className="grid gap-8">
      <div className="grid max-w-[60ch] gap-2">
        <h2 id="turnTitle" className={`${ui.title} text-[34px] leading-tight`}>
          Plan together, watch it play out
        </h2>
        <p className="text-[15px] leading-relaxed text-parch/70">
          Both sides give orders at the same time. When the turn ends, every
          order resolves at once. This carrier strike took one turn.
        </p>
      </div>
      <ol className="m-0 grid list-none grid-cols-2 gap-4 p-0 lg:grid-cols-4">
        {turnShots.map((frame, i) => (
          <li key={frame.src} className="grid content-start gap-2.5">
            <img
              src={frame.src}
              alt={frame.caption}
              width={960}
              height={540}
              loading="lazy"
              decoding="async"
              className="aspect-[16/10] h-auto w-full rounded-lg border border-parch/15 object-cover object-[60%_30%]"
            />
            <p className="grid grid-cols-[18px_1fr] gap-x-2 text-[13.5px] leading-snug text-parch/80">
              <span aria-hidden="true" className="font-serif text-star">
                {i + 1}
              </span>
              {frame.caption}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}

const agentPrompt =
  "Play this Tidefront match as my opponent. Read /llms.txt on the invite origin, claim the guest seat, and keep playing until the match ends.";

/** Hosting for an AI agent: the exact prompt to paste with the invite. */
function AgentPrompt({ onHost }: { onHost: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <section
      aria-labelledby="agentTitle"
      className="grid gap-6 rounded-xl border border-parch/12 bg-tide/60 p-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] md:p-8"
    >
      <div className="grid content-start gap-3">
        <h2 id="agentTitle" className={`${ui.title} text-[30px] leading-tight`}>
          Play against your own agent
        </h2>
        <p className="text-[15px] leading-relaxed text-parch/70">
          Host a private match, then send any agent that can make web requests
          the invite link with this prompt. It reads the rules, claims the
          second seat and plays every turn.
        </p>
        <button
          type="button"
          onClick={onHost}
          className={`${ui.link} cursor-pointer justify-self-start`}
        >
          Host a match for an agent
        </button>
      </div>
      <div className="grid content-between gap-4 rounded-lg border border-parch/12 bg-sea-deep/80 p-4">
        <p className="font-serif text-[17px] leading-relaxed text-parch/90 italic">
          {agentPrompt}
        </p>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12.5px] text-slate">
            Paste it with the full invite link.
          </span>
          <Button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(agentPrompt);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
            className="cmd h-9"
          >
            {copied ? "Prompt copied" : "Copy prompt"}
          </Button>
        </div>
      </div>
    </section>
  );
}

export function Lobby({ code: initialCode, onStart, failure }: LobbyProps) {
  const [name, setName] = useState(storedName);
  const [code, setCode] = useState(initialCode);
  const [custom, setCustom] = useState(false);
  const [stage, setStage] = useState<Stage>(
    failure
      ? { kind: "failed", message: failure }
      : { kind: initialCode ? "setup" : "home" },
  );
  // The room socket while connecting or waiting, so leaving can close it.
  const room = useRef<WebSocket | null>(null);

  const retry = useRef<number | undefined>(undefined);
  function closeRoom(leave = false) {
    clearTimeout(retry.current);
    const socket = room.current;
    room.current = null;
    if (!socket) return;
    if (
      leave &&
      socket.readyState === WebSocket.OPEN &&
      stage.kind === "waiting"
    ) {
      socket.send(JSON.stringify({ type: "leave" }));
      localStorage.removeItem(seatKey(location.hash.slice(1)));
    }
    socket.onclose = null;
    socket.onmessage = null;
    socket.close();
  }

  // Opening an invite link in a tab already on the menu only changes the hash.
  useEffect(() => {
    const onHash = () => {
      const next = location.hash.slice(1);
      if (!next) return;
      closeRoom();
      setCode(next);
      setStage({ kind: "setup" });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (failure) return;
    const saved = savedSeat(code);
    if (saved) open(saved);
  }, [code]);

  function backToMenu() {
    closeRoom(true);
    if (location.hash)
      history.replaceState(null, "", location.pathname + location.search);
    setCode("");
    setStage({ kind: "home" });
  }

  function connect(form: HTMLFormElement) {
    const map = code ? undefined : mapParams(form).toString();
    if (stage.kind !== "setup") return;
    const player = name.trim();
    try {
      localStorage.setItem(nameKey, player);
    } catch {
      setStage({
        kind: "failed",
        message:
          "Allow site storage to keep your private seat key, then try again.",
      });
      return;
    }
    const token = newToken();
    if (code) localStorage.setItem(seatKey(code), token);
    open(
      code
        ? { type: "join", name: player, code, token }
        : { type: "host", name: player, map, token },
    );
  }
  function open(request: {
    type: "host" | "join" | "resume";
    token: string;
    code?: string;
    map?: string;
    name?: string;
  }) {
    setStage({ kind: "connecting" });
    const socket = connectRoom();
    room.current = socket;
    const timeout = window.setTimeout(() => socket.close(), 8000);
    const fail = (message: string) => {
      clearTimeout(timeout);
      socket.onclose = null;
      socket.close();
      room.current = null;
      setStage({ kind: "failed", message });
    };
    socket.onopen = () => socket.send(JSON.stringify(request));
    socket.onclose = () => {
      clearTimeout(timeout);
      if (room.current !== socket) return;
      const next = request.type === "join" ? request : savedSeat();
      if (next) {
        setStage({ kind: "connecting" });
        retry.current = window.setTimeout(() => open(next), 2500);
      } else fail("Connection lost. Try hosting again.");
    };
    socket.onmessage = (event) => {
      clearTimeout(timeout);
      const reply: Reply = JSON.parse(event.data);
      switch (reply.type) {
        case "closed":
        case "error":
          if (
            reply.type === "error" &&
            request.code &&
            savedSeat(request.code)?.token === request.token
          )
            localStorage.removeItem(seatKey(request.code));
          fail(reply.message);
          break;
        case "invite": {
          const invite = new URL(location.href);
          invite.hash = reply.code;
          localStorage.setItem(seatKey(reply.code), request.token);
          history.replaceState(null, "", invite.href);
          setStage({ kind: "waiting", invite: invite.href });
          break;
        }
        case "state":
          room.current = null;
          onStart(socket, reply);
      }
    };
  }


  const tutorialProgress = completedLessons();
  const nextLesson = lessons.findIndex(
    (_, i) => !(tutorialProgress & (1 << i)),
  );
  const panel =
    stage.kind === "home" ? (
      <div className="cmd-list grid border-t border-parch/10">
        <MenuRow
          lit
          title="Play solo"
          detail="Against the computer, guided or custom"
          onClick={() => setStage({ kind: "local" })}
        />
        <MenuRow
          title={
            tutorialProgress && nextLesson >= 0 ? "Resume tutorial" : "Tutorial"
          }
          detail={
            nextLesson > 0 ? `Next: ${lessons[nextLesson]}` : "Six short missions"
          }
          onClick={() => location.assign(lessonURL(Math.max(0, nextLesson)))}
        >
          <LessonMarks progress={tutorialProgress} />
        </MenuRow>
        <MenuRow
          title="Play a friend"
          detail="Invite a friend or an AI agent with one link"
          onClick={() => setStage({ kind: "setup" })}
        />
      </div>
    ) : stage.kind === "local" ? (
      <LocalSetup custom={custom} onCustom={setCustom} onBack={backToMenu} />
    ) : (
      <div className="grid gap-6">
        <PanelHead
          title={code ? "You’ve been invited" : "Play a friend"}
          tone={code ? "text-star" : "text-parch"}
        >
          {code
            ? "Join your opponent’s private match. Each turn starts when you have both sent your orders."
            : "Each turn starts when both players have sent their orders."}
        </PanelHead>
        {stage.kind === "setup" && <FriendSteps invited={!!code} />}
        {code && stage.kind === "setup" && (
          <a
            className={ui.link}
            href="/llms.txt"
            target="_blank"
            rel="noreferrer"
          >
            Joining as an agent? Read the turn API guide
          </a>
        )}
        {stage.kind === "setup" && (
          <form
            className="grid gap-5"
            onSubmit={(e) => {
              e.preventDefault();
              connect(e.currentTarget);
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="playerName" className={ui.label}>
                Display name
              </Label>
              <Input
                id="playerName"
                autoComplete="nickname"
                maxLength={18}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={code ? "East" : "West"}
                className={`${ui.field} placeholder:text-parch/35`}
              />
            </div>
            {!code && (
              <Collapsible className="group rounded-md border border-parch/12 bg-sea-deep/60">
                <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between rounded-md px-3 py-2.5 text-[14px] font-medium text-parch hover:bg-parch/5">
                  <span className="flex items-baseline gap-3">
                    Map settings
                    <span className="text-[12.5px] font-normal text-slate">
                      Compact with {startingMap.ports} ports
                    </span>
                  </span>
                  <ChevronDownIcon className="size-4 text-parch/60 transition-transform group-data-[state=open]:rotate-180" />
                </CollapsibleTrigger>
                {/* Kept mounted while closed so the form still submits these fields. */}
                <CollapsibleContent
                  forceMount
                  className="px-3 pt-2 pb-4 data-[state=closed]:hidden"
                >
                  <MapSettings />
                </CollapsibleContent>
              </Collapsible>
            )}
            <Button type="submit" className={ui.primary}>
              {code ? "Join private match" : "Host private match"}
            </Button>
          </form>
        )}
        {stage.kind === "connecting" && (
          <p role="status" className={`${ui.notice} flex items-center gap-2.5`}>
            <span
              aria-hidden="true"
              className="size-[7px] shrink-0 rounded-full bg-shoal motion-safe:animate-[beacon_1.2s_ease-in-out_infinite]"
            />
            Connecting…
          </p>
        )}
        {stage.kind === "waiting" && <Invite link={stage.invite} />}
        {stage.kind === "failed" && (
          <p
            role="alert"
            className="rounded-md border border-ember/40 bg-ember/10 px-3 py-2 text-[14.5px] leading-normal text-[#ffc2a8]"
          >
            {stage.message}
          </p>
        )}
        <BackButton onBack={backToMenu} />
        <p
          className={`border-t border-parch/12 pt-4 text-[12.5px] leading-normal ${
            stage.kind === "waiting" ? "text-shoal/80" : "text-slate"
          }`}
        >
          Reopen the match link in this browser to reconnect. Rooms expire after
          24 hours without a turn.
        </p>
      </div>
    );

  const home = stage.kind === "home";
  // The guide sits below the fold on the home menu only. Scroll to it rather
  // than linking a #hash, which this page reads as an invite code.
  const guideId = "field-guide";
  const showGuide = () =>
    document.getElementById(guideId)?.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });

  // Each stage frames a different moment of real play.
  const shot: Shot =
    stage.kind === "home"
      ? "home"
      : stage.kind === "local"
        ? "strike"
        : code
          ? "home"
          : "east";
  const wide = stage.kind === "local" && custom;

  return (
    <main
      id="lobby"
      aria-labelledby="lobbyTitle"
      className="relative min-h-dvh bg-sea font-sans text-parch antialiased"
    >
      <header className="relative z-10 mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-8">
        <h1 id="lobbyTitle" className="m-0 font-normal">
          <Wordmark />
        </h1>
        <div className="flex items-center gap-6">
          {home && (
            <button
              type="button"
              onClick={showGuide}
              aria-controls={guideId}
              className="cmd h-9 [--cmd:var(--color-parch)]"
            >
              How to play
            </button>
          )}
        </div>
      </header>

      {/* One framed window onto the live board. On wide screens the menu
          floats over the frame's open water; on narrow ones it follows. */}
      <div className="mx-auto max-w-[1440px] px-2 sm:px-8">
        <div className="relative isolate flex flex-col overflow-hidden rounded-xl border border-parch/12 bg-sea-deep shadow-[0_40px_80px_-40px_#000] lg:block lg:h-[calc(100dvh-6rem)] lg:min-h-[620px]">
          <div className="relative aspect-[16/10] w-full overflow-hidden lg:absolute lg:inset-0 lg:aspect-auto">
            <GameShot shot={shot} priority={home} />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,#07121ae6_0%,#07121a55_32%,transparent_60%),linear-gradient(to_left,#07121acc_0%,transparent_45%)] max-lg:bg-[linear-gradient(to_top,#07121a_0%,transparent_45%)]"
            />
          </div>

          {home && (
            <div className="relative grid max-w-[620px] gap-4 px-5 pt-2 pb-8 sm:px-8 lg:absolute lg:bottom-10 lg:left-10 lg:p-0">
              <p className="m-0 font-serif text-[clamp(40px,5.4vw,76px)] leading-[0.98] font-light tracking-[-0.02em] text-parch text-balance [text-shadow:0_2px_30px_#07121a]">
                Naval strategy
              </p>
              <p className="m-0 max-w-[46ch] text-[16px] leading-relaxed text-parch/80 text-pretty">
                Plot your orders while your rival plots theirs, then watch every
                move play out together across a fogged archipelago. First to
                100 points takes the sea.
              </p>
            </div>
          )}

          <div
            className={`relative w-full lg:absolute lg:inset-y-6 lg:right-6 lg:my-auto lg:h-fit lg:max-h-[calc(100%-3rem)] lg:overflow-y-auto lg:rounded-lg lg:border lg:border-parch/12 lg:bg-tide/85 lg:shadow-[0_30px_70px_-30px_#000] lg:backdrop-blur-md lg:[scrollbar-width:thin] ${wide ? "lg:w-[min(820px,calc(100%-3rem))]" : "lg:w-[440px]"} ${home ? "max-lg:border-t max-lg:border-parch/12" : ""}`}
          >
            <section
              aria-label="Play"
              className={`grid px-5 py-7 sm:px-8 ${wide ? "lg:py-6" : "lg:py-8"}`}
            >
              {panel}
            </section>
          </div>
        </div>
      </div>

      {home && (
        <div className="mx-auto grid max-w-[1440px] gap-24 px-5 py-24 sm:px-8 lg:px-10">
          <FleetLane />
          <TurnStrip />
          <AgentPrompt onHost={() => setStage({ kind: "setup" })} />
        </div>
      )}
      {home && <FieldGuide id={guideId} />}
    </main>
  );
}
