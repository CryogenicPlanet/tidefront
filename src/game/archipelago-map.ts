import type { Format, Layout, MatchConfig } from "../schema";
import { uplift, assignElevations } from "./relief";
import { grid, type Grid } from "./grid";
import type { City } from "./isles";

export type MapOptions = {
  variedStarts?: boolean | undefined;
  layout?: Layout | undefined;
  grand?: boolean | undefined;
  trials?: boolean | undefined;
  rail?: MatchConfig["rail"] | undefined;
  format?: Format | undefined;
  seed: number;
  size: "compact" | "large" | "vast";
  ports: number;
  sea: "random" | "ocean" | "ridges" | "banks";
  variation: "low" | "medium" | "high";
  islets: boolean;
  rough: boolean;
  markers: boolean;
};
export const defaults: MapOptions = {
  seed: 178,
  size: "vast",
  ports: 35,
  sea: "random",
  variation: "medium",
  islets: true,
  rough: true,
  markers: false,
};
export const randomMapSeed = () =>
  String(1 + Math.floor(Math.random() * 2147483646));

// New games use this preset. Preserve earlier seeds, tutorials and URLs that
// omit the size by keeping the original generation defaults above.
export const startingMap = { size: "compact", ports: 13 } as const;
export const portCounts = (size: string) =>
  size === "compact" ? [13, 15, 19] : [19, 27, 35, 43];

export function optionsFrom(params: URLSearchParams): MapOptions {
  const size = params.get("size"),
    seed = Number(params.get("seed")),
    ports = Number(params.get("ports")),
    sea = params.get("sea"),
    variation = params.get("variation");
  return {
    ...(params.get("starts") === "varied" ? { variedStarts: true } : {}),
    seed:
      seed >= 1 && seed < 2147483647 && Number.isInteger(seed)
        ? seed
        : defaults.seed,
    size: size === "large" || size === "compact" ? size : "vast",
    ports: portCounts(size ?? defaults.size).includes(ports)
      ? ports
      : size === "compact"
        ? startingMap.ports
        : defaults.ports,
    sea:
      sea === "ocean" || sea === "ridges" || sea === "banks" ? sea : "random",
    variation:
      variation === "low" || variation === "high" ? variation : "medium",
    islets: params.get("islets") !== "0",
    rough: params.get("rough") !== "0",
    markers: params.get("markers") === "1",
  };
}
export const mirror = (map: Grid, x: number, y: number) =>
  [map.width - 1 - x - (y % 2), map.height - 1 - y] as const;
const pairs = [
  "Haven Caldera",
  "Pearl Jade",
  "Atlas Vega",
  "Northstar Solstice",
  "Reef Sable",
  "Coral Aster",
  "Cove Mist",
  "Faro Dawn",
  "Drift Gale",
  "Skye Ember",
  "Pine Azure",
  "Kite Opal",
  "Anchor Bell",
  "Cedar Fern",
  "Delta Echo",
  "Wind Tide",
  "Flint Agate",
  "Jet Bay",
  "Lime Plum",
  "Seal Otter",
  "Ash Sand",
].map((s) => s.split(" "));
const extra =
  "Alder Aluna Ardent Ashby Aurora Basalt Beacon Bellport Beryl Birch Bluebell Bracken Breaker Brine Cairn Cape Cascara Cinder Clove Cloudbank Coast Copper Crest Crown Cypress Dapple Deepwell Dune Estuary Falls Finch Fjord Foam Frost Glass Granite Gull Harbor Heath Indigo Iris Isle Ivory Juniper Kelpie Kestrel Lagoon Larch Lark Laurel Lotus Mako Marble Moss Nacre Narrows Navy Nimbus Oak Orchid Osprey Oyster Palm Pelican Pepper Pike Pilot Quartz Rain Raven Reach Ripple Rose Rowan Salt Sapphire Shoal Slate Sound Spruce Steel Storm Summit Swan Teal Umber Vale Violet Willow Wren Zephyr".split(
    " ",
  );
