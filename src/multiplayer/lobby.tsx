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

// Lobby-specific treatments layered over the shadcn components.
const ui = {
  label:
    "font-display text-[13px] font-semibold tracking-[0.12em] uppercase text-ivory/65",
  field:
    "h-10 rounded-none border-ivory/20 bg-ink-deep text-ivory text-[14px] md:text-[14px] dark:bg-ink-deep",
  primary:
    "h-13 w-full rounded-none bg-vermilion font-display text-[21px] font-bold tracking-[0.08em] uppercase text-ink shadow-none hover:bg-ivory",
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
  title,
  tone = "text-ivory",
  children,
}: {
  title: string;
  tone?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-3 border-b border-ivory/15 pb-5">
      <h2
        className={`font-display text-[40px] font-bold uppercase leading-[0.9] tracking-[0.01em] ${tone}`}
      >
        {title}
      </h2>
      <p className="text-[14.5px] leading-relaxed text-ivory/75 text-pretty">
        {children}
      </p>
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

function LocalSetup({ onBack }: { onBack: () => void }) {
  const [custom, setCustom] = useState(false);
  const [trials, setTrials] = useState(true);
  const [seed, setSeed] = useState(randomSeed);

  return (
    <div className="grid gap-6">
      <PanelHead title="Play solo">
        Play against the computer. Plan your moves, then end the turn to see
        both fleets move.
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
        <div
          role="group"
          aria-label="Game setup"
          className="grid grid-cols-2 gap-1 border border-ivory/15 bg-ink-deep p-1"
        >
          {["First game", "Custom game"].map((name, i) => (
            <Button
              key={name}
              type="button"
              variant="ghost"
              aria-pressed={custom === !!i}
              className="h-10 rounded-none font-display text-[16px] tracking-[0.06em] uppercase text-ivory/60 hover:bg-ivory/5 hover:text-ivory aria-pressed:bg-ivory aria-pressed:text-ink aria-pressed:hover:bg-ivory aria-pressed:hover:text-ink"
              onClick={() => setCustom(!!i)}
            >
              {name}
            </Button>
          ))}
        </div>
        {!custom && (
          <div className="grid gap-2">
            <strong className="font-display text-[22px] text-ivory">
              Archipelago Domination
            </strong>
            <p className="text-sm leading-relaxed text-ivory/70">
              Start on a compact map with {startingMap.ports} ports and all five
              ★ objectives marked. Learn to move and capture with a simpler set
              of controls. Open More orders any time.
            </p>
            <a className={ui.link + " justify-self-start"} href={lessonURL(0)}>
              Practice moving a ship in the tutorial
            </a>
          </div>
        )}
        <fieldset
          disabled={!custom}
          className={custom ? "m-0 grid min-w-0 gap-5 border-0 p-0" : "hidden"}
        >
          <div className="grid grid-cols-2 gap-3">
            <SelectField
              label="Victory rules"
              name="format"
              defaultValue="domination"
              options={[
                { value: "domination", label: "Domination" },
                { value: "crown", label: "Crown Island" },
                { value: "trade", label: "Trading League" },
              ]}
            />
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
          </div>
          <MapSettings solo />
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
              className="h-10 rounded-none border-ivory/25 bg-transparent px-4 font-display text-[16px] tracking-[0.06em] uppercase text-ivory hover:bg-ivory/10 hover:text-ivory"
            >
              Roll
            </Button>
          </div>
          <div className="grid gap-3 border-l-2 border-teal bg-ivory/[0.04] p-3">
            <CheckField
              label="Fleet trials"
              name="trials"
              onChange={setTrials}
              defaultChecked
            />
            <p className="m-0 text-[13px] leading-relaxed text-ivory/70">
              Start with a frigate, destroyer, carrier, cruiser and submarine.
              At level 4, build battleships with a Shipyard or stealth bombers
              with Airfield works.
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
          <CheckField
            label="Show objectives and capitals through fog"
            name="markers"
            defaultChecked={defaults.markers}
          />
        </fieldset>
        <Button type="submit" className={`${ui.primary} mt-1`}>
          Start game
        </Button>
      </form>
      <BackButton onBack={onBack} />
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
    <div className="grid gap-3">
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
          className="h-10 rounded-none border-teal/60 bg-transparent px-4 font-display text-[16px] tracking-[0.06em] uppercase text-teal hover:bg-teal/10 hover:text-teal"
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

function MenuChoice({
  title,
  detail,
  mark,
  index,
  onClick,
}: {
  title: string;
  detail: string;
  mark: string;
  index: number;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="group grid w-full cursor-pointer grid-cols-[2.25rem_minmax(0,1fr)_auto] items-baseline gap-x-3 border-t border-ivory/15 py-5 text-left transition-colors first:border-t-0 hover:bg-ivory/[0.03]"
    >
      <span
        aria-hidden="true"
        className={`font-display text-[15px] font-semibold tracking-[0.08em] tabular-nums ${mark}`}
      >
        {String(index).padStart(2, "0")}
      </span>
      <span className="grid gap-1.5">
        <span className="font-display text-[34px] font-bold uppercase leading-[0.9] tracking-[0.01em] text-ivory transition-colors group-hover:text-vermilion sm:text-[38px]">
          {title}
        </span>
        <span className="text-[14px] leading-snug text-ivory/70">{detail}</span>
      </span>
      <span
        aria-hidden="true"
        className="self-center font-display text-[24px] text-ivory/30 transition-[color,translate] group-hover:translate-x-1 group-hover:text-vermilion"
      >
        →
      </span>
    </button>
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
      <div className="grid border-t border-ivory/15">
        <MenuChoice
          title={
            tutorialProgress && nextLesson >= 0 ? "Resume tutorial" : "Tutorial"
          }
          detail={
            nextLesson > 0
              ? lessons[nextLesson]
              : "Learn by playing six short missions."
          }
          mark="text-teal"
          index={1}
          onClick={() => location.assign(lessonURL(Math.max(0, nextLesson)))}
        />
        <MenuChoice
          title="Play solo"
          detail="Against the computer, on a map you set up."
          mark="text-teal"
          index={2}
          onClick={() => setStage({ kind: "local" })}
        />
        <MenuChoice
          title="Play a friend"
          detail="Invite a friend or an AI agent with one link."
          mark="text-vermilion"
          index={3}
          onClick={() => setStage({ kind: "setup" })}
        />
      </div>
    ) : stage.kind === "local" ? (
      <LocalSetup onBack={backToMenu} />
    ) : (
      <div className="grid gap-6">
        <PanelHead
          title={code ? "You’ve been invited" : "Play a friend"}
          tone={code ? "text-vermilion" : "text-ivory"}
        >
          {code
            ? "Join your opponent’s private match."
            : "Each turn starts when both players have sent their orders."}
        </PanelHead>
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
              <Collapsible className="group border border-ivory/15">
                <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between px-3 py-2.5 font-display text-[15px] font-semibold tracking-[0.1em] uppercase text-ivory hover:bg-ivory/5">
                  Map settings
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
          <p role="status" className={ui.notice}>
            Connecting…
          </p>
        )}
        {stage.kind === "waiting" && <Invite link={stage.invite} />}
        {stage.kind === "failed" && (
          <p
            role="alert"
            className="border-l-2 border-vermilion pl-3 text-[14.5px] leading-normal text-vermilion"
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
              className="cursor-pointer font-display text-[14px] font-semibold tracking-[0.14em] text-ivory uppercase underline decoration-vermilion decoration-2 underline-offset-[6px] transition-colors hover:text-vermilion"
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
          className={`relative w-full bg-ink lg:absolute lg:inset-y-8 lg:my-auto lg:h-fit lg:max-h-[calc(100%-4rem)] lg:w-[440px] lg:overflow-y-auto ${side === "left" ? "lg:left-8" : "lg:right-8"}`}
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[3px] bg-vermilion max-lg:hidden"
          />
          <div className="grid gap-7 px-5 py-8 sm:px-8 lg:px-9 lg:py-9">
            {home && (
              <div className="grid gap-4">
                <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-display text-[14px] font-semibold tracking-[0.18em] text-vermilion uppercase">
                    {missions.domination.title}
                  </span>
                  <span className="text-[12.5px] text-ivory/55">
                    Crown Island and Trading League in solo
                  </span>
                </p>
                <p className="font-display text-[min(11vw,52px)] lg:text-[44px] font-bold uppercase leading-[0.9] tracking-[0.005em]">
                  <span className="block text-ivory">Hold the ports.</span>
                  <span className="block text-vermilion">
                    Keep the lanes open.
                  </span>
                </p>
                <p className="max-w-[44ch] text-[15px] leading-relaxed text-ivory/80 text-pretty">
                  Choose how to score in solo play. Reach 100 points or hold the
                  enemy capital for three turns.
                </p>
              </div>
            )}
            <section aria-label="Play" className="w-full">
              {panel}
            </section>
          </div>
        </div>
      </div>
      {home && <FieldGuide id={guideId} />}
    </main>
  );
}
