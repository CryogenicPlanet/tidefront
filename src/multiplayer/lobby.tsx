import { lessonURL, lessons } from "../game/tutorial";
import { completedLessons } from "../client/Tutorial";
import { noteRoute } from "../client/analytics/capture";
import { Effect, Fiber, Option } from "effect";
import { readStorage, writeStorage } from "../client/storage";
import {
  connectRoom,
  forgetSeat,
  newToken,
  readReply,
  savedSeat,
  saveSeat,
  sendJson,
  type Seat,
} from "./connection";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDownIcon, Monitor } from "lucide-react";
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
import {
  defaults,
  expeditionRadius,
  portCounts,
  startingMap,
  randomMapSeed,
} from "../game/archipelago-map";
import {
  localModes,
  formats,
  formatSpecs,
  expeditionHoldTurns,
  crownRules,
  type Format,
} from "../game/experiments";
import type { Reply } from "./duel";
import { FieldGuide } from "./FieldGuide";
import { GameShot, type Shot } from "./GameArt";
import {
  AgentPrompt,
  CombatReel,
  Fleet,
  HeroFilm,
  Wordmark,
} from "./LandingSections";

type FirstState = Extract<Reply, { type: "state" }>;
type LobbyProps = {
  code: string;
  onStart: (socket: WebSocket, firstState: FirstState, seat: Seat) => void;
  failure?: string;
};

type Stage =
  | { kind: "home" }
  | { kind: "local" }
  | { kind: "setup" }
  | { kind: "connecting" }
  | { kind: "waiting"; invite: string; seat: Seat }
  | { kind: "failed"; message: string };

const nameKey = "tidefront.playerName";

const storedName = () => Option.getOrUndefined(readStorage(nameKey)) ?? "";
const storageMessage =
  "Allow site storage to keep your private seat key, then try again.";
const copyText = (text: string) =>
  Effect.tryPromise(() => navigator.clipboard.writeText(text)).pipe(
    Effect.isSuccess,
    Effect.runPromise,
  );

function formText(fields: FormData, key: string, fallback = "") {
  const value = fields.get(key);
  return typeof value === "string" ? value : fallback;
}

