// The lobby's one illustration: the game board reduced to a dot chart. Every
// hex of an original archipelago is a mark — faint dots for deep water,
// stronger dots for shallows, solid hexes for land — with two fleets closing
// on a contested port. Deterministic, so it never shifts between loads.

type Point = readonly [number, number];
type Terrain = "deep" | "shoal" | "land" | "pine" | "peak";
type Cell = {
  readonly x: number;
  readonly y: number;
  readonly t: Terrain;
  readonly n: number;
};
type Blob = {
  readonly x: number;
  readonly y: number;
  readonly rx: number;
  readonly ry: number;
  readonly turn: number;
  readonly seed: number;
};

const VIEW_W = 1200;
const VIEW_H = 760;
const SIZE = 12; // hex radius, pointy-top like the game grid
const STEP_X = Math.sqrt(3) * SIZE;
const STEP_Y = 1.5 * SIZE;

const noise = (n: number): number => {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};
const round = (n: number): number => Math.round(n * 10) / 10;
const range = (n: number): ReadonlyArray<number> =>
  Array.from({ length: n }, (_, i) => i);

// Islands sit across the top; the lower band stays open water for the
// headline and the menu.
const blobs: ReadonlyArray<Blob> = [
  { x: 830, y: 200, rx: 160, ry: 70, turn: -0.18, seed: 3 },
  { x: 500, y: 150, rx: 86, ry: 50, turn: 0.42, seed: 11 },
  { x: 1110, y: 300, rx: 52, ry: 80, turn: 0.3, seed: 5 },
  { x: 640, y: 352, rx: 50, ry: 34, turn: -0.3, seed: 8 },
  { x: 230, y: 130, rx: 70, ry: 42, turn: 0.15, seed: 17 },
  { x: 940, y: 390, rx: 24, ry: 18, turn: 0.6, seed: 31 },
  { x: 380, y: 300, rx: 26, ry: 18, turn: -0.2, seed: 43 },
  { x: 1030, y: 70, rx: 38, ry: 22, turn: 0.1, seed: 47 },
];

// Normalised distance from a blob's centre, with a wobbly coastline.
const reach = (b: Blob, x: number, y: number): number => {
  const dx = x - b.x;
  const dy = y - b.y;
  const c = Math.cos(-b.turn);
  const s = Math.sin(-b.turn);
  const lx = (dx * c - dy * s) / b.rx;
  const ly = (dx * s + dy * c) / b.ry;
  const a = Math.atan2(ly, lx);
  const wobble =
    1 +
    0.2 * Math.sin(2 * a + noise(b.seed) * 6.28) +
    0.12 * Math.sin(3 * a + noise(b.seed + 1) * 6.28) +
    0.07 * Math.sin(5 * a + noise(b.seed + 2) * 6.28);
  return Math.hypot(lx, ly) / wobble;
};

const terrain = (x: number, y: number, n: number): Terrain => {
  const d = Math.min(...blobs.map((b) => reach(b, x, y)));
  if (n > 0.6 && reach(blobs[0]!, x, y) < 0.3) return "peak";
  if (d < 1) return n > 0.68 && d < 0.8 ? "pine" : "land";
  if (d < 1.55) return "shoal";
  return "deep";
};

const cells: ReadonlyArray<Cell> = range(
  Math.ceil(VIEW_H / STEP_Y) + 1,
).flatMap((row) =>
  range(Math.ceil(VIEW_W / STEP_X) + 2).map((col) => {
    const x = round(col * STEP_X + (row % 2 ? STEP_X / 2 : 0) - STEP_X / 2);
    const y = round(row * STEP_Y);
    const n = noise(row * 131 + col * 7.1);
    return { x, y, t: terrain(x, y, n), n };
  }),
);

const nearest = (p: Point, ok: (c: Cell) => boolean): Cell =>
  cells
    .filter(ok)
    .reduce((best, c) =>
      Math.hypot(c.x - p[0], c.y - p[1]) <
      Math.hypot(best.x - p[0], best.y - p[1])
        ? c
        : best,
    );

const isLand = (c: Cell): boolean => c.t !== "deep" && c.t !== "shoal";
const isSea = (c: Cell): boolean => !isLand(c);

const haven = nearest([628, 376], isLand);
const reef = nearest([690, 214], isLand);

