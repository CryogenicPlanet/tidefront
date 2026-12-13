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
import { TitleArt } from "./TitleArt";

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
  label: "text-[13px] font-normal text-mist",
  field: "h-10 bg-abyss/60 text-[14px] md:text-[14px]",
  primary:
    "h-12 w-full font-display text-[21px] font-semibold tracking-[0.01em] hover:bg-brass-soft",
  link: "text-[14px] text-mist underline decoration-rule-strong underline-offset-4 transition-colors hover:text-foam hover:decoration-mist",
  notice: "text-[13.5px] leading-normal text-brass",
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
        className="cursor-pointer text-[14px] leading-snug font-normal text-foam"
      >
        {label}
      </Label>
    </div>
  );
}

function HexMark({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 20 22"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d="M10 0L19.5 5.5V16.5L10 22L0.5 16.5V5.5Z" />
    </svg>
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
  tone = "text-foam",
  children,
}: {
  title: string;
  tone?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <h2
        className={`font-display text-[30px] font-semibold leading-none ${tone}`}
      >
        {title}
      </h2>
      <p className="text-[14.5px] leading-relaxed text-mist text-pretty">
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
          className="grid grid-cols-2 gap-1 rounded-xl border border-rule bg-abyss/70 p-1"
        >
          {["First game", "Custom game"].map((name, i) => (
            <Button
              key={name}
              type="button"
              variant="ghost"
              aria-pressed={custom === !!i}
              className="h-10 text-mist aria-pressed:bg-deck aria-pressed:text-foam aria-pressed:shadow-sm"
              onClick={() => setCustom(!!i)}
            >
              {name}
            </Button>
          ))}
        </div>
        {!custom && (
          <div className="grid gap-2">
            <strong className="font-display text-[22px] text-foam">
              Archipelago Domination
            </strong>
            <p className="text-sm leading-relaxed text-mist">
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
              className="h-10 px-4"
            >
              Roll
            </Button>
          </div>
          <div className="grid gap-3 rounded-lg border border-rule bg-deck/50 p-3">
            <CheckField
              label="Fleet trials"
              name="trials"
              onChange={setTrials}
              defaultChecked
            />
            <p className="m-0 text-[13px] leading-relaxed text-mist">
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
          className="h-10 border-brass/60 px-4 text-brass hover:bg-brass/10 hover:text-brass"
        >
          Copy invite
        </Button>
      </div>
      <p role="status" className={`${ui.notice} flex items-center gap-2.5`}>
        <span
          aria-hidden="true"
          className="size-[7px] shrink-0 rounded-full bg-brass motion-safe:animate-[beacon_2.4s_ease-in-out_infinite]"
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
  onClick,
}: {
  title: string;
  detail: string;
  mark: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="group grid w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 rounded-md px-4 py-4 text-left transition-colors hover:bg-deck"
    >
      <HexMark
        className={`mt-[5px] size-[15px] ${mark} transition-transform group-hover:scale-110`}
      />
      <span className="grid gap-1.5">
        <span className="font-display text-[28px] font-semibold leading-none text-foam">
          {title}
        </span>
        <span className="text-[14px] leading-snug text-mist">{detail}</span>
      </span>
    </button>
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
      <div className="grid gap-1">
        <MenuChoice
          title={
            tutorialProgress && nextLesson >= 0 ? "Resume tutorial" : "Tutorial"
          }
          detail={
            nextLesson > 0
              ? lessons[nextLesson]
              : "Learn by playing six short missions."
          }
          mark="fill-brass"
          onClick={() => location.assign(lessonURL(Math.max(0, nextLesson)))}
        />
        <div className="mx-4 h-px bg-rule" />
        <MenuChoice
          title="Play solo"
          detail="Against the computer, on a map you set up."
          mark="fill-brass"
          onClick={() => setStage({ kind: "local" })}
        />
        <div className="mx-4 h-px bg-rule" />
        <MenuChoice
          title="Play a friend"
          detail="Invite a friend or an AI agent with one link."
          mark="fill-coral"
          onClick={() => setStage({ kind: "setup" })}
        />
      </div>
    ) : stage.kind === "local" ? (
      <LocalSetup onBack={backToMenu} />
    ) : (
      <div className="grid gap-6">
        <PanelHead
          title={code ? "You’ve been invited" : "Play a friend"}
          tone={code ? "text-coral" : "text-foam"}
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
                className={`${ui.field} placeholder:text-haze`}
              />
            </div>
            {!code && (
              <Collapsible className="group rounded-md border border-rule">
                <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between rounded-md px-3 py-2.5 text-[14px] text-foam hover:bg-deck/60">
                  Map settings
                  <ChevronDownIcon className="size-4 text-mist transition-transform group-data-[state=open]:rotate-180" />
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
          <p role="alert" className="text-[14.5px] leading-normal text-coral">
            {stage.message}
          </p>
        )}
        <BackButton onBack={backToMenu} />
        <p
          className={`border-t border-rule pt-4 text-[12.5px] leading-normal ${
            stage.kind === "waiting" ? "text-brass/80" : "text-haze"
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

  return (
    <main
      id="lobby"
      aria-labelledby="lobbyTitle"
      className="flex min-h-dvh flex-col bg-abyss px-3 pb-3 font-sans text-foam antialiased sm:px-6 sm:pb-6"
    >
      {/* Header and hero fill the first screen, so the guide never pushes the menu down. */}
      <div className="flex min-h-[calc(100dvh-0.75rem)] flex-1 flex-col sm:min-h-[calc(100dvh-1.5rem)]">
        <div className="flex h-14 shrink-0 items-center justify-between px-1 sm:h-16">
          <h1
            id="lobbyTitle"
            className="flex items-center gap-2.5 font-display text-[24px] font-bold leading-none tracking-[0.01em] text-foam"
          >
            <HexMark className="size-[17px] fill-brass" />
            Tidefront
          </h1>
          <div className="flex items-center gap-5">
            <p className="text-[13px] text-haze max-sm:hidden">
              Turn-based naval strategy
            </p>
            {home && (
              <button
                type="button"
                onClick={showGuide}
                aria-controls={guideId}
                className={`${ui.link} cursor-pointer`}
              >
                How to play
              </button>
            )}
          </div>
        </div>

        <div className="relative isolate flex flex-1 flex-col overflow-hidden rounded-xl border border-rule bg-hull">
          <div className="relative h-[32svh] min-h-[150px] shrink-0 [mask-image:linear-gradient(#000_70%,transparent)] lg:absolute lg:inset-0 lg:h-auto lg:[mask-image:linear-gradient(#000_32%,transparent_81%)]">
            <TitleArt />
          </div>

          <div className="relative -mt-10 grid grid-cols-1 gap-6 lg:mt-auto p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(340px,400px)] lg:items-end lg:gap-12 lg:p-12">
            <div
              className={`min-w-0 max-w-[680px] gap-4 ${home ? "grid" : "hidden lg:grid"}`}
            >
              {home && (
                <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-[11.5px] font-medium tracking-[0.12em] text-brass uppercase">
                    {missions.domination.title}
                  </span>
                  <span className="text-[12.5px] text-haze">
                    Crown Island and Trading League in solo
                  </span>
                </p>
              )}
              <p className="font-display text-[min(9vw,68px)] lg:text-[min(5vw,76px)] font-bold leading-[0.92] tracking-[-0.005em] text-foam">
                <span className="block whitespace-nowrap">Hold the ports.</span>
                <span className="block whitespace-nowrap">
                  Keep the lanes open.
                </span>
              </p>
              <p className="max-w-[44ch] text-[16px] leading-relaxed text-mist text-pretty">
                Choose how to score in solo play. Reach 100 points or hold the
                enemy capital for three turns.
              </p>
            </div>

            <section
              aria-label="Play"
              className={`w-full rounded-lg border border-rule bg-hull/90 shadow-[0_30px_70px_-30px_#000a] backdrop-blur-md ${home ? "p-2" : "p-6"}`}
            >
              {panel}
            </section>
          </div>
        </div>
      </div>
      {home && <FieldGuide id={guideId} />}
    </main>
  );
}