function shapeRanges(
  map: Grid,
  cities: City[],
  spines: Set<number>,
  opts: MapOptions,
  coast: number,
) {
  const protectedTiles = new Set<number>();
  for (const c of cities) {
    protectedTiles.add(c.tile);
    for (const n of map.neighbors[c.tile]) protectedTiles.add(n);
  }
  const threshold =
    opts.layout === "fjords"
      ? -0.24
      : opts.layout === "atolls"
        ? 0.26
        : coast === 1
          ? -0.14
          : coast === 2
            ? 0.17
            : 0.055;
  const field = (x: number, z: number) =>
    uplift(opts.seed, x / 15 + 0.37, z / 15 + 0.83) +
    0.47 * uplift(opts.seed, x / 5 + 0.6, z / 5 + 0.4);
  for (const t of map.islands) {
    const opposite = map.id(
      ...mirror(map, t.id % map.width, Math.floor(t.id / map.width)),
    );
    if (
      t.id > opposite ||
      !map.tiles[opposite]?.land ||
      protectedTiles.has(t.id) ||
      protectedTiles.has(opposite)
    )
      continue;
    const spine = spines.has(t.id);
    const adjacent = map.neighbors[t.id];
    // A sheltered inland hex can carry the crest around a bend. Bare
    // reefs and narrow beaches stay low, even in a high-uplift region.
    if (
      !spine &&
      (!adjacent.every((i) => map.tiles[i].land) ||
        !adjacent.some((i) => spines.has(i)))
    )
      continue;
    const rise = (field(t.x, t.z) + field(-t.x, -t.z)) * 0.7071;
    if (rise > threshold + (spine ? 0 : 0.32))
      t.mountain = map.tiles[opposite].mountain = true;
  }
}

type Island = { x: number; y: number; w: number; h: number; side: number };
// Offsets from the equator. The map and spawn code share the same stations.
export const expeditionRadius = 72;
const expeditionFleet = [
  // Main group beyond the forward port.
  ["carrier", 49, 0],
  ["cruiser", 48, 2],
  ["destroyer", 51, -2],
  ["destroyer", 51, 2],
  ["frigate", 52, 0],
  ["submarine", 53, -4],
  ["supply", 47, 0],
  // Home squadron.
  ["frigate", 11, -4],
  ["destroyer", 11, 4],
  ["submarine", 13, -2],
] as const;

