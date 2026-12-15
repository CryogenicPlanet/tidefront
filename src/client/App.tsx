import { experiment } from "../game/experiments";
import { useLayoutEffect, useRef, useState } from "react";
import { missions, type Mission } from "../game/missions";
import { Lobby } from "../multiplayer/lobby";
import { createSession } from "../multiplayer/session";
import { GameHud } from "./GameHud";
import { mountGame } from "./islands";
import type { SheetController } from "./mobile-sheet";

type Mode = Mission | "navy" | "classic";
type Connection = Parameters<typeof createSession>;
type Screen =
  | { kind: "lobby"; failure?: string }
  | { kind: "game"; mode: Mode; connection?: Connection };

function initialScreen(): Screen {
  const query = new URLSearchParams(location.search);
  if (query.has("duel")) return { kind: "lobby" };
  const mode = query.get("mission");
  if (mode && isMission(mode)) return { kind: "game", mode };
  if (query.has("navy")) return { kind: "game", mode: "navy" };
  if (mode === "classic" || location.pathname === "/islands.html")
    return { kind: "game", mode: "classic" };
  return { kind: "lobby" };
}

function isMission(value: string): value is Mission {
  return Object.hasOwn(missions, value);
}

export function App() {
  const [screen, setScreen] = useState(initialScreen);
  const sheetRef = useRef<SheetController | null>(null);
  // React mounts the chosen screen first. Only the game controller writes
  // live HUD values and runs the Three.js frame loop after this handoff.
  useLayoutEffect(() => {
    document.body.classList.toggle("duel", screen.kind === "lobby");
    if (screen.kind !== "game") return;
    const { mode, connection } = screen;
    try {
      return mountGame(
        mode,
        connection && createSession(...connection),
        () => sheetRef.current,
      );
    } catch (error) {
      console.error(error);
      // Disconnect without forfeiting the room if WebGL fails to start.
      if (connection) {
        const [socket] = connection;
        socket.onclose = null;
        socket.onmessage = null;
        socket.close();
      }
      document.body.classList.remove("operation", "domination");
      document.querySelector("body > canvas")?.remove();
      setScreen({
        kind: "lobby",
        failure:
          "The board could not start. Check WebGL support and reload to try again.",
      });
    }
  }, [screen]);
  if (screen.kind === "game") {
    const options =
      screen.connection?.[1].view ??
      experiment(new URLSearchParams(location.search), location.hostname);
    return (
      <GameHud
        format={options.format ?? "domination"}
        trials={screen.mode === "domination" && !!options.trials}
        onSheet={(controller) => {
          sheetRef.current = controller;
        }}
      />
    );
  }
  return (
    <Lobby
      code={location.hash.slice(1)}
      {...(screen.failure !== undefined ? { failure: screen.failure } : {})}
      onStart={(...connection) =>
        setScreen({ kind: "game", mode: "domination", connection })
      }
    />
  );
}
