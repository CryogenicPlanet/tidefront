import { lessonURL, lessons } from "../game/tutorial";
import { completedLessons } from "../client/Tutorial";
import { connectRoom, seatKey, newToken, savedSeat } from "./connection";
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
import { localModes, formats, expeditionHoldTurns, crownRules, type Format } from "../game/experiments";
import type { Reply } from "./duel";
import { FieldGuide } from "./FieldGuide";
import { GameShot, airShots, fleetShots, type Shot } from "./GameArt";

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

function MapSettings({ children, onMode }: { children?: ReactNode; onMode?: (format: Format) => void }) {
  const soloModes = !!children && localModes(location.hostname);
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
    if (children)
      presets.push({
        value: "grand",
        title: "Grand",
        dimensions: "161 × 97",
        ports: defaults.ports,
      });
  }
  const fields = (
    <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-x-3 gap-y-4">
      {trade ? <div className="text-sm text-parch">9 ports · 2 passages per side</div> : <SelectField
        key={size}
        label="Ports"
        name="ports"
        defaultValue={String(ports)}
        onChange={(value) => setPorts(Number(value))}
        options={portCounts(size).map((n) => ({
          value: String(n),
          label: String(n),
        }))}
      />}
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
      {expedition ? <div className="text-sm text-brass">Expedition · {2 * expeditionRadius + 1} × {2 * expeditionRadius + 1} · 13 ports · Full fleet</div> :
      <fieldset className="m-0 grid min-w-0 grid-cols-2 gap-2 border-0 p-0">
        <legend className={ui.label + " mb-2 p-0"}>Map size</legend>
        {presets.map((p) => (
          <label
            key={p.value}
            className="relative grid cursor-pointer rounded-md border border-parch/20 bg-sea-deep/60 px-3 py-3 hover:border-parch/50 has-[:checked]:border-star has-[:checked]:bg-star/10 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-parch"
          >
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
              {p.dimensions} · {trade ? 9 : size === p.value ? ports : p.ports} ports
            </span>
          </label>
        ))}
      </fieldset>}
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
              {soloModes && <VictoryRules onFormat={value => { setFormat(value); onMode?.(value); }} />}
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

const victoryRules: ReadonlyArray<{ value: Format; blurb: string }> = [
  { value: "domination", blurb: "Hold supplied star ports. First to 100 VP." },
  { value: "crown", blurb: `Guard the central port. Open routes earn ${crownRules.base}–${crownRules.cap} VP per turn. First to ${crownRules.target} VP.` },
  { value: "expedition", blurb: `Lead a distant carrier group. Keep Meridian supplied for ${expeditionHoldTurns} turns.` },
  { value: "annihilation", blurb: "Take every rival port and destroy the last surviving unit." },
  { value: "trade", blurb: "Nine ports. Hold the deep-water passes to keep trade flowing." },
];

/** Victory rules as a radio list, so each choice explains itself. */
function VictoryRules({ onFormat }: { onFormat: (format: Format) => void }) {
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
            onChange={() => onFormat(rule.value)}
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

function LocalSetup({ onBack }: { onBack: () => void }) {
  const local = localModes(location.hostname);
  const [mode, setMode] = useState<Format>("domination");
  const [trials, setTrials] = useState(true);
  const [seed, setSeed] = useState("");

  return (
    <div className="grid gap-5">
      <PanelHead title="Play solo">
        {local
          ? "Choose a map and play against the computer."
          : "Hold supplied star ports in Archipelago Domination. First to 100 VP wins."}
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
          if (fields.has("trials") || mode === "expedition") {
            params.set("trials", "1");
            params.set("rail", String(fields.get("rail") ?? "standard"));
          }
          if (matchMedia("(pointer: coarse)").matches) params.set("guided", "1");
          params.set("layout", String(fields.get("layout")));
          params.set(
            "format",
            local ? String(fields.get("format")) : "domination",
          );
          if (params.get("format") === "expedition") {
            for (const key of ["size","ports","sea","variation","islets","rough"]) params.delete(key);
            params.set("trials", "1");
            params.set("layout", "atolls");
          }
          location.search = params.toString();
        }}
      >
        <MapSettings onMode={setMode}>
          <div className="grid min-w-0 content-start gap-4">
            {mode !== "expedition" && <SelectField
              label="Island shape"
              name="layout"
              defaultValue="classic"
              options={[
                { value: "classic", label: "Archipelago" },
                { value: "fjords", label: "Fjords" },
                { value: "atolls", label: "Atolls" },
                { value: "canal", label: "Twin Locks canal" },
              ]}
            />}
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
            <CheckField
              label="Show objectives and capitals through fog"
              name="markers"
              defaultChecked={defaults.markers}
            />
            <div className="grid gap-2.5 rounded-md border border-parch/12 bg-sea-deep/60 p-3">
              {mode === "expedition" ? <p className="text-sm text-parch">A level 4 capital and two nearby ports fund your fleet. Protect the forward port and send reinforcements to Meridian.</p> : <>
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
              </>}
              {(trials || mode === "expedition") && (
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
    input.current?.select();
    try {
      await navigator.clipboard.writeText(link);
      setNotice("Link copied. Waiting for your opponent.");
    } catch {
      setNotice("Select the link above and copy it.");
    }
  }

  return (
    <div className="grid gap-3 rounded-[4px] border border-shoal/35 bg-shoal/[0.06] p-4">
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
          className={`h-1.5 w-3 rounded-none ${progress & (1 << i) ? "bg-shoal" : "bg-parch/15"}`}
        />
      ))}
    </span>
  );
}

