// The lobby's illustrations: hand-picked painted plates of the fleet, the air
// wing and the harbour. Each lobby stage shows its own plate full-bleed behind
// an ink-navy slab, like the cover of an illustrated naval adventure.
// Art lives in social/ (Vite's publicDir) and is served from /assets/.
export type Plate = "fleet" | "breakwater" | "sunwing" | "escort";
export type Side = "left" | "right";

type PlateArt = {
  readonly src: string;
  readonly small?: string;
  readonly caption: string;
  readonly numeral: string;
  // The plate's quiet side, where the menu card can sit without hiding the
  // subject, and where cover-cropping should keep the frame anchored.
  readonly side: Side;
  readonly focus: string;
};

export const plates: Readonly<Record<Plate, PlateArt>> = {
  fleet: {
    src: "/assets/fleet-dusk.webp",
    small: "/assets/fleet-dusk-960.webp",
    caption: "The carrier fleet turns into the evening wind",
    numeral: "I",
    side: "left",
    focus: "60% 55%",
  },
  breakwater: {
    src: "/assets/breakwater.webp",
    caption: "A battle carrier breaks the swell at full ahead",
    numeral: "II",
    side: "right",
    focus: "30% 50%",
  },
  sunwing: {
    src: "/assets/sunwing.webp",
    caption: "The sun wing climbs away from its carrier",
    numeral: "III",
    side: "left",
    focus: "70% 50%",
  },
  escort: {
    src: "/assets/escort-turn.webp",
    caption: "An escort carrier comes about for the strait",
    numeral: "IV",
    side: "right",
    focus: "35% 50%",
  },
};

export const guideArt = "/assets/harbor-light.webp";
export const portraitArt = "/assets/harbor-portrait.webp";

/** One full-bleed painted plate. Decorative: the menu carries the meaning. */
export function TitleArt({ plate = "fleet" }: { plate?: Plate }) {
  const art = plates[plate];
  return (
    <img
      key={plate}
      src={art.src}
      srcSet={art.small ? `${art.small} 960w, ${art.src} 1456w` : undefined}
      sizes={art.small ? "100vw" : undefined}
      width={1456}
      height={816}
      alt=""
      aria-hidden="true"
      decoding="async"
      fetchPriority={plate === "fleet" ? "high" : "auto"}
      loading="eager"
      style={{ objectPosition: art.focus }}
      className="absolute inset-0 block size-full object-cover motion-safe:animate-[plate-in_700ms_var(--ease-tide)_both]"
    />
  );
}

/** The plate's caption, set like the credit line of a printed illustration. */
export function PlateCaption({ plate = "fleet" }: { plate?: Plate }) {
  const art = plates[plate];
  return (
    <p className="inline-flex items-baseline gap-3 bg-ink px-3 py-2 font-display text-[13px] font-semibold tracking-[0.14em] text-ivory uppercase">
      <span className="text-vermilion">Plate {art.numeral}</span>
      <span className="font-sans text-[12px] font-medium tracking-normal normal-case text-ivory/85">
        {art.caption}
      </span>
    </p>
  );
}