// Fleets sit on water hexes; their courses are drawn as a line of hex dots.
type Ship = {
  readonly at: Cell;
  readonly heading: number;
  readonly side: "ally" | "rival";
};
const ally = [
  nearest([540, 410], isSea),
  nearest([498, 424], isSea),
  nearest([456, 438], isSea),
];
const rival = [nearest([830, 430], isSea), nearest([872, 452], isSea)];
const heading = (from: Cell, to: Cell): number =>
  (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
const ships: ReadonlyArray<Ship> = [
  ...ally.map((at) => ({
    at,
    heading: heading(at, haven),
    side: "ally" as const,
  })),
  ...rival.map((at) => ({
    at,
    heading: heading(at, haven),
    side: "rival" as const,
  })),
];

// Hexes a straight course passes through, excluding both ends.
const course = (from: Cell, to: Cell): ReadonlyArray<Cell> => {
  const steps = Math.floor(Math.hypot(to.x - from.x, to.y - from.y) / STEP_X);
  const picked = range(steps)
    .slice(1)
    .map((i) =>
      nearest(
        [
          from.x + ((to.x - from.x) * i) / steps,
          from.y + ((to.y - from.y) * i) / steps,
        ],
        () => true,
      ),
    );
  return picked.filter(
    (c, i) => c !== to && c !== from && picked.indexOf(c) === i && isSea(c),
  );
};
const allyCourse = course(ally[0]!, haven);
const rivalCourse = course(rival[0]!, haven);
const marked = new Set<Cell>([
  ...allyCourse,
  ...rivalCourse,
  ...ally,
  ...rival,
]);

const hexPath = (x: number, y: number, r: number): string =>
  range(6)
    .map((i) => {
      const a = (Math.PI / 3) * i - Math.PI / 2;
      return `${i ? "L" : "M"}${round(x + r * Math.cos(a))} ${round(y + r * Math.sin(a))}`;
    })
    .join("") + "Z";

// The reveal sweeps west to east in a handful of bands, like a tide coming in.
const BANDS = 10;
const band = (c: Cell): number =>
  Math.min(BANDS - 1, Math.max(0, Math.floor((c.x / VIEW_W) * BANDS)));

const fill: Record<Terrain, string> = {
  deep: "fill-mist",
  shoal: "fill-shoal",
  land: "fill-isle",
  pine: "fill-pine",
  peak: "fill-foam",
};

function Mark({ c }: { c: Cell }) {
  if (marked.has(c)) return null;
  if (c.t === "deep")
    return (
      <circle
        cx={c.x}
        cy={c.y}
        r={1.1}
        className={fill.deep}
        opacity={0.18 + c.n * 0.22}
      />
    );
  if (c.t === "shoal")
    return (
      <circle cx={c.x} cy={c.y} r={1.9} className={fill.shoal} opacity={0.7} />
    );
  return (
    <path
      d={hexPath(c.x, c.y, SIZE - 2.6)}
      className={fill[c.t]}
      opacity={c.t === "peak" ? 0.9 : 0.78}
    />
  );
}

function Port({
  at,
  side,
  name,
  dx,
}: {
  at: Cell;
  side: "ally" | "rival";
  name: string;
  dx: number;
}) {
  return (
    <g>
      <path
        d={hexPath(at.x, at.y, SIZE + 1)}
        className={
          side === "ally"
            ? "fill-abyss stroke-brass"
            : "fill-abyss stroke-coral"
        }
        strokeWidth={2}
      />
      <path
        d={hexPath(at.x, at.y, 4)}
        className={side === "ally" ? "fill-brass" : "fill-coral"}
      />
      <text
        x={at.x + dx}
        y={at.y + 4.5}
        textAnchor={dx < 0 ? "end" : "start"}
        className="fill-foam stroke-hull font-sans text-[13px] font-medium [paint-order:stroke]"
        strokeWidth={5}
        strokeLinejoin="round"
      >
        {name}
      </text>
    </g>
  );
}

const chart = (
  <svg
    viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
    preserveAspectRatio="xMidYMin slice"
    className="block size-full"
    aria-hidden="true"
    focusable="false"
  >
    {range(BANDS).map((b) => (
      <g
        key={b}
        className="motion-safe:animate-[tide-in_900ms_var(--ease-tide)_both]"
        style={{
          animationDelay: `${120 + b * 70}ms`,
          transformOrigin: `${((b + 0.5) / BANDS) * 100}% 40%`,
        }}
      >
        {cells
          .filter((c) => band(c) === b)
          .map((c, i) => (
            <Mark key={i} c={c} />
          ))}
      </g>
    ))}
    {allyCourse.map((c, i) => (
      <circle
        key={`a${i}`}
        cx={c.x}
        cy={c.y}
        r={2.4}
        className="fill-brass"
        opacity={0.85}
      />
    ))}
    {rivalCourse.map((c, i) => (
      <circle
        key={`r${i}`}
        cx={c.x}
        cy={c.y}
        r={2.4}
        className="fill-coral"
        opacity={0.85}
      />
    ))}
    {ships.map(({ at, heading: h, side }, i) => (
      <path
        key={`s${i}`}
        d="M11 0L-7 -6.5L-3 0L-7 6.5Z"
        transform={`translate(${at.x} ${at.y}) rotate(${round(h)})`}
        className={side === "ally" ? "fill-brass" : "fill-coral"}
      />
    ))}
    <Port at={haven} side="ally" name="Haven" dx={-22} />
    <Port at={reef} side="rival" name="Reef" dx={22} />
  </svg>
);

export function TitleArt() {
  return chart;
}