function mapParams(form: HTMLFormElement) {
  const fields = new FormData(form);
  const params = new URLSearchParams({ starts: "varied" });
  for (const key of ["size", "ports", "sea", "variation", "islets", "rough"]) {
    params.set(key, formText(fields, key, "0"));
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
  choice:
    "relative grid cursor-pointer rounded-md border border-parch/20 bg-sea-deep/60 px-3 hover:border-parch/50 has-[:checked]:border-star has-[:checked]:bg-star/10 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-parch",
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

function IslandShape({ mode }: { mode: Format }) {
  if (mode === "expedition") return null;
  return (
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
  );
}

function FleetSettings({ mode }: { mode: Format }) {
  const [trials, setTrials] = useState(true);
  return (
    <div className="grid gap-2.5 rounded-md border border-parch/12 bg-sea-deep/60 p-3">
      {mode === "survival" ? (
        <p className="text-sm text-parch">
          Fleet trials are on. Raiders arrive from sea zones and have no
          capital. Take neutral ports for income, then guard them against raids.
        </p>
      ) : mode === "expedition" ? (
        <p className="text-sm text-parch">
          A level 4 capital and two nearby ports fund your fleet. Protect the
          forward port and send reinforcements to Meridian.
        </p>
      ) : (
        <>
          <CheckField
            key={String(trials)}
            label="Fleet trials"
            name="trials"
            onChange={setTrials}
            defaultChecked={trials}
          />
          <p className="m-0 text-[12.5px] leading-relaxed text-slate">
            Open with five ship classes. Level 4 ports build battleships or
            stealth bombers.
          </p>
        </>
      )}
      {(trials || formatSpecs[mode].forcesTrials) && (
        <SelectField
          label="Railgun effect"
          name="rail"
          defaultValue="standard"
          options={[
            { value: "standard", label: "Enemies only" },
            { value: "friendly", label: "Friendly fire" },
            { value: "pulse", label: "Sensor pulse" },
          ]}
        />
      )}
    </div>
  );
}

function MapSettings({
  children,
  difficulty,
  onMode,
}: {
  children?: ReactNode;
  difficulty?: ReactNode;
  onMode?: (format: Format) => void;
}) {
  const [format, setFormat] = useState<Format>("domination");
  const trade = format === "trade";
  const expedition = format === "expedition";
  const [advanced, setAdvanced] = useState(false);
  const [size, setSize] = useState<string>(startingMap.size);
  const [ports, setPorts] = useState<number>(startingMap.ports);
  const presets: {
    value: string;
    title: string;
    dimensions: string;
    ports: number;
  }[] = [
    {
      value: startingMap.size,
      title: "Small",
      dimensions: "73 × 45",
      ports: startingMap.ports,
    },
    {
      value: defaults.size,
      title: "Large",
      dimensions: "121 × 73",
      ports: defaults.ports,
    },
  ];
  if (localModes(location.hostname)) {
    presets.push({
      value: "large",
      title: "Medium",
      dimensions: "97 × 57",
      ports: defaults.ports,
    });
    if (onMode)
      presets.push({
        value: "grand",
        title: "Grand",
        dimensions: "161 × 97",
        ports: defaults.ports,
      });
  }
  const fields = (
    <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-x-3 gap-y-4">
      {trade ? (
        <div className="text-sm text-parch">9 ports · 2 passages per side</div>
      ) : (
        <SelectField
          key={size}
          label="Ports"
          name="ports"
          defaultValue={String(ports)}
          onChange={(value) => setPorts(Number(value))}
          options={portCounts(size).map((n) => ({
            value: String(n),
            label: String(n),
          }))}
        />
      )}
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
      <div className="col-span-full">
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
      </div>
      <div className="col-span-full grid gap-3">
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
    </div>
  );
  return (
    <>
      {!onMode && (
        <>
          <GameModes format={format} onFormat={setFormat} privateRoom />
          <IslandShape mode={format} />
        </>
      )}
      {expedition ? (
        <div className="text-sm text-brass">
          Expedition · {2 * expeditionRadius + 1} × {2 * expeditionRadius + 1} ·
          13 ports · Full fleet
        </div>
      ) : (
        <fieldset className="m-0 grid min-w-0 grid-cols-2 gap-2 border-0 p-0">
          <legend className={ui.label + " mb-2 p-0"}>Map size</legend>
          {presets.map((p) => (
            <label key={p.value} className={`${ui.choice} py-3`}>
              <input
                className="peer absolute inset-0 m-0 size-full cursor-pointer opacity-0"
                type="radio"
                name="size"
                value={p.value}
                checked={size === p.value}
                onChange={() => {
                  setSize(p.value);
                  setPorts(p.ports);
                }}
              />
              <span className="font-serif text-[23px] leading-tight text-parch peer-checked:text-star">
                {p.title}
              </span>
              <span className="text-xs text-slate">
                {p.dimensions} ·{" "}
                {trade ? 9 : size === p.value ? ports : p.ports} ports
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {!onMode && <FleetSettings mode={format} />}
      <Collapsible
        open={advanced}
        onOpenChange={setAdvanced}
        onInvalidCapture={() => setAdvanced(true)}
        className="group rounded-md border border-parch/12 bg-sea-deep/60"
      >
        <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between px-3 py-2.5 text-[14px] text-parch">
          Advanced settings
          <ChevronDownIcon className="size-4 group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent
          forceMount
          className="px-3 pt-2 pb-4 data-[state=closed]:hidden"
        >
          <div className="grid gap-5">
            <div className="grid min-w-0 content-start gap-4">
              {onMode && (
                <GameModes
                  format={format}
                  onFormat={(value) => {
                    setFormat(value);
                    onMode(value);
                  }}
                />
              )}
              {difficulty}
              {!expedition && fields}
            </div>
            {children}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </>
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
        <p className="max-w-[60ch] text-[15px] leading-relaxed text-parch/75 text-pretty">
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

const modeBlurbs: Readonly<Record<Format, string>> = {
  domination: "Hold supplied star ports. First to 100 VP.",
  crown: `Guard the central port. Open routes earn ${crownRules.base}–${crownRules.cap} VP per turn. First to ${crownRules.target} VP.`,
  trade: "Nine ports. Hold the deep-water passes to keep trade flowing.",
  expedition: `Lead a distant carrier group. Keep Meridian supplied for ${expeditionHoldTurns} turns.`,
  annihilation: "Take every rival port and destroy the last surviving unit.",
  survival:
    "Defend your capital against growing fleets. Your score is time survived.",
};
const modeOrder = [
  "domination",
  "crown",
  "trade",
  "expedition",
  "annihilation",
  "survival",
] as const satisfies ReadonlyArray<Format>;

/** One radio card: a name, with its release status underneath. */
function ChoiceCard({
  name,
  value,
  title,
  beta,
  checked,
  onSelect,
  describedBy,
  className = "",
}: {
  name: string;
  value: string;
  title: string;
  beta: boolean;
  checked: boolean;
  onSelect: () => void;
  describedBy?: string;
  className?: string;
}) {
  return (
    <label className={`${ui.choice} content-center py-2 ${className}`}>
      <input
        className="peer absolute inset-0 m-0 size-full cursor-pointer opacity-0"
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onSelect}
        aria-describedby={describedBy}
      />
      <span className="font-serif text-[17px] leading-tight text-parch peer-checked:text-star">
        {title}
      </span>
      <span className={`text-xs ${beta ? "text-shoal" : "text-slate"}`}>
        {beta ? "Beta" : "Default"}
      </span>
    </label>
  );
}

/** The default mode leads. One line below explains whichever is selected. */
function GameModes({
  privateRoom = false,
  format,
  onFormat,
}: {
  privateRoom?: boolean;
  format: Format;
  onFormat: (format: Format) => void;
}) {
  const blurb = useId();
  return (
    <fieldset className="m-0 grid min-w-0 grid-cols-2 gap-2 border-0 p-0">
      <legend className={`${ui.label} mb-2 p-0`}>
        {privateRoom ? "Game mode" : "Try out game modes"}
      </legend>
      {modeOrder
        .filter((value) => !privateRoom || !formatSpecs[value].soloOnly)
        .map((value) => (
          <ChoiceCard
            key={value}
            name="format"
            value={value}
            title={formats[value].title}
            beta={value !== "domination"}
            checked={format === value}
            onSelect={() => onFormat(value)}
            describedBy={blurb}
            className={
              value === "domination" || value === "survival"
                ? "col-span-full"
                : ""
            }
          />
        ))}
      <p
        id={blurb}
        aria-live="polite"
        className="col-span-full m-0 min-h-[2lh] text-[13px] leading-snug text-parch/75 text-pretty"
      >
        {modeBlurbs[format]}
      </p>
    </fieldset>
  );
}

type Difficulty = "standard" | "veteran" | "admiral";

function DifficultyField({
  domination,
  difficulty,
  onDifficulty,
}: {
  domination: boolean;
  difficulty: Difficulty;
  onDifficulty: (difficulty: Difficulty) => void;
}) {
  return (
    <fieldset className="m-0 grid min-w-0 grid-cols-2 gap-2 border-0 p-0">
      <legend className={`${ui.label} mb-2 p-0`}>Computer difficulty</legend>
      <ChoiceCard
        name="ai"
        value="standard"
        title="Standard"
        beta={false}
        checked={difficulty === "standard"}
        onSelect={() => onDifficulty("standard")}
      />
      <ChoiceCard
        name="ai"
        value="veteran"
        title="Veteran"
        beta
        checked={difficulty === "veteran"}
        onSelect={() => onDifficulty("veteran")}
      />
      {domination && (
        <ChoiceCard
          className="col-span-full grid-cols-[1fr_auto] items-center"
          name="ai"
          value="admiral"
          title="Admiral"
          beta
          checked={difficulty === "admiral"}
          onSelect={() => onDifficulty("admiral")}
        />
      )}
      {difficulty === "admiral" && (
        <p className="col-span-full text-sm text-parch/75">
          Our toughest opponent. Coordinates its fleet and races for star ports,
          with the same resources and fog of war as you.
        </p>
      )}
    </fieldset>
  );
}

function LocalSetup({ onBack }: { onBack: () => void }) {
  const [mode, setMode] = useState<Format>("domination");
  const [difficulty, setDifficulty] = useState<Difficulty>("standard");

  const [seed, setSeed] = useState("");

  return (
    <div className="grid gap-5">
      <PanelHead title="Play solo">
        {formats[mode].title} against{" "}
        {difficulty === "admiral"
          ? "Admiral"
          : difficulty === "veteran"
            ? "a Veteran computer"
            : "the computer"}
        .
      </PanelHead>
      <form
        method="get"
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          const params = new URLSearchParams({
            mission: "domination",
            seed: seed || randomMapSeed(),
          });
          mapParams(event.currentTarget).forEach((value, key) =>
            params.set(key, value),
          );
          params.set(
            "markers",
            new FormData(event.currentTarget).has("markers") ? "1" : "0",
          );
          const fields = new FormData(event.currentTarget);
          if (fields.has("trials") || formatSpecs[mode].forcesTrials) {
            params.set("trials", "1");
            params.set("rail", formText(fields, "rail", "standard"));
          }
          if (matchMedia("(pointer: coarse)").matches)
            params.set("guided", "1");
          params.set("layout", formText(fields, "layout"));
          params.set("format", mode);
          if (difficulty !== "standard") params.set("ai", difficulty);
          if (mode === "expedition") {
            for (const key of [
              "size",
              "ports",
              "sea",
              "variation",
              "islets",
              "rough",
            ])
              params.delete(key);
            params.set("trials", "1");
            params.set("layout", "atolls");
          }
          noteRoute("lobby");
          location.search = params.toString();
        }}
      >
        <MapSettings
          onMode={(next) => {
            setMode(next);
            if (next !== "domination" && difficulty === "admiral")
              setDifficulty("standard");
          }}
          difficulty={
            <DifficultyField
              domination={mode === "domination"}
              difficulty={difficulty}
              onDifficulty={setDifficulty}
            />
          }
        >
          <div className="grid min-w-0 content-start gap-4">
            <IslandShape mode={mode} />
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
                  placeholder="Random"
                  className={`${ui.field} tabular-nums`}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => setSeed(seed ? "" : randomMapSeed())}
                className={ui.quiet}
              >
                {seed ? "Clear" : "Roll"}
              </Button>
            </div>
            {!formatSpecs[mode].soloOnly && (
              <CheckField
                label="Show objectives and capitals through fog"
                name="markers"
                defaultChecked={defaults.markers}
              />
            )}
            <FleetSettings mode={mode} />
          </div>
        </MapSettings>
        <div className="solo-actions grid items-center gap-4">
          <Button type="submit" className={ui.primary}>
            Start game
          </Button>
          <BackButton onBack={onBack} />
        </div>
      </form>
    </div>
  );
}

function Invite({ link }: { link: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState(
    "Send this private link to a friend or an AI agent.",
  );

  async function copy() {
    const copied = await copyText(link);
    if (!copied) input.current?.select();
    setNotice(
      copied
        ? "Link copied. Waiting for your opponent."
        : "Select the link above and copy it.",
    );
  }

  return (
    <div className="grid min-w-0 gap-3 border-y border-shoal/25 py-4">
      <span className={ui.label}>Private invite</span>
      <div className="grid min-w-0 gap-3">
        <input
          ref={input}
          id="invite"
          readOnly
          aria-label="Private invite link"
          value={link}
          onClick={(e) => e.currentTarget.select()}
          className="invite-link w-full min-w-0 text-ellipsis border-0 border-b border-parch/20 bg-transparent pb-2 text-sm text-parch"
        />
        <Button
          variant="outline"
          onClick={copy}
          className="cmd h-10 w-full [--cmd:var(--color-shoal)]"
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
          className={`h-1.5 w-3 rounded-none ${progress & (1 << i) ? "bg-shoal" : "bg-parch/15"}`}
        />
      ))}
    </span>
  );
}

export function Lobby({ code: initialCode, onStart, failure }: LobbyProps) {
  const [name, setName] = useState(storedName);
  const [code, setCode] = useState(initialCode);
  const [stage, setStage] = useState<Stage>(
    failure
      ? { kind: "failed", message: failure }
      : { kind: initialCode ? "setup" : "home" },
  );
  // The room socket while connecting or waiting, so leaving can close it.
  const room = useRef<WebSocket | null>(null);

  const retryFiber = useRef<Fiber.Fiber<void> | undefined>(undefined);
  const timeoutFiber = useRef<Fiber.Fiber<void> | undefined>(undefined);
  const connectionId = useRef(0);
  function stopFiber(ref: { current: Fiber.Fiber<void> | undefined }) {
    if (!ref.current) return;
    const fiber = ref.current;
    ref.current = undefined;
    Effect.runFork(Fiber.interrupt(fiber));
  }
  function closeRoom(leave = false) {
    connectionId.current++;
    stopFiber(retryFiber);
    stopFiber(timeoutFiber);
    const socket = room.current;
    room.current = null;
    if (!socket) return;
    if (
      leave &&
      socket.readyState === WebSocket.OPEN &&
      stage.kind === "waiting"
    ) {
      socket.send(JSON.stringify({ type: "leave" }));
      forgetSeat(stage.seat);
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
    return () => {
      window.removeEventListener("hashchange", onHash);
      closeRoom();
    };
  }, []);

  useEffect(() => {
    if (failure) return;
    const saved = savedSeat(code);
    if (saved) void open(saved);
  }, [code]);

  function backToMenu() {
    closeRoom(true);
    if (location.hash)
      history.replaceState(null, "", location.pathname + location.search);
    setCode("");
    setStage({ kind: "home" });
  }

  function connect(form: HTMLFormElement) {
    const params = mapParams(form);
    const fields = new FormData(form);
    const format = formText(fields, "format", "domination");
    const trials = fields.has("trials") || format === "expedition";
    params.set("format", format);
    params.set(
      "layout",
      format === "expedition"
        ? "atolls"
        : formText(fields, "layout", "classic"),
    );
    params.set("trials", trials ? "1" : "0");
    params.set(
      "rail",
      trials ? formText(fields, "rail", "standard") : "standard",
    );
    const map = code ? undefined : params.toString();
    if (stage.kind !== "setup") return;
    const player = name.trim();
    const token = newToken();
    if (
      !writeStorage(nameKey, player) ||
      (code && !saveSeat({ type: "resume", code, token }))
    ) {
      setStage({ kind: "failed", message: storageMessage });
      return;
    }
    void open(
      code
        ? { type: "join", name: player, code, token }
        : {
            type: "host",
            name: player,
            ...(map !== undefined ? { map } : {}),
            token,
          },
    );
  }
  async function open(request: {
    type: "host" | "join" | "resume";
    token: string;
    code?: string;
    map?: string;
    name?: string;
  }) {
    setStage({ kind: "connecting" });
    const id = ++connectionId.current;
    const connected = await Effect.runPromise(
      Effect.option(connectRoom(request.code)),
    );
    if (connectionId.current !== id) {
      if (Option.isSome(connected)) connected.value.close();
      return;
    }
    if (Option.isNone(connected)) {
      setStage({
        kind: "failed",
        message: "Could not connect to the room. Try again.",
      });
      return;
    }
    // Bind the room to this handshake. Neither the URL hash nor storage is
    // authoritative once a player has joined.
    let seat: Seat | undefined = request.code
      ? { type: "resume", code: request.code, token: request.token }
      : undefined;
    const socket = connected.value;
    room.current = socket;
    stopFiber(timeoutFiber);
    timeoutFiber.current = Effect.runFork(
      Effect.sleep("8 seconds").pipe(
        Effect.andThen(Effect.sync(() => socket.close())),
      ),
    );
    const fail = (message: string) => {
      stopFiber(timeoutFiber);
      socket.onclose = null;
      socket.close();
      room.current = null;
      setStage({ kind: "failed", message });
    };
    socket.onopen = () => {
      if (Option.isNone(sendJson(socket, request))) socket.close();
    };
    socket.onclose = () => {
      stopFiber(timeoutFiber);
      if (room.current !== socket) return;
      const next = request.type === "join" ? request : seat;
      if (next) {
        setStage({ kind: "connecting" });
        stopFiber(retryFiber);
        retryFiber.current = Effect.runFork(
          Effect.sleep("2.5 seconds").pipe(
            Effect.andThen(
              Effect.sync(() => {
                retryFiber.current = undefined;
                void open(next);
              }),
            ),
          ),
        );
      } else fail("Connection lost. Try hosting again.");
    };
    socket.onmessage = (event) => {
      stopFiber(timeoutFiber);
      const reply = readReply(event.data);
      if (!reply)
        return fail("Invalid room reply. Reopen the match to try again.");
      switch (reply.type) {
        case "closed":
        case "error":
          if (reply.type === "error" && seat) forgetSeat(seat);
          fail(reply.message);
          break;
        case "invite": {
          const invite = new URL(location.href);
          invite.hash = reply.code;
          if (seat && seat.code !== reply.code)
            return fail("Unexpected room invite.");
          seat = { type: "resume", code: reply.code, token: request.token };
          if (request.type === "host" && !saveSeat(seat)) {
            sendJson(socket, { type: "leave" });
            return fail(storageMessage);
          }
          history.replaceState(null, "", invite.href);
          setStage({ kind: "waiting", invite: invite.href, seat });
          break;
        }
        case "state":
          if (!seat) return fail("Missing room invite. Try hosting again.");
          room.current = null;
          onStart(socket, reply, seat);
          break;
        default:
          fail("Unexpected room reply. Reopen the match to try again.");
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
          detail="Choose a map and play against the computer"
          onClick={() => setStage({ kind: "local" })}
        />
        <MenuRow
          title={
            tutorialProgress && nextLesson >= 0 ? "Resume tutorial" : "Tutorial"
          }
          detail={
            nextLesson > 0
              ? `Next: ${lessons[nextLesson]}`
              : "Six lessons and a practice match"
          }
          onClick={() => {
            noteRoute("lobby");
            location.assign(lessonURL(Math.max(0, nextLesson)));
          }}
        >
          <LessonMarks progress={tutorialProgress} />
        </MenuRow>
        <MenuRow
          title="Play with a friend (beta)"
          detail="Invite a friend or an AI agent with one link"
          onClick={() => setStage({ kind: "setup" })}
        />
      </div>
    ) : stage.kind === "local" ? (
      <LocalSetup onBack={backToMenu} />
    ) : (
      <div className="grid gap-6">
        <PanelHead
          title={code ? "You’ve been invited" : "Play with a friend (beta)"}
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
            {!code && <MapSettings />}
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
          Reopen the match link in this browser to reconnect. A match ends if
          either player is away for 5 minutes.
        </p>
      </div>
    );

  const home = stage.kind === "home";
  // Each stage frames a different moment of real play.
  const shot: Shot =
    stage.kind === "home"
      ? "home"
      : stage.kind === "local"
        ? "strike"
        : code
          ? "home"
          : "east";
  const solo = stage.kind === "local";

  return (
    <Landing
      home={home}
      solo={solo}
      shot={shot}
      panel={panel}
      onHost={() => setStage({ kind: "setup" })}
    />
  );
}

export function Landing({
  home = true,
  solo = false,
  shot = "home",
  panel,
  onHost,
}: {
  home?: boolean;
  solo?: boolean;
  shot?: Shot;
  panel: ReactNode;
  onHost?: () => void;
}) {
  // The guide sits below the fold on the home menu only. Scroll to it rather
  // than linking a #hash, which this page reads as an invite code.
  const guideId = "field-guide";
  const showGuide = () =>
    document.getElementById(guideId)?.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });

  return (
    <main
      id="lobby"
      aria-labelledby="lobbyTitle"
      className="relative min-h-dvh bg-sea font-sans text-parch antialiased"
    >
      <header className="relative z-10 mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-2 px-3 sm:px-8">
        <h1 id="lobbyTitle" className="m-0 font-normal">
          <Wordmark />
        </h1>
        <div className="flex items-center gap-6">
          {home && (
            <button
              type="button"
              onClick={showGuide}
              aria-controls={guideId}
              className="cmd h-11 sm:h-9 [--cmd:var(--color-parch)] max-sm:!px-4"
            >
              How to play
            </button>
          )}
        </div>
      </header>

      {/* One framed window onto the live board. On wide screens the menu
          floats over the frame's open water; on narrow ones it follows. */}
      <div className="mx-auto max-w-[1440px] px-2 sm:px-8">
        <div className="relative isolate flex flex-col overflow-hidden rounded-none border border-parch/12 bg-sea-deep shadow-[0_40px_80px_-40px_#000] lg:block lg:h-[calc(100dvh-6rem)] lg:min-h-[440px]">
          <div
            className={`relative aspect-[16/10] w-full overflow-hidden lg:absolute lg:inset-0 lg:aspect-auto ${home ? "max-lg:max-h-[32dvh]" : "max-lg:max-h-[14dvh]"}`}
          >
            {home ? <HeroFilm /> : <GameShot shot={shot} priority={false} />}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,#07121ae6_0%,#07121a55_32%,transparent_60%),linear-gradient(to_left,#07121acc_0%,transparent_45%),linear-gradient(to_right,#07121ab3_0%,transparent_42%)] max-lg:bg-[linear-gradient(to_top,#07121a_0%,transparent_45%)]"
            />
          </div>

          {home && (
            <div className="relative grid max-w-[620px] gap-4 px-5 pt-2 pb-8 sm:px-8 lg:absolute lg:bottom-10 lg:left-10 lg:p-0">
              <p className="m-0 flex items-center gap-2.5 text-[12px] font-semibold tracking-[0.2em] text-star uppercase [text-shadow:0_1px_12px_#07121a]">
                <span aria-hidden="true" className="size-1.5 bg-star" />
                Live now · Archipelago Domination
              </p>
              <p className="m-0 font-display text-[clamp(44px,5.4vw,80px)] leading-[0.88] font-bold tracking-[0.005em] text-parch uppercase [text-shadow:0_2px_30px_#07121a]">
                Naval combat.
                <br />
                Air strikes.
                <br />
                <span className="text-star">Hold the sea.</span>
              </p>
              <p className="m-0 max-w-[40ch] text-[16px] leading-relaxed text-parch/80 text-pretty [text-shadow:0_1px_14px_#07121a]">
                Simultaneous-turn naval strategy. First to 100 points wins.
              </p>
              {/* Phones get a gentle pointer to the bigger screen. Play stays
                  one tap away. */}
              <p
                id="desktopNudge"
                className="m-0 hidden max-w-[46ch] items-center gap-3 border-l-2 border-star/70 py-0.5 pl-3 text-[13.5px] leading-snug text-parch/75 phone:flex"
              >
                <Monitor
                  aria-hidden
                  className="static size-[18px] shrink-0 text-star"
                  strokeWidth={1.7}
                />
                <span>
                  <strong className="font-semibold text-parch">
                    Best on a desktop.
                  </strong>{" "}
                  Big maps and full orders suit a larger screen. Phone play
                  works too.
                </span>
              </p>
            </div>
          )}

          <div
            className={`relative w-full lg:absolute lg:inset-y-6 lg:right-6 lg:my-auto lg:h-fit lg:max-h-[calc(100%-3rem)] lg:overflow-y-auto lg:rounded-none lg:border lg:border-parch/12 lg:bg-tide/85 lg:shadow-[0_30px_70px_-30px_#000] lg:backdrop-blur-md lg:w-[440px] lg:[scrollbar-gutter:stable] lg:overscroll-contain ${home ? "max-lg:border-t max-lg:border-parch/12" : ""}`}
          >
            <section
              aria-label="Play"
              className={`grid px-5 py-7 sm:px-8 ${solo ? "lg:py-6" : "lg:py-8"}`}
            >
              {panel}
            </section>
          </div>
        </div>
      </div>

      {home && (
        <div className="mx-auto grid grid-cols-1 max-w-[1440px] gap-14 px-5 py-14 sm:gap-24 sm:py-24 sm:px-8 lg:px-10">
          <CombatReel />
          <Fleet />
          <AgentPrompt {...(onHost ? { onHost } : {})} />
        </div>
      )}
      {home && <FieldGuide id={guideId} />}
    </main>
  );
}
