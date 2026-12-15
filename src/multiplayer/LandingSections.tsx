import { Effect } from "effect";
import { useEffect, useRef, useState } from "react";
import { Button } from "../components/ui/button";
import { airShots, fleetShots } from "./GameArt";

const copyText = (text: string) =>
  Effect.tryPromise(() => navigator.clipboard.writeText(text)).pipe(
    Effect.isSuccess,
    Effect.runPromise,
  );

const linkClass =
  "text-[14px] text-parch/70 underline decoration-parch/25 underline-offset-4 transition-colors hover:text-parch hover:decoration-star";

/** The wordmark: the squadron crest, a gold-edged shield with stars and wings. */
export function Wordmark() {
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
export function HeroFilm() {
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
export function Brackets() {
  const corner = "pointer-events-none absolute size-4 border-star/80";
  return (
    <>
      <span
        aria-hidden="true"
        className={`${corner} top-2 left-2 border-t-2 border-l-2`}
      />
      <span
        aria-hidden="true"
        className={`${corner} top-2 right-2 border-t-2 border-r-2`}
      />
      <span
        aria-hidden="true"
        className={`${corner} bottom-2 left-2 border-b-2 border-l-2`}
      />
      <span
        aria-hidden="true"
        className={`${corner} right-2 bottom-2 border-r-2 border-b-2`}
      />
    </>
  );
}

const reel = [
  {
    clip: "missile",
    label: "Over the ridge",
    alt: "A cruiser fires a missile that arcs over an island and hits a carrier",
  },
  {
    clip: "broadside",
    label: "Point blank",
    alt: "A destroyer's guns hit a ship at close range",
  },
  {
    clip: "torpedo",
    label: "Torpedo hit",
    alt: "A torpedo hits a destroyer near the coast",
  },
  {
    clip: "fleet",
    label: "Contacts ahead",
    alt: "A destroyer fires down a line of enemy boats at the edge of the fog",
  },
] as const;

/** One looping clip that plays only while it is on screen. */
function ReelClip({ clip, label, alt }: (typeof reel)[number]) {
  const calm = useCalm();
  const video = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = video.current;
    if (!el || calm) return;
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) void el.play().catch(() => undefined);
        else el.pause();
      },
      { threshold: 0.35 },
    );
    watch.observe(el);
    return () => watch.disconnect();
  }, [calm]);
  return (
    <figure className="group relative m-0 aspect-[16/9] overflow-hidden bg-sea-deep shadow-[0_30px_60px_-30px_#000]">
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
      <figcaption className="absolute bottom-5 left-6 font-display text-[clamp(26px,2.8vw,40px)] leading-none font-bold tracking-[0.04em] text-parch uppercase [text-shadow:0_2px_18px_#07121a]">
        {label}
      </figcaption>
    </figure>
  );
}

/** The combat, shown rather than described: real clips from the game. */
export function CombatReel() {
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
  {
    kind: "battleship",
    role: "Railgun line shots (AOE)",
    short: "Railgun (AOE)",
  },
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

export function Fleet() {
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
              <UnitCard
                key={hull.kind}
                name={ship.name}
                role={hull.role}
                short={hull.short}
                src={ship.src}
              />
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
              <UnitCard
                key={plane.kind}
                name={art.name}
                role={plane.role}
                src={art.src}
                wide
              />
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
export function AgentPrompt({ onHost }: { onHost?: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <section
      aria-labelledby="agentTitle"
      className="relative grid gap-6 border border-parch/12 bg-tide/60 p-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] md:p-10"
    >
      <Brackets />
      <div className="grid content-start gap-3">
        <h2
          id="agentTitle"
          className="m-0 font-display text-[clamp(34px,4vw,56px)] leading-[0.92] font-bold text-parch uppercase"
        >
          Your AI takes the other side
        </h2>
        <p className="text-[15px] leading-relaxed text-parch/70">
          Host a match and paste this prompt with the invite link into your
          agent.
        </p>
        {onHost ? (
          <button
            type="button"
            onClick={onHost}
            className={`${linkClass} cursor-pointer justify-self-start`}
          >
            Host a match for an agent
          </button>
        ) : (
          <a className="text-sm text-star" href="/llms.txt">
            Read the agent guide ↗
          </a>
        )}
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
            onClick={async () => setCopied(await copyText(agentPrompt))}
            className="cmd h-9"
          >
            {copied ? "Prompt copied" : "Copy prompt"}
          </Button>
        </div>
      </div>
    </section>
  );
}