// Roll after terrain generation so the map never carves a telltale clearing
// around a hidden submarine. Move each squadron as a formation.
function deployments(map: Grid, pick: (n: number) => number, start: number) {
  const center = (map.height - 1) / 2;
  const latitude = (x: number) => (x > 32 ? center : start);
  const band = center + (pick(3) - 1) * 34;
  const excluded = new Set<number>();
  return ([0, 1] as const).map((team) => {
    const station = (x: number, y: number) =>
      team ? mirror(map, x, y) : ([x, y] as const);
    const water = (x: number, y: number) =>
      !map.tiles[map.id(...station(x, y))].land;
    const shift = (front: boolean) => {
      const group = expeditionFleet.filter(([, x]) => x > 32 === front);
      const offsets = [];
      const spread = front ? 7 : 1;
      for (let dy = -spread; dy <= spread; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if (group.every(([, x, y]) => water(x + dx, latitude(x) + y + dy)))
            offsets.push({ dx, dy });
      return offsets[pick(offsets.length)];
    };
    const main = shift(true),
      rear = shift(false);
    const fleet = expeditionFleet.map(([kind, x, y]) => {
      const { dx, dy } = x > 32 ? main : rear;
      return [kind, ...station(x + dx, latitude(x) + y + dy)] as const;
    });
    const candidates = [];
    for (let row = band - 10; row <= band + 10; row++)
      for (let col = map.width - 43; col <= map.width - 26; col++) {
        const x = team ? mirror(map, col, row)[0] : col;
        const y = row;
        const tile = map.tiles[map.id(x, y)];
        if (!tile.land && !tile.littoral && !excluded.has(tile.id))
          candidates.push([x, y] as const);
      }
    if (!candidates.length) return null;
    const hunter = candidates[pick(candidates.length)];
    excluded.add(map.id(...mirror(map, ...hunter)));
    fleet.push(["submarine", ...hunter]);
    return fleet;
  });
}

export function generateMap(opts: MapOptions) {
  const compact = !opts.grand && opts.size === "compact";
  const expedition = opts.format === "expedition";
  const X = expedition
      ? expeditionRadius
      : opts.grand
        ? 80
        : opts.size === "vast"
          ? 60
          : compact
            ? 36
            : 48,
    Y = expedition
      ? expeditionRadius
      : opts.grand
        ? 48
        : opts.size === "vast"
          ? 36
          : compact
            ? 22
            : 28,
    W = 2 * X + 1;
  let state = opts.seed;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  const pick = (n: number) => Math.floor(random() * n);
  // Mix adjacent seeds before the large-scale decisions.
  for (let i = 0; i < 5; i++) random();
  const flip = (x: number, y: number) =>
    [2 * X - x - (y % 2), 2 * Y - y] as const;
  const trade = opts.format === "trade";
  const count = expedition ? 6 : trade ? 4 : (opts.ports - 1) / 2;
  const spread = { low: 0.45, medium: 0.78, high: 1 }[opts.variation];
  const varied = opts.variedStarts && opts.format !== "survival";
  const preset =
    !varied &&
    !expedition &&
    !opts.grand &&
    !opts.layout &&
    opts.seed === 178 &&
    opts.variation === "medium" &&
    opts.sea === "random";
  const roll = pick(3);
  const coast =
    opts.sea === "ocean"
      ? 0
      : opts.sea === "ridges"
        ? 1
        : opts.sea === "banks"
          ? 2
          : roll; // scattered chains, mountainous spines or broad banks
  // Preserve the original random stream for saved seeds. New starts use an
  // even row so their mirror preserves hex offsets for the entire formation.
  // Use independent bits from the mixed seed. Consecutive lobby seeds
  // would otherwise start on the same coast for long runs.
  const placement = Math.imul(opts.seed, 0x9e3779b1) >>> 0;
  const east = !!varied && placement >= 0x80000000;
  const maxHomeX = trade
    ? Math.min(8, Math.round(X * 0.6) - 16)
    : Math.floor(X * 0.32);
  const homeX =
    !varied || expedition
      ? 5
      : 5 + (((placement >>> 12) & 0xffff) % (maxHomeX - 4));
  // Expedition must keep the relay within 44 hexes and avoid cutting a
  // home port into the open east-west shipping channel at the equator.
  const expeditionOffsets = [-24, -20, -10, 0, 10, 20, 24];
  const start = varied
    ? expedition
      ? Y + expeditionOffsets[(placement & 0xfff) % expeditionOffsets.length]
      : 10 + 2 * ((placement & 0xfff) % (Y - 9))
    : expedition || trade || preset
      ? Y
      : Y + 2 * Math.round((random() - 0.5) * (Y - 13) * spread);
  const station = (team: 0 | 1, dx: number, dy: number) =>
    Boolean(team) !== east
      ? flip(homeX + dx, start + dy)
      : ([homeX + dx, start + dy] as const);
  const openingFleet = [
    ["carrier", 7, 0],
    ["frigate", 10, -6],
    ["destroyer", 10, 6],
    ["submarine", 12, -2],
    ["cruiser", 4, 5],
  ] as const;
  const ships = openingFleet.map(
    ([, dx, dy]) => [homeX + dx, start + dy] as const,
  );
  if (expedition)
    ships.push(
      ...expeditionFleet.map(
        ([, x, y]) => [x, (x > 32 ? Y : start) + y] as const,
      ),
    );
  const names = [
    ...pairs.flat(),
    ...(expedition ? [] : ["Meridian"]),
    ...extra,
  ];
  for (let i = names.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [names[i], names[j]] = [names[j], names[i]];
  }
  const basinX = 18 + pick(X - 22),
    basinY = 10 + pick(2 * Y - 20);
  const basinRadius = (coast === 0 ? 14 : 10) * spread;
  for (let attempt = 0; attempt < 36; attempt++) {
    const islands: Island[] = [];
    const far = (x: number, y: number, a: number, b: number, r: number) =>
      Math.hypot(x - a, y - b) > r;
    const free = (x: number, y: number, r: number) =>
      x >= 4 &&
      x <= X - (opts.layout === "canal" ? 9 : 0) &&
      y >= 4 &&
      y <= 2 * Y - 4 &&
      far(x, y, X, Y, 6) &&
      far(x, y, ...flip(x, y), r) &&
      islands.every(
        (p) => far(x, y, p.x, p.y, r) && far(x, y, ...flip(p.x, p.y), r),
      ) &&
      ships.every(([a, b]) => far(x, y, a, b, 5));
    function add(x: number, y: number, w: number, h: number, side = 1) {
      islands.push({ x, y, w, h, side });
    }
    add(homeX, start, 4, 3);
    if (expedition) {
      add(43, Y, 3, 3);
      for (const sign of [-1, 1]) {
        add(11 + pick(4), start + sign * 15, 3, 2, sign);
        add(X - 13 + pick(4), Y + sign * (29 + pick(6)), 3, 3, sign);
      }
    } else if (trade) {
      // One sheltered expansion per side. Five ports compete for the two
      // passages, with approaches facing the open central basin.
      const offset = opts.layout === "canal" ? 9 : 5 + pick(2);
      const flank = Math.round(Y * 0.52);
      const inland = start < Y ? 1 : -1;
      // Keep the outpost out of both dredged passages near the equator.
      const outpost = start + inland * 12;
      add(
        10 + pick(3),
        Math.abs(outpost - Y) < 6 ? Y + inland * 6 : outpost,
        2,
        2,
        1,
      );
      add(X - offset, Y - flank, 2, 2, -1);
      add(X - offset, Y + flank, 2, 2);
    } else if (preset) {
      add(10, Y - 12, 3, 2);
      add(27, Y - 10, 3, 2);
      add(X - 2, 10, 3, 2);
      add(21, Y, 2, 2);
    } else {
      // Reserve a nearby expansion, a reachable star, and a second contested flank.
      const sign = start > Y ? -1 : start < Y ? 1 : pick(2) ? 1 : -1;
      add(6 + pick(6), start + sign * (12 + pick(6)), 2 + pick(2), 2, sign);
      const sy = start + sign * (4 + pick(15));
      // On a compact map keep the first star clear of the center and locks.
      add(compact ? 23 + pick(5) : 25 + pick(8), sy, 3, 2, sign);
      const flankY = pick(2) ? 5 + pick(Y - 13) : Y + 9 + pick(Y - 13);
      for (let k = 0; k < 80 && islands.length < 4; k++) {
        const x =
            X -
            (opts.layout === "canal" ? 9 : 0) -
            pick(1 + Math.round(15 * spread)),
          y = k < 20 ? flankY : 5 + pick(2 * Y - 10);
        if (free(x, y, 9)) add(x, y, 3, 2, y > Y ? -1 : 1);
      }
      if (islands.length !== 4) continue;
      for (let k = 0; k < 80 && islands.length < 5; k++) {
        const x = 19 + pick(5),
          y = start + pick(21) - 10;
        if (free(x, y, 7)) add(x, y, 2, 2, pick(2) ? 1 : -1);
      }
    }
    for (let i = 0; i < 3600 && islands.length < count; i++) {
      const x = 4 + pick(X - 3),
        y = 4 + pick(2 * Y - 7);
      if (i < 1600 && !far(x, y, basinX, basinY, basinRadius)) continue;
      if (free(x, y, i < 500 ? 10 : i < 1500 ? 8 : 6))
        add(x, y, 2 + pick(3), 1 + pick(3), pick(2) ? 1 : -1);
    }
    if (islands.length !== count) continue;
    const land = new Set<number>(),
      ridges = new Set<number>();
    const put = (x: number, y: number, rock = false) => {
      if (x < 1 || x >= 2 * X - 1 || y < 1 || y >= 2 * Y) return;
      const [a, b] = flip(x, y);
      for (const i of [y * W + x, b * W + a]) {
        land.add(i);
        if (rock) ridges.add(i);
      }
    };
    // A curved spine can span several islands. Leave wide ocean basins between chains.
    const chains = opts.layout ? 0 : coast === 1 ? 5 : coast === 2 ? 3 : 2;
    for (let k = 0; k < chains; k++) {
      const origin = islands[2 + pick(islands.length - 2)];
      const angle = random() * Math.PI * 2,
        bend = (random() - 0.5) * 0.16;
      let x = origin.x,
        y = origin.y + 2 * origin.side;
      const length = Math.round((9 + pick(coast === 1 ? 22 : 13)) * spread);
      for (let j = 0; j < length; j++) {
        const r = 1.4 + Math.sin(j * 0.48) * 0.6 + random() * 0.85;
        const a = Math.round(x),
          b = Math.round(y);
        if (
          far(a, b, basinX, basinY, basinRadius * 0.8) &&
          far(a, b, homeX, start, 10) &&
          far(a, b, X, Y, 5)
        ) {
          for (let u = -3; u <= 3; u++)
            for (let v = -3; v <= 3; v++)
              if (Math.hypot(u, v) <= r + (opts.rough ? random() * 0.55 : 0))
                put(a + u, b + v, u === 0 && v === 0);
        }
        x += Math.cos(angle + bend * j);
        y += Math.sin(angle + bend * j);
      }
    }
    // Break up the water on a regional scale, before cutting out port
    // approaches. Each shape is mirrored by put() for equal sailing distances.
    const clearOfPorts = (x: number, y: number) =>
      islands.every(
        (p) => far(x, y, p.x, p.y, 3.4) && far(x, y, ...flip(p.x, p.y), 3.4),
      );
    if (opts.layout === "fjords") {
      const phase = random() * Math.PI * 2;
      for (let i = 0; i < 4; i++) {
        const root = 16 + (i * (X - 18)) / 4 + pick(4);
        const length = Math.round(
          Y * (0.44 + spread * (0.25 + random() * 0.52)),
        );
        for (let j = 1; j <= length; j++) {
          const center = root + Math.sin(phase + j * 0.15) * 3 + j * 0.15;
          const width =
            1.1 + 2.6 * (1 - j / length) + (opts.rough ? random() : 0);
          for (let x = Math.ceil(center - width); x <= center + width; x++) {
            if (
              clearOfPorts(x, j) &&
              far(x, j, X, Y, 6) &&
              ships.every(([a, b]) => far(x, j, a, b, 5))
            )
              put(x, j, Math.abs(center - x) < 0.75 && j < length - 1);
          }
        }
      }
    }
    if (opts.layout === "atolls") {
      // Broken elliptical rims around sheltered water with a broad entrance.
      for (const island of islands.slice(2, 5 + Math.floor(4 * spread))) {
        const radius = 5 + pick(4),
          opening = random() * Math.PI * 2;
        for (let a = 0.5; a < 5.8; a += 0.075) {
          if (Math.cos(3 * a) < -0.88) continue;
          const r =
            radius + Math.sin(4 * a) * 0.65 + (opts.rough ? random() : 0);
          const x = Math.round(island.x + r * Math.cos(opening + a));
          const y = Math.round(island.y + 0.8 * r * Math.sin(opening + a));
          if (
            clearOfPorts(x, y) &&
            far(x, y, X, Y, 5) &&
            ships.every(([u, v]) => far(x, y, u, v, 5))
          )
            put(x, y);
        }
      }
    }
    for (const [n, { x, y, w, h, side }] of islands.entries()) {
      const bay = n > 0 && random() < 0.38 * spread,
        lean = n === 0 ? 0 : (random() - 0.5) * 1.4;
      for (let j = 0; j <= 2 * h; j++)
        for (let i = -w - 2; i <= w + 2; i++) {
          const d = ((i - lean * j * 0.5) / w) ** 2 + ((j - h) / h) ** 2;
          if (bay && j > h && Math.abs(i) < w * 0.5) continue;
          if (d <= 1.01 && (!opts.rough || !i || d < 0.58 || random() > 0.26))
            put(
              x + i,
              y + side * j,
              n > 0 && h >= 2 && j === h && Math.abs(i) <= w * 0.5,
            );
        }
    }
    if (opts.islets)
      for (let i = 0; i < (coast === 0 ? 30 : 62); i++) {
        const x = 3 + pick(X - 4),
          y = 3 + pick(2 * Y - 6);
        if (free(x, y, 6) && far(x, y, basinX, basinY, basinRadius)) {
          put(x, y);
          put(x + 1, y);
          if (random() < 0.7) put(x, y + 1);
        }
      }
    put(X, Y);
    put(X + 1, Y);
    put(X + 2, Y);
    const clear = (x: number, y: number) => {
      const [a, b] = flip(x, y);
      for (const id of [y * W + x, b * W + a]) {
        land.delete(id);
        ridges.delete(id);
      }
    };
    for (const [x, y] of ships)
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) clear(x + i, y + j);
    for (const { x, y, side } of islands) {
      put(x, y);
      for (let j = 1; j <= 2; j++)
        for (let i = -1; i <= 1; i++) clear(x + i, y - side * j);
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const [a, b] = flip(x + i, y + j);
          ridges.delete((y + j) * W + x + i);
          ridges.delete(b * W + a);
        }
    }
    if (opts.layout === "canal") {
      // A mirrored isthmus with open cape routes and two parallel locks.
      // Leave both ends of each lock accessible for recapture.
      const phase = random() * Math.PI * 2;
      for (let y = 4; y <= Y; y++) {
        const center = X + Math.round(2 * Math.sin((Y - y) * 0.25));
        const radius = 2 + Math.round(1 + Math.sin(y * 0.51 + phase));
        for (let x = center - radius; x <= center + radius; x++)
          put(x, y, y < Y - 3 && x === center);
      }
      for (let x = X - 7; x <= X + 7; x++) {
        clear(x, Y - 1);
        if (Math.abs(x - X) <= 3) {
          put(x, Y);
          put(x, Y - 2);
        }
        for (let y = 0; y < 4; y++) clear(x, y);
      }
    }
    if (trade) {
      // A broken reef on each side. Small craft can go round the ends.
      const reef = Math.round(X * 0.6);
      const pass = Math.round(Y * 0.34);
      // Keep both approaches navigable even in dense fjords.
      for (const sign of [-1, 1]) {
        for (let x = 10; x <= islands[2].x + 1; x++) {
          const y =
            Y + sign * Math.round(pass * Math.min(1, (x - 8) / (reef - 10)));
          for (let i = -1; i <= 1; i++) clear(x, y + i);
        }
      }
      const phase = random() * Math.PI * 2;
      for (let y = 3; y <= 2 * Y - 3; y++) {
        const x = reef + Math.round(Math.sin(y * 0.42 + phase));
        if (Math.abs(Math.abs(y - Y) - pass) <= 1) {
          for (let i = -3; i <= 3; i++) clear(reef + i, y);
        } else {
          put(x, y, true);
          put(x + 1, y);
          if (random() < 0.55) put(x - 1, y);
        }
      }
    }
    if (expedition) {
      // Leave a deep main crossing, and ample sea room for the forward fleet.
      for (let x = 5; x <= X; x++) for (let j = 1; j <= 3; j++) clear(x, Y - j);
      for (let x = 46; x <= 55; x++)
        for (let j = -6; j <= 6; j++) clear(x, Y + j);
    }
    put(homeX, start + 1);
    const map = grid(W, Y * 2 + 1, (x, y) => land.has(y * W + x));
    const port = (
      name: string,
      tile: number,
      team: City["team"],
      star: boolean,
    ): City => ({
      name,
      tile,
      team,
      star,
      canal: false,
      buyDrone: false,
      crownHold: 0,
      crownVacant: 0,
      isolation: 0,
      wallHP: 100,
      runwayHP: 100,
      runwayCratered: false,
      abandonedFor: 0,
      recoveryUntil: 0,
      level: team === -1 ? 1 : 2,
      buildings: [],
      jobs: [],
      progress: 0,
    });
    const side = (team: 0 | 1) =>
      islands.map(({ x, y }, i) =>
        port(
          preset ? pairs[i][team] : names[2 * i + team],
          team ? map.id(...flip(x, y)) : map.id(x, y),
          i === 0 || (expedition && (i === 1 || i === 2 || i === 4))
            ? team
            : -1,
          !trade &&
            !expedition &&
            opts.format !== "annihilation" &&
            opts.format !== "crown" &&
            (i === 2 || i === 3),
        ),
      );
    const cities = [
      ...side(0),
      port(
        preset ? "Meridian" : names[2 * count],
        map.id(X, Y),
        -1,
        !trade && opts.format !== "annihilation",
      ),
      ...side(1).reverse(),
    ];
    if (expedition) {
      cities[count].name = "Meridian";
      // A working home economy survives the loss of the forward relay.
      for (const capital of [cities[0], cities[cities.length - 1]]) {
        capital.level = 4;
        capital.buildings.push("shipyard", "market", "factory");
      }
    }
    if (opts.layout === "canal") {
      const port = cities[count];
      port.name = "Twin Locks";
      port.canal = true;
      for (const [x, y] of [[X, Y - 1], flip(X, Y - 1)])
        map.tiles[map.id(x, y)].lock = port;
      // Even when both locks close, each harbor must still reach the ocean.
      const outside = new Set([0]);
      for (const i of outside)
        for (const j of map.neighbors[i]) {
          const tile = map.tiles[j];
          if (!tile.land && !tile.lock) outside.add(j);
        }
      if (
        !cities.every((c) =>
          map.neighbors[c.tile].some((i) => outside.has(i)),
        ) ||
        !ships.every(
          ([x, y]) =>
            outside.has(map.id(x, y)) && outside.has(map.id(...flip(x, y))),
        )
      )
        continue;
    }
    const water = new Set([0]);
    for (const t of water)
      for (const n of map.neighbors[t]) if (!map.tiles[n].land) water.add(n);
    if (
      !ships.every(
        ([x, y]) => water.has(map.id(x, y)) && water.has(map.id(...flip(x, y))),
      ) ||
      !cities.every(
        (c) =>
          map.tiles[c.tile].land &&
          map.neighbors[c.tile].filter((n) => water.has(n)).length >= 2,
      )
    )
      continue;
    // Fill enclosed pools so every navigable hex connects to the main ocean.
    for (const p of map.tiles)
      if (!p.land && !water.has(p.id)) {
        p.land = true;
        map.islands.push(p);
      }
    shapeRanges(map, cities, ridges, opts, coast);
    assignElevations(map, opts.seed);
    const depths = new Uint8Array(map.tiles.length);
    const queue = map.islands.map((t) => t.id);
    for (const i of queue) {
      if (depths[i] >= 4) continue;
      for (const j of map.neighbors[i])
        if (!map.tiles[j].land && !depths[j]) {
          depths[j] = depths[i] + 1;
          queue.push(j);
        }
    }
    const phase = random() * 6.28;
    for (const id of water) {
      const tile = map.tiles[id],
        x = Math.abs(tile.x),
        z = tile.z;
      const width =
        1 +
        Math.floor(
          (1 + Math.sin(x * 0.09 + phase) * Math.cos(z * 0.11)) *
            (coast === 2 ? 2 : coast === 1 ? 1.25 : 0.78),
        );
      tile.littoral = depths[id] > 0 && depths[id] <= (trade ? 1 : width);
    }
    const fleets = expedition ? deployments(map, pick, start) : undefined;
    if (fleets?.some((f) => !f)) continue;
    if (east) {
      cities.reverse();
      for (const c of cities) if (c.team !== -1) c.team = c.team === 0 ? 1 : 0;
      fleets?.reverse();
    }
    const deployment = (team: 0 | 1) => {
      const sea =
        fleets?.[team] ??
        openingFleet.map(
          ([kind, dx, dy]) => [kind, ...station(team, dx, dy)] as const,
        );
      return [...sea, ["armor", ...station(team, 0, 1)] as const];
    };
    return { map, cities, start, deployment };
  }
  throw Error("Unable to generate connected ports");
}
