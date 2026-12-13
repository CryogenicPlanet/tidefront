import { lessonURL, lessons } from "../game/tutorial";
import { completedLessons } from "../client/Tutorial";
import { connectRoom, seatKey, newToken, savedSeat } from "./connection";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ArrowRightIcon, ChevronDownIcon, DicesIcon } from "lucide-react";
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
import { missions } from "../game/missions";
import type { Reply } from "./duel";
import { FieldGuide } from "./FieldGuide";
import { PlateCaption, TitleArt, plates, type Plate } from "./TitleArt";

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

// Lobby-specific treatments layered over the shadcn components. One display
// face (Barlow Condensed) for anything that reads as a printed title, Inter
// for everything you read as a sentence.
const ui = {
  eyebrow:
    "font-display text-[13px] font-semibold tracking-[0.2em] uppercase text-vermilion",
  label:
    "font-display text-[12.5px] font-semibold tracking-[0.14em] uppercase text-ivory/60",
  field:
    "h-10 rounded-none border-ivory/20 bg-ink-deep text-ivory text-[14px] md:text-[14px] dark:bg-ink-deep hover:border-ivory/40 transition-colors",
  primary:
    "group/cta h-14 w-full rounded-none bg-vermilion font-display text-[22px] font-bold tracking-[0.08em] uppercase text-ink shadow-[inset_0_-4px_0_#0d223040] hover:bg-ivory",
  link: "text-[14px] text-ivory/70 underline decoration-ivory/30 underline-offset-4 transition-colors hover:text-ivory hover:decoration-vermilion",
  notice: "text-[13.5px] leading-normal text-teal",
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
        className="cursor-pointer text-[14px] leading-snug font-normal text-ivory"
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
          { value: "compact", label: "Compact · 73 × 45" },
          { value: "large", label: "Large · 97 × 57" },
          { value: "vast", label: "Vast · 121 × 73" },
          ...(solo ? [{ value: "grand", label: "Grand · 161 × 97" }] : []),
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
  eyebrow,
  title,
  tone = "text-ivory",
  children,
}: {
  eyebrow?: string;
  title: string;
  tone?: string;
  children?: ReactNode;
}) {
  return (
    <div className="grid gap-2.5 border-b border-ivory/15 pb-5">
      {eyebrow && <span className={ui.eyebrow}>{eyebrow}</span>}
      <h2
        className={`font-display text-[42px] font-bold uppercase leading-[0.88] tracking-[0.005em] ${tone}`}
      >
        {title}
      </h2>
      {children && (
        <p className="max-w-[52ch] text-[14.5px] leading-relaxed text-ivory/75 text-pretty">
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

/** Two large, pressable cards: the gentle default and the full setup. */
function ModeCards({
  custom,
  onChange,
}: {
  custom: boolean;
  onChange: (custom: boolean) => void;
}) {
  const cards = [
    { title: "First game", detail: "Guided · ready in one click", tag: "Start here" },
    { title: "Custom game", detail: "Rules, chart and fleet trials" },
  ] as const;
  return (
    <div
      role="group"
      aria-label="Game setup"
      data-compact={custom ? "" : undefined}
      className="group/modes grid grid-cols-2 gap-2"
    >
      {cards.map((card, i) => {
        const pressed = custom === !!i;
        return (
          <button
            key={card.title}
            type="button"
            aria-pressed={pressed}
            onClick={() => onChange(!!i)}
            className="group relative grid cursor-pointer content-start gap-1 border border-ivory/20 bg-ink-deep px-4 py-3 text-left group-data-[compact]/modes:py-2.5 transition-colors hover:border-ivory/50 aria-pressed:border-ivory aria-pressed:bg-ivory"
          >
            <span className="font-display text-[19px] leading-none font-bold tracking-[0.04em] uppercase text-ivory group-aria-pressed:text-ink">
              {card.title}
            </span>
            <span className="text-[12.5px] leading-snug text-ivory/60 group-aria-pressed:text-ink/70 group-data-[compact]/modes:sr-only">
              {card.detail}
            </span>
            {"tag" in card && (
              <span className="absolute top-0 right-0 bg-teal px-1.5 py-0.5 font-display text-[11px] font-semibold tracking-[0.14em] uppercase text-ink">
                {card.tag}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** A printed chart legend for the one-click first game. */
function FirstGameChart() {
  const facts = [
    ["Chart", "Compact"],
    ["Ports", String(startingMap.ports)],
    ["Stars", "5 marked"],
    ["Controls", "Guided"],
  ] as const;
  return (
    <div className="grid gap-4">
      <dl className="grid grid-cols-4 border border-ivory/15 bg-ink-deep max-[420px]:grid-cols-2">
        {facts.map(([term, value], i) => (
          <div
            key={term}
            className={`grid gap-1 px-3 py-2.5 ${i ? "border-l border-ivory/15 max-[420px]:[&:nth-child(3)]:border-l-0" : ""}`}
          >
            <dt className="text-[11.5px] tracking-[0.06em] text-ivory/55 uppercase">
              {term}
            </dt>
            <dd className="m-0 font-display text-[19px] leading-none font-semibold text-ivory">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <ol className="m-0 grid list-none gap-2.5 p-0">
        {[
          "Select the highlighted destroyer.",
          "Click a neutral port to plot its course.",
          "End the turn. Both fleets move at once.",
        ].map((step, i) => (
          <li
            key={step}
            className="grid grid-cols-[22px_1fr] items-baseline gap-x-3 text-[14px] leading-snug text-ivory/85"
          >
            <span
              aria-hidden="true"
              className="grid size-[22px] place-items-center border border-teal/60 font-display text-[13px] font-semibold text-teal"
            >
              {i + 1}
            </span>
            {step}
          </li>
        ))}
      </ol>
    </div>
  );
}

const victoryRules: ReadonlyArray<{ value: Format; blurb: string }> = [
  { value: "domination", blurb: "Hold supplied star ports. First to 100 VP." },
  { value: "crown", blurb: "One gold port at the centre pays 10 VP a turn." },
  { value: "trade", blurb: "Every supplied port in your network scores." },
];

/** Victory rules as a radio deck, so each choice explains itself. */
function VictoryRules() {
  const id = useId();
  return (
    <fieldset className="m-0 grid min-w-0 gap-1.5 border-0 p-0">
      <legend className={`${ui.label} mb-1.5 p-0`}>Victory rules</legend>
      {victoryRules.map((rule, i) => (
        <div
          key={rule.value}
          className="relative grid grid-cols-[14px_1fr] items-baseline gap-x-3 border border-ivory/15 bg-ink-deep px-3 py-2 transition-colors hover:border-ivory/40 has-[:checked]:border-teal has-[:checked]:bg-teal/10 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ivory"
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
            className="size-3 translate-y-[1px] rounded-full border border-ivory/40 peer-checked:border-teal peer-checked:bg-teal peer-checked:shadow-[inset_0_0_0_2px_var(--color-ink-deep)]"
          />
          <span className="grid gap-0.5">
            <label
              htmlFor={`${id}-${rule.value}`}
              className="font-display text-[17px] leading-tight font-semibold text-ivory"
            >
              {formats[rule.value].title}
            </label>
            <span
              id={`${id}-${rule.value}-d`}
              className="text-[12.5px] leading-snug text-ivory/60"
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
      <PanelHead eyebrow="Against the computer" title="Play solo">
        {custom
          ? undefined
          : "Plan your moves, then end the turn to see both fleets move. Everything you need is marked on the chart."}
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
        <ModeCards custom={custom} onChange={onCustom} />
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
                className="h-10 rounded-none border-ivory/25 bg-transparent px-3.5 font-display text-[16px] tracking-[0.06em] uppercase text-ivory hover:bg-ivory/10 hover:text-ivory"
              >
                <DicesIcon aria-hidden="true" className="size-4" />
                Roll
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
            <div className="grid gap-2.5 border-l-2 border-teal bg-ivory/[0.04] p-3">
              <CheckField
                label="Fleet trials"
                name="trials"
                onChange={setTrials}
                defaultChecked
              />
              <p className="m-0 text-[12.5px] leading-relaxed text-ivory/65">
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
              ? "sticky bottom-0 z-20 -mx-5 grid bg-ink px-5 pt-1 pb-1 sm:-mx-8 sm:px-8 lg:-mx-9 lg:px-9"
              : "grid"
          }
        >
          <Button type="submit" className={ui.primary}>
            Start game
            <ArrowRightIcon
              aria-hidden="true"
              className="size-5! transition-transform group-hover/cta:translate-x-1"
            />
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
    <div className="grid gap-3 border border-teal/40 bg-teal/[0.06] p-4">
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
          className="h-10 rounded-none border-teal bg-teal px-4 font-display text-[16px] font-bold tracking-[0.06em] uppercase text-ink hover:bg-ivory hover:text-ink"
        >
          Copy invite
        </Button>
      </div>
      <p role="status" className={`${ui.notice} flex items-center gap-2.5`}>
        <span
          aria-hidden="true"
          className="size-[7px] shrink-0 rounded-full bg-teal motion-safe:animate-[beacon_2.4s_ease-in-out_infinite]"
        />
        {notice}
      </p>
    </div>
  );
}

/** How a private match runs, as three numbered stations along a route. */
function FriendSteps({ invited }: { invited: boolean }) {
  const steps = invited
    ? ["Pick a name", "Join the room", "Plan your turn"]
    : ["Host a room", "Send the link", "Plan your turn"];
  return (
    <ol className="m-0 grid list-none grid-cols-3 p-0">
      {steps.map((step, i) => (
        <li
          key={step}
          className="relative grid gap-1.5 pr-2 before:absolute before:top-[11px] before:right-0 before:left-7 before:h-px before:bg-ivory/20 before:content-[''] last:before:hidden"
        >
          <span
            aria-hidden="true"
            className="grid size-[22px] place-items-center bg-ivory font-display text-[13px] font-bold text-ink"
          >
            {i + 1}
          </span>
          <span className="text-[13px] leading-snug text-ivory/80">{step}</span>
        </li>
      ))}
    </ol>
  );
}

/** The main menu's secondary choices: compact, pressable cards. */
function MenuTile({
  title,
  detail,
  onClick,
  children,
}: {
  title: string;
  detail: string;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group grid cursor-pointer content-start gap-1.5 border border-ivory/20 bg-ink-deep px-4 py-3.5 text-left transition-colors hover:border-ivory/60 hover:bg-ivory/[0.04]"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="font-display text-[22px] leading-none font-bold tracking-[0.02em] uppercase text-ivory transition-colors group-hover:text-vermilion">
          {title}
        </span>
        <ArrowRightIcon
          aria-hidden="true"
          className="size-4 text-ivory/40 transition-[color,translate] group-hover:translate-x-0.5 group-hover:text-vermilion"
        />
      </span>
      <span className="text-[13px] leading-snug text-ivory/65">{detail}</span>
      {children}
    </button>
  );
}

/** Six pips, one per tutorial mission, filled as they are completed. */
function LessonPips({ progress }: { progress: number }) {
  const done = lessons.filter((_, i) => progress & (1 << i)).length;
  return (
    <span className="mt-1 flex items-center gap-2">
      <span aria-hidden="true" className="flex gap-1">
        {lessons.map((lesson, i) => (
          <span
            key={lesson}
            className={`h-1.5 w-4 ${progress & (1 << i) ? "bg-teal" : "bg-ivory/15"}`}
          />
        ))}
      </span>
      <span className="text-[11.5px] text-ivory/50 tabular-nums">
        {done} / {lessons.length}
      </span>
    </span>
  );
}

// A carved name seal, stamped beside the wordmark. 潮 is "tide".
function Seal({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      lang="ja"
      className={`grid size-9 shrink-0 place-items-center bg-vermilion font-serif text-[22px] leading-none font-bold text-ink ${className}`}
    >
      潮
    </span>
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
      <div className="grid gap-3">
        <button
          type="button"
          onClick={() => setStage({ kind: "local" })}
          className="group grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 bg-vermilion px-5 py-4 text-left text-ink shadow-[inset_0_-4px_0_#0d223040] transition-colors hover:bg-ivory"
        >
          <span className="grid gap-1">
            <span className="font-display text-[34px] leading-[0.9] font-bold tracking-[0.02em] uppercase">
              Play solo
            </span>
            <span className="text-[13.5px] leading-snug font-medium text-ink/75">
              Against the computer · guided or custom
            </span>
          </span>
          <ArrowRightIcon
            aria-hidden="true"
            className="size-7 transition-transform group-hover:translate-x-1"
          />
        </button>
        <div className="grid grid-cols-2 gap-3 max-[400px]:grid-cols-1">
          <MenuTile
            title={
              tutorialProgress && nextLesson >= 0 ? "Resume tutorial" : "Tutorial"
            }
            detail={
              nextLesson > 0
                ? `Next: ${lessons[nextLesson]}`
                : "Six short missions"
            }
            onClick={() => location.assign(lessonURL(Math.max(0, nextLesson)))}
          >
            <LessonPips progress={tutorialProgress} />
          </MenuTile>
          <MenuTile
            title="Play a friend"
            detail="Invite a friend or an AI agent with one link"
            onClick={() => setStage({ kind: "setup" })}
          />
        </div>
      </div>
    ) : stage.kind === "local" ? (
      <LocalSetup custom={custom} onCustom={setCustom} onBack={backToMenu} />
    ) : (
      <div className="grid gap-6">
        <PanelHead
          eyebrow={code ? "Private match" : "Online · two players"}
          title={code ? "You’ve been invited" : "Play a friend"}
          tone={code ? "text-vermilion" : "text-ivory"}
        >
          {code
            ? "Join your opponent’s private match. Each turn starts when you both have sent your orders."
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
                className={`${ui.field} placeholder:text-ivory/35`}
              />
            </div>
            {!code && (
              <Collapsible className="group border border-ivory/15 bg-ink-deep">
                <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between px-3 py-2.5 font-display text-[15px] font-semibold tracking-[0.1em] uppercase text-ivory hover:bg-ivory/5">
                  <span className="flex items-baseline gap-3">
                    Map settings
                    <span className="font-sans text-[12px] font-normal tracking-normal normal-case text-ivory/50">
                      Compact · {startingMap.ports} ports
                    </span>
                  </span>
                  <ChevronDownIcon className="size-4 text-ivory/60 transition-transform group-data-[state=open]:rotate-180" />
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
          <p
            role="status"
            className={`${ui.notice} flex items-center gap-2.5`}
          >
            <span
              aria-hidden="true"
              className="size-[7px] shrink-0 rounded-full bg-teal motion-safe:animate-[beacon_1.2s_ease-in-out_infinite]"
            />
            Connecting…
          </p>
        )}
        {stage.kind === "waiting" && <Invite link={stage.invite} />}
        {stage.kind === "failed" && (
          <p
            role="alert"
            className="border-l-2 border-vermilion bg-vermilion/10 py-2 pr-3 pl-3 text-[14.5px] leading-normal text-[#ffb39f]"
          >
            {stage.message}
          </p>
        )}
        <BackButton onBack={backToMenu} />
        <p
          className={`border-t border-ivory/15 pt-4 text-[12.5px] leading-normal ${
            stage.kind === "waiting" ? "text-teal/80" : "text-ivory/50"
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

  // Each stage gets its own painted plate; the menu card sits on its quiet side.
  const plate: Plate =
    stage.kind === "home"
      ? "fleet"
      : stage.kind === "local"
        ? "breakwater"
        : code
          ? "escort"
          : "sunwing";
  const side = plates[plate].side;
  const far = side === "left" ? "lg:right-8" : "lg:left-8";
  const wide = stage.kind === "local" && custom;

  return (
    <main
      id="lobby"
      aria-labelledby="lobbyTitle"
      className="relative min-h-dvh bg-ink font-sans text-ivory antialiased"
    >
      <header className="relative z-10 flex h-16 items-center justify-between gap-4 border-b-[3px] border-vermilion bg-ink px-5 sm:px-8">
        <h1
          id="lobbyTitle"
          className="flex items-center gap-3 font-display text-[28px] font-bold uppercase leading-none tracking-[0.08em] text-ivory"
        >
          <Seal />
          Tidefront
        </h1>
        <div className="flex items-center gap-6">
          <p className="font-display text-[13px] font-semibold tracking-[0.2em] text-ivory/55 uppercase max-md:hidden">
            Turn-based naval strategy
          </p>
          {home && (
            <button
              type="button"
              onClick={showGuide}
              aria-controls={guideId}
              className="cursor-pointer border border-ivory/30 px-3 py-1.5 font-display text-[14px] font-semibold tracking-[0.14em] text-ivory uppercase transition-colors hover:border-vermilion hover:bg-vermilion hover:text-ink"
            >
              How to play
            </button>
          )}
        </div>
      </header>

      {/* The plate fills the first screen almost uncropped; the menu is a
          solid ink card on the plate's quiet side. */}
      <div className="relative isolate flex flex-col lg:block lg:h-[calc(100dvh-4rem)] lg:min-h-[640px]">
        <div className="relative aspect-[1456/816] w-full overflow-hidden bg-ink-deep lg:absolute lg:inset-0 lg:aspect-auto">
          <TitleArt plate={plate} />
          {/* A soft ink wash on the card's side keeps the plate's edge from
              fighting the card, without dimming the subject. */}
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-y-0 hidden w-[46%] from-ink/70 to-transparent lg:block ${side === "left" ? "left-0 bg-gradient-to-r" : "right-0 bg-gradient-to-l"}`}
          />
          <p
            aria-hidden="true"
            lang="ja"
            className={`absolute top-6 hidden bg-ink px-2 py-3 font-serif text-[15px] font-semibold tracking-[0.45em] text-ivory [writing-mode:vertical-rl] lg:block ${side === "left" ? "right-8" : "left-8"}`}
          >
            潮の前線
          </p>
          <div className={`absolute bottom-8 hidden lg:block ${far}`}>
            <PlateCaption plate={plate} />
          </div>
        </div>

        <div
          className={`relative w-full bg-ink shadow-[0_30px_60px_-20px_#000a] lg:absolute lg:inset-y-8 lg:my-auto lg:h-fit lg:max-h-[calc(100%-4rem)] lg:overflow-y-auto lg:[scrollbar-width:thin] ${wide ? "lg:w-[min(820px,calc(100%-4rem))]" : "lg:w-[490px]"} ${side === "left" ? "lg:left-8" : "lg:right-8"}`}
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[3px] bg-vermilion max-lg:hidden"
          />
          <div
            className={`grid gap-7 px-5 py-8 sm:px-8 lg:px-9 ${wide ? "lg:py-7" : "lg:py-9"}`}
          >
            {home && (
              <div className="grid gap-4">
                <span className={ui.eyebrow}>{missions.domination.title}</span>
                <p className="font-display text-[min(11vw,54px)] lg:text-[46px] font-bold uppercase leading-[0.88] tracking-[0.005em]">
                  <span className="block text-ivory">Hold the ports.</span>
                  <span className="block text-vermilion">
                    Keep the lanes open.
                  </span>
                </p>
                <p className="max-w-[44ch] text-[15px] leading-relaxed text-ivory/80 text-pretty">
                  Lead a fleet across a fogged archipelago. Capture star ports,
                  keep their supply lanes open and reach 100 points first.
                </p>
              </div>
            )}
            <section aria-label="Play" className="w-full">
              {panel}
            </section>
            {home && (
              <ul className="m-0 flex list-none flex-wrap justify-between gap-x-4 gap-y-1.5 border-t border-ivory/15 p-0 pt-4 text-[12.5px] whitespace-nowrap text-ivory/55">
                {[
                  "Simultaneous turns",
                  "Three victory modes",
                  "AI agents welcome",
                ].map((fact) => (
                  <li key={fact} className="flex items-center gap-2">
                    <span aria-hidden="true" className="size-1 bg-teal" />
                    {fact}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
      {home && <FieldGuide id={guideId} />}
    </main>
  );
}
