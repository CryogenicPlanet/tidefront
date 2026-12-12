import { useEffect, useRef, useState, type ReactNode } from "react";
import { defaults } from "../game/archipelago-map";
import type { Reply } from "./duel";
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

// Shared class lists, so every control in the lobby speaks the same language.
const ui = {
  label: "grid gap-1.5 text-[13px] leading-none text-mist",
  field:
    "h-10 w-full min-w-0 rounded-md border border-rule-strong bg-abyss/70 px-3 text-[14px] text-foam outline-none [color-scheme:dark] transition-colors hover:border-haze focus-visible:border-mist",
  toggle: "flex cursor-pointer items-center gap-2.5 text-[14px] text-foam",
  check: "size-4 shrink-0 accent-brass",
  primary:
    "inline-flex h-12 w-full cursor-pointer items-center justify-center rounded-md bg-brass px-6 font-display text-[21px] font-semibold tracking-[0.01em] text-abyss transition-colors hover:bg-brass-soft",
  secondary:
    "inline-flex h-10 shrink-0 cursor-pointer items-center justify-center rounded-md border border-rule-strong px-4 text-[14px] font-medium text-foam transition-colors hover:bg-deck",
  link: "text-[14px] text-mist underline decoration-rule-strong underline-offset-4 transition-colors hover:text-foam hover:decoration-mist",
  notice: "text-[13.5px] leading-normal text-brass",
};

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

function MapSettings() {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-4">
      <label className={ui.label}>
        Map size
        <select name="size" defaultValue={defaults.size} className={ui.field}>
          <option value="large">Large · 97 × 57</option>
          <option value="vast">Vast · 121 × 73</option>
        </select>
      </label>
      <label className={ui.label}>
        Ports
        <select name="ports" defaultValue={defaults.ports} className={ui.field}>
          {[19, 27, 35, 43].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <label className={ui.label}>
        Sea type
        <select name="sea" defaultValue={defaults.sea} className={ui.field}>
          <option value="random">Random</option>
          <option value="ocean">Open ocean</option>
          <option value="ridges">Mountain straits</option>
          <option value="banks">Shallow banks</option>
        </select>
      </label>
      <label className={ui.label}>
        Variation
        <select
          name="variation"
          defaultValue={defaults.variation}
          className={ui.field}
        >
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </select>
      </label>
      <label className={ui.toggle}>
        <input
          type="checkbox"
          name="rough"
          value="1"
          defaultChecked={defaults.rough}
          className={ui.check}
        />
        Irregular coastlines
      </label>
      <label className={ui.toggle}>
        <input
          type="checkbox"
          name="islets"
          value="1"
          defaultChecked={defaults.islets}
          className={ui.check}
        />
        Extra islets
      </label>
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
  const [seed, setSeed] = useState(randomSeed);

  return (
    <div className="grid gap-6">
      <PanelHead title="Play solo">
        Play against the computer. Reuse a seed to sail the same islands again.
      </PanelHead>
      <form
        method="get"
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          const params = new URLSearchParams({ mission: "domination", seed });
          mapParams(event.currentTarget).forEach((value, key) =>
            params.set(key, value),
          );
          params.set(
            "markers",
            new FormData(event.currentTarget).has("markers") ? "1" : "0",
          );
          location.search = params.toString();
        }}
      >
        <MapSettings />
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
          <label className={ui.label}>
            Seed
            <input
              name="seed"
              min="1"
              max="2147483646"
              type="number"
              value={seed}
              onChange={(e) => setSeed(e.target.value)}
              required
              className={`${ui.field} tabular-nums`}
            />
          </label>
          <button
            type="button"
            onClick={() => setSeed(randomSeed())}
            className={ui.secondary}
          >
            Roll
          </button>
        </div>
        <label className={ui.toggle}>
          <input
            type="checkbox"
            name="markers"
            value="1"
            defaultChecked={defaults.markers}
            className={ui.check}
          />
          Show objectives and capitals through fog
        </label>
        <button type="submit" className={`${ui.primary} mt-1`}>
          Start game
        </button>
      </form>
      <BackButton onBack={onBack} />
    </div>
  );
}