/** The wordmark: the squadron crest, a gold-edged shield with stars and wings. */
function Wordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <svg
        aria-hidden="true"
        viewBox="0 0 160 192"
        className="h-[30px] w-[25px] shrink-0"
      >
        <defs>
          <linearGradient id="tfCrestGold" x2=".3" y2="1">
            <stop stopColor="#fff0ae" />
            <stop offset=".48" stopColor="#eab854" />
            <stop offset=".78" stopColor="#ffdb84" />
            <stop offset="1" stopColor="#d0933e" />
          </linearGradient>
          <path id="tfCrestShield" d="M6 6H154V98Q154 160 80 186Q6 160 6 98Z" />
          <path
            id="tfCrestStar"
            d="M0 -12L2 -2L9 0L2 2L0 12L-2 2L-9 0L-2 -2Z"
          />
        </defs>
        <use
          href="#tfCrestShield"
          fill="#081828"
          stroke="#06111c"
          strokeWidth="10"
        />
        <use
          href="#tfCrestShield"
          fill="none"
          stroke="url(#tfCrestGold)"
          strokeWidth="5"
        />
        <g fill="url(#tfCrestGold)">
          <path
            d="M13 13H147V96Q147 149 80 177Q13 149 13 96Z"
            fill="none"
            stroke="#ffd77c"
            strokeWidth="1.7"
          />
          <use href="#tfCrestStar" transform="translate(80 32)" />
          <use href="#tfCrestStar" transform="translate(45 32) scale(.58)" />
          <use href="#tfCrestStar" transform="translate(115 32) scale(.58)" />
          <path d="M22 31H33V33H22ZM127 31H138V33H127Z" />
          <path d="M80 49L93 98L138 66L133 84L84 117L80 89L76 117L27 84L22 66L67 98Z" />
          <path d="M25 93L71 121Q52 111 28 105ZM135 93L89 121Q108 111 132 105Z" />
          <path d="M31 113Q48 105 80 124Q112 105 129 113Q108 115 80 139Q52 115 31 113" />
          <path d="M42 127Q59 128 80 145Q101 128 118 127Q95 138 80 155Q65 138 42 127" />
          <path fill="#ee7640" d="M80 158L84 162L80 166L76 162Z" />
        </g>
      </svg>
      <span className="font-serif text-[24px] leading-none tracking-[-0.01em] text-parch">
        Tidefront
      </span>
    </span>
  );
}

