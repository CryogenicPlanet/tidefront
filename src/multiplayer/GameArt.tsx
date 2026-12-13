// Every picture in the lobby is a frame captured from the live game: the
// chart-room board, real fleets, real fog and a real air strike. Nothing here
// is concept art. Captures live in social/ (Vite's publicDir) under
// /assets/game/ and were taken at 2× from the production build with the HUD
// hidden.
export type Shot = "home" | "strike" | "east" | "strait";

type ShotArt = {
  readonly src: string;
  readonly small?: string;
  readonly alt: string;
  // Where cover-cropping should anchor so the subject survives.
  readonly focus: string;
};

export const shots: Readonly<Record<Shot, ShotArt>> = {
  home: {
    src: "/assets/game/home-fog.webp",
    small: "/assets/game/home-fog-1200.webp",
    alt: "Your home port and fleet at the edge of the fog of war",
    focus: "30% 40%",
  },
  strike: {
    src: "/assets/game/strike-impact.webp",
    alt: "Carrier fighters pull away as their strike hits a destroyer",
    focus: "58% 35%",
  },
  east: {
    src: "/assets/game/east-fog.webp",
    alt: "Two port islands where the explored sea meets the fog",
    focus: "70% 50%",
  },
  strait: {
    src: "/assets/game/strait-fog.webp",
    alt: "A destroyer and submarine crossing a strait beside the fog",
    focus: "50% 50%",
  },
};

export const fleetShots = [
  { kind: "carrier", name: "Carrier", src: "/assets/game/ship-carrier.webp" },
  { kind: "destroyer", name: "Destroyer", src: "/assets/game/ship-destroyer.webp" },
  { kind: "frigate", name: "Frigate", src: "/assets/game/ship-frigate.webp" },
  { kind: "cruiser", name: "Missile cruiser", src: "/assets/game/ship-cruiser.webp" },
  { kind: "submarine", name: "Submarine", src: "/assets/game/ship-submarine.webp" },
  { kind: "battleship", name: "Battleship", src: "/assets/game/ship-battleship.webp" },
] as const;

// Aircraft cut from the game's own cinematic renders.
export const airShots = [
  { kind: "fighter", name: "Multirole fighters", src: "/assets/game/air-fighter.webp" },
  { kind: "interceptor", name: "Interceptors", src: "/assets/game/air-interceptor.webp" },
  { kind: "bomber", name: "Stealth bombers", src: "/assets/game/air-bomber.webp" },
] as const;

export const turnShots = [
  { src: "/assets/game/turn-03.webp", caption: "Fighters launch from your carrier" },
  { src: "/assets/game/turn-06.webp", caption: "They dive on the destroyer" },
  { src: "/assets/game/turn-09.webp", caption: "The strike lands" },
  { src: "/assets/game/turn-13.webp", caption: "The smoke clears as the wing heads home" },
] as const;

/** One full-bleed game capture. The menu carries the meaning. */
export function GameShot({
  shot,
  priority = false,
  className = "",
}: {
  shot: Shot;
  priority?: boolean;
  className?: string;
}) {
  const art = shots[shot];
  return (
    <img
      key={shot}
      src={art.src}
      srcSet={art.small ? `${art.small} 1200w, ${art.src} 2400w` : undefined}
      sizes={art.small ? "100vw" : undefined}
      width={2400}
      height={1350}
      alt={art.alt}
      decoding="async"
      fetchPriority={priority ? "high" : "auto"}
      loading="eager"
      style={{ objectPosition: art.focus }}
      className={`absolute inset-0 block size-full object-cover motion-safe:animate-[plate-in_900ms_var(--ease-tide)_both] ${className}`}
    />
  );
}