function Invite({ link }: { link: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState(
    "Waiting for your opponent. Share this link privately.",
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
        <input
          ref={input}
          id="invite"
          readOnly
          aria-label="Private invite link"
          value={link}
          onClick={(e) => e.currentTarget.select()}
          className={`${ui.field} text-ellipsis`}
        />
        <button
          onClick={copy}
          className={`${ui.secondary} border-brass/60 text-brass hover:bg-brass/10`}
        >
          Copy invite
        </button>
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

  function closeRoom() {
    const socket = room.current;
    room.current = null;
    if (!socket) return;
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

  function backToMenu() {
    closeRoom();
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
      // Private browsing may disable storage. Names still work for this match.
    }
    setStage({ kind: "connecting" });
    const url = new URL("/domination", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(url);
    room.current = socket;
    const timeout = window.setTimeout(() => socket.close(), 8000);
    const fail = (message: string) => {
      clearTimeout(timeout);
      socket.onclose = null;
      socket.close();
      room.current = null;
      setStage({ kind: "failed", message });
    };
    socket.onopen = () =>
      socket.send(
        JSON.stringify(
          code
            ? { type: "join", code, name: player }
            : { type: "host", name: player, map },
        ),
      );
    socket.onclose = () =>
      fail("Connection lost. Start a new room to try again.");
    socket.onmessage = (event) => {
      clearTimeout(timeout);
      const reply: Reply = JSON.parse(event.data);
      switch (reply.type) {
        case "closed":
        case "error":
          fail(reply.message);
          break;
        case "invite": {
          const invite = new URL(location.href);
          invite.hash = reply.code;
          setStage({ kind: "waiting", invite: invite.href });
          break;
        }
        case "state":
          room.current = null;
          onStart(socket, reply);
      }
    };
  }

  const panel =
    stage.kind === "home" ? (
      <div className="grid gap-1">
        <MenuChoice
          title="Play solo"
          detail="Against the computer, on a map you set up."
          mark="fill-brass"
          onClick={() => setStage({ kind: "local" })}
        />
        <div className="mx-4 h-px bg-rule" />
        <MenuChoice
          title="Play a friend"
          detail="A private match. Send them an invite link."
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
        {stage.kind === "setup" && (
          <form
            className="grid gap-5"
            onSubmit={(e) => {
              e.preventDefault();
              connect(e.currentTarget);
            }}
          >
            <label className={ui.label}>
              Display name
              <input
                id="playerName"
                autoComplete="nickname"
                maxLength={18}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={code ? "East" : "West"}
                className={`${ui.field} placeholder:text-haze`}
              />
            </label>
            {!code && (
              <details className="group rounded-md border border-rule open:pb-4">
                <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2.5 text-[14px] text-foam [&::-webkit-details-marker]:hidden">
                  Map settings
                  <span
                    aria-hidden="true"
                    className="text-mist transition-transform group-open:rotate-45"
                  >
                    +
                  </span>
                </summary>
                <div className="px-3 pt-2">
                  <MapSettings />
                </div>
              </details>
            )}
            <button type="submit" className={ui.primary}>
              {code ? "Join private match" : "Host private match"}
            </button>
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
          Keep this tab open while you play. Closing or refreshing it ends the
          match.
        </p>
      </div>
    );

  return (
    <main
      id="lobby"
      aria-labelledby="lobbyTitle"
      className="flex min-h-dvh flex-col bg-abyss px-3 pb-3 font-sans text-foam antialiased sm:px-6 sm:pb-6"
    >
      <div className="flex h-14 shrink-0 items-center justify-between px-1 sm:h-16">
        <h1
          id="lobbyTitle"
          className="flex items-center gap-2.5 font-display text-[24px] font-bold leading-none tracking-[0.01em] text-foam"
        >
          <HexMark className="size-[17px] fill-brass" />
          Tidefront
        </h1>
        <p className="text-[13px] text-haze max-sm:hidden">
          Turn-based naval strategy
        </p>
      </div>

      <div className="relative isolate flex flex-1 flex-col overflow-hidden rounded-xl border border-rule bg-hull">
        <div className="relative h-[32svh] min-h-[150px] shrink-0 [mask-image:linear-gradient(#000_70%,transparent)] lg:absolute lg:inset-0 lg:h-auto lg:[mask-image:linear-gradient(#000_32%,transparent_81%)]">
          <TitleArt />
        </div>

        <div className="relative -mt-10 grid grid-cols-1 gap-6 lg:mt-auto p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(340px,400px)] lg:items-end lg:gap-12 lg:p-12">
          <div
            className={`min-w-0 max-w-[680px] gap-4 ${stage.kind === "home" ? "grid" : "hidden lg:grid"}`}
          >
            <p className="font-display text-[min(9vw,68px)] lg:text-[min(5vw,76px)] font-bold leading-[0.92] tracking-[-0.005em] text-foam">
              <span className="block whitespace-nowrap">Hold the ports.</span>
              <span className="block whitespace-nowrap">
                Keep the lanes open.
              </span>
            </p>
            <p className="max-w-[44ch] text-[16px] leading-relaxed text-mist text-pretty">
              Supply two star ports to start scoring. Reach 100 points or hold
              the enemy capital for three turns.
            </p>
          </div>

          <section
            aria-label="Play"
            className={`w-full rounded-lg border border-rule bg-hull/90 shadow-[0_30px_70px_-30px_#000a] backdrop-blur-md ${stage.kind === "home" ? "p-2" : "p-6"}`}
          >
            {panel}
          </section>
        </div>
      </div>
    </main>
  );
}