/** True when the visitor asked the system for less motion. */
function useCalm(): boolean {
  const [calm, setCalm] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setCalm(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return calm;
}

/** The trailer's chase shot, rendered by the game: a jet over the strike. */
function HeroFilm() {
  const calm = useCalm();
  return calm ? (
    <img
      src="/assets/game/hero-dive.webp"
      alt="A fighter jet climbs away from a burning ship over the archipelago"
      width={1600}
      height={900}
      fetchPriority="high"
      className="absolute inset-0 size-full object-cover object-[55%_60%]"
    />
  ) : (
    <video
      src="/assets/game/hero-dive.mp4"
      poster="/assets/game/hero-dive.webp"
      aria-label="A fighter jet climbs away from a burning ship over the archipelago"
      autoPlay
      muted
      loop
      playsInline
      preload="auto"
      className="absolute inset-0 size-full object-cover object-[55%_60%]"
    />
  );
}

/** Gold corner brackets, the same frame the menu buttons wear. */
function Brackets() {
  const corner = "pointer-events-none absolute size-4 border-star/80";
  return (
    <>
      <span aria-hidden="true" className={`${corner} top-2 left-2 border-t-2 border-l-2`} />
      <span aria-hidden="true" className={`${corner} top-2 right-2 border-t-2 border-r-2`} />
      <span aria-hidden="true" className={`${corner} bottom-2 left-2 border-b-2 border-l-2`} />
      <span aria-hidden="true" className={`${corner} right-2 bottom-2 border-r-2 border-b-2`} />
    </>
  );
}

const reel = [
  { clip: "missile", label: "Over the ridge", alt: "A cruiser fires a missile that arcs over an island and hits a carrier" },
  { clip: "broadside", label: "Point blank", alt: "A destroyer's guns hit a ship at close range" },
  { clip: "torpedo", label: "Torpedo hit", alt: "A torpedo hits a destroyer near the coast" },
  { clip: "fleet", label: "Contacts ahead", alt: "A destroyer fires down a line of enemy boats at the edge of the fog" },
] as const;

/** One looping clip that plays only while it is on screen. */
function ReelClip({ clip, label, alt }: (typeof reel)[number]) {
  const calm = useCalm();
  const video = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = video.current;
    if (!el || calm) return;
    const watch = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) void el.play().catch(() => undefined);
      else el.pause();
    }, { threshold: 0.35 });
    watch.observe(el);
    return () => watch.disconnect();
  }, [calm]);
  return (
    <figure
      className="group relative m-0 aspect-[16/9] overflow-hidden bg-sea-deep shadow-[0_30px_60px_-30px_#000]"
    >
      <video
        ref={video}
        src={`/assets/game/reel-${clip}.mp4`}
        poster={`/assets/game/reel-${clip}.webp`}
        aria-label={alt}
        muted
        loop
        playsInline
        preload="none"
        className="absolute inset-0 size-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
      />
      <span
        aria-hidden="true"
        className="absolute inset-0 bg-[linear-gradient(to_top,#07121ad9_0%,transparent_45%)]"
      />
      <Brackets />
      <figcaption
        className="absolute bottom-5 left-6 font-display text-[clamp(26px,2.8vw,40px)] leading-none font-bold tracking-[0.04em] text-parch uppercase [text-shadow:0_2px_18px_#07121a]"
      >
        {label}
      </figcaption>
    </figure>
  );
}

/** The combat, shown rather than described: real clips from the game. */
function CombatReel() {
  return (
    <section aria-labelledby="reelTitle" className="grid gap-6">
      <h2
        id="reelTitle"
        className="m-0 font-display text-[clamp(40px,6vw,88px)] leading-[0.9] font-bold tracking-[0.01em] text-parch uppercase"
      >
        Enemy <span className="text-star">in sight</span>
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {reel.map((item) => (
          <ReelClip key={item.clip} {...item} />
        ))}
      </div>
    </section>
  );
}

/** The main fleet: art first, a few words each. Not every unit, just the core. */
// On phones the last card takes a full row, so the battleship goes last.
const hulls: ReadonlyArray<{
  kind: (typeof fleetShots)[number]["kind"];
  role: string;
  short?: string;
}> = [
  { kind: "carrier", role: "Mobile airfield" },
  { kind: "destroyer", role: "Hunts submarines" },
  { kind: "cruiser", role: "Cruise missiles" },
  { kind: "submarine", role: "Hunter-killer" },
  { kind: "battleship", role: "Railgun line shots (AOE)", short: "Railgun (AOE)" },
];

const wing = [
  { kind: "fighter", role: "Scout, strike, intercept" },
  { kind: "interceptor", role: "Escorts and air cover" },
  { kind: "bomber", role: "Long-range strategic strike" },
] as const;

function UnitCard({
  name,
  role,
  short,
  src,
  wide = false,
}: {
  name: string;
  role: string;
  short?: string | undefined;
  src: string;
  wide?: boolean;
}) {
  return (
    <li
      className={`relative overflow-hidden bg-sea-deep ${wide ? "" : "max-md:last:odd:col-span-2"}`}
    >
      <img
        src={src}
        alt={`${name} in Tidefront`}
        width={800}
        height={600}
        loading="lazy"
        decoding="async"
        className={`block h-auto w-full object-cover ${wide ? "aspect-[16/9]" : "aspect-[4/3]"}`}
      />
      <span
        aria-hidden="true"
        className="absolute inset-0 bg-[linear-gradient(to_top,#07121ae6_0%,transparent_55%)] max-sm:hidden"
      />
      <div className="grid gap-0.5 px-3 pt-2.5 pb-3 sm:absolute sm:inset-x-4 sm:bottom-3.5 sm:p-0">
        <h3
          className={`m-0 font-display leading-none font-bold tracking-[0.03em] text-parch uppercase ${wide ? "text-[clamp(26px,2.2vw,34px)]" : "text-[clamp(22px,1.9vw,28px)]"}`}
        >
          {name}
        </h3>
        <p className="m-0 truncate text-[12px] text-parch/75 sm:text-[13px]">
          {short ? (
            <>
              <span className="sm:hidden">{short}</span>
              <span className="max-sm:hidden">{role}</span>
            </>
          ) : (
            role
          )}
        </p>
      </div>
    </li>
  );
}

function Fleet() {
  const label =
    "m-0 text-[12px] font-semibold tracking-[0.2em] text-star uppercase";
  return (
    <section aria-labelledby="fleetTitle" className="grid gap-6">
      <h2
        id="fleetTitle"
        className="m-0 font-display text-[clamp(40px,6vw,88px)] leading-[0.9] font-bold tracking-[0.01em] text-parch uppercase"
      >
        Under your command
      </h2>
      <p className={label}>At sea</p>
      <ul className="m-0 -mt-3 grid list-none grid-cols-2 gap-3 p-0 md:grid-cols-3 lg:grid-cols-5">
        {hulls.map((hull) => {
          const ship = fleetShots.find((s) => s.kind === hull.kind);
          return (
            ship && (
              <UnitCard key={hull.kind} name={ship.name} role={hull.role} short={hull.short} src={ship.src} />
            )
          );
        })}
      </ul>
      <p className={label}>In the air</p>
      <ul className="m-0 -mt-3 grid list-none gap-3 p-0 sm:grid-cols-3">
        {wing.map((plane) => {
          const art = airShots.find((a) => a.kind === plane.kind);
          return (
            art && (
              <UnitCard key={plane.kind} name={art.name} role={plane.role} src={art.src} wide />
            )
          );
        })}
      </ul>
    </section>
  );
}

const agentPrompt =
  "Play this Tidefront match as my opponent. Read /llms.txt on the invite origin, claim the guest seat, and keep playing until the match ends.";

/** Hosting for an AI agent: the exact prompt to paste with the invite. */
function AgentPrompt({ onHost }: { onHost?: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <section
      aria-labelledby="agentTitle"
      className="relative grid gap-6 border border-parch/12 bg-tide/60 p-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] md:p-10"
    >
      <Brackets />
      <div className="grid content-start gap-3">
        <h2 id="agentTitle" className="m-0 font-display text-[clamp(34px,4vw,56px)] leading-[0.92] font-bold text-parch uppercase">
          Your AI takes the other side
        </h2>
        <p className="text-[15px] leading-relaxed text-parch/70">
          Host a match and paste this prompt with the invite link into your agent.
        </p>
        {onHost ? <button
          type="button"
          onClick={onHost}
          className={`${ui.link} cursor-pointer justify-self-start`}
        >
          Host a match for an agent
        </button> : <a className="text-sm text-star" href="/llms.txt">Read the agent guide ↗</a>}
      </div>
      <div className="grid content-between gap-4 rounded-[4px] border border-parch/12 bg-sea-deep/80 p-4">
        <p className="font-serif text-[17px] leading-relaxed text-parch/90 italic">
          {agentPrompt}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3">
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
  const [stage, setStage] = useState<Stage>(
    failure
      ? { kind: "failed", message: failure }
      : { kind: initialCode ? "setup" : "home" },
  );
  // The room socket while connecting or waiting, so leaving can close it.
  const room = useRef<WebSocket | null>(null);

  const retry = useRef<number | undefined>(undefined);
  const connectionId = useRef(0);
  function closeRoom(leave = false) {
    connectionId.current++;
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
  async function open(request: {
    type: "host" | "join" | "resume";
    token: string;
    code?: string;
    map?: string;
    name?: string;
  }) {
    setStage({ kind: "connecting" });
    const id = ++connectionId.current;
    const socket = await connectRoom(request.code);
    if (connectionId.current !== id) return socket.close();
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
          onClick={() => location.assign(lessonURL(Math.max(0, nextLesson)))}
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
          Reopen the match link in this browser to reconnect. Rooms expire after
          24 hours without a turn.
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

  return <Landing home={home} solo={solo} shot={shot} panel={panel} onHost={() => setStage({ kind: "setup" })} />;
}

export function Landing({ home = true, solo = false, shot = "home", panel, onHost }: {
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
          <div className={`relative aspect-[16/10] w-full overflow-hidden lg:absolute lg:inset-0 lg:aspect-auto ${home ? "max-lg:max-h-[32dvh]" : "max-lg:max-h-[14dvh]"}`}>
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
                <Monitor aria-hidden className="static size-[18px] shrink-0 text-star" strokeWidth={1.7} />
                <span>
                  <strong className="font-semibold text-parch">Best on a desktop.</strong>{" "}
                  Big maps and full orders suit a larger screen. Phone play works too.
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
          <AgentPrompt onHost={onHost} />
        </div>
      )}
      {home && <FieldGuide id={guideId} />}
    </main>
  );
}
