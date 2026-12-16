// Deterministic browser renderer benchmark scene for Tidefront.
// Drives real board() WebGL2 rendering across six fixed scenarios:
//   1. normal-play          - midgame standard map, mixed fleet/air, pan+zoom, live ticks
//   2a. dense-fleet         - 216 ships, 8 armor and 64 aircraft at tactical zoom
//   2c. close-fleet          - moving close-up of the large fleet for hull tracing
//   2b. large-fleet-combat   - vast canal map, ~80 units, ~30 planes, missiles/torpedoes/rail/AA/releases
//   3. heavy-damage-losses  - overlapping damage plumes, 10 plane crashes, 12 ship/tank sinkings, bursts
//   4. pan-zoom-fog         - rapid pan/zoom across forested islands, ports & dynamic fog transitions
import { fullCinema } from "../../src/client/render/chart-room/cinematic";
import * as T from "three";
import { board } from "../../src/client/render/archipelago";
import {
  create,
  order,
  stats,
  tick,
  type Kind,
  type Unit,
} from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import { aircraftHP } from "../../src/game/air";
import { intel } from "../../src/game/missions";
import type { PlaneSample } from "../../src/multiplayer/flight-replay";
import { world, match } from "../../src/multiplayer/duel";
import { plan as neon } from "../arena/neon-player";

type BoardQuality = "low" | "high" | "ultra" | "cinematic";
export type Quality = BoardQuality | "traced" | "terrain";
export type ScenarioName =
  | "close-fleet"
  | "normal-play"
  | "large-fleet-combat"
  | "dense-fleet"
  | "heavy-damage-losses"
  | "pan-zoom-fog";

export type PerfHooks = {
  renderer: T.WebGLRenderer;
  scene: T.Scene;
  cam: T.OrthographicCamera;
  getEffectQuads: () => number;
  getTrailVerts: () => number;
  beginFrame: () => void;
  endFrame: () => {
    reflectCalls: number;
    reflectTris: number;
    mainCalls: number;
    mainTris: number;
    reflectCpuMs: number;
    renderCpuMs: number;
    geometries: number;
    textures: number;
    programs: number;
    gpuMsReady: number[];
  };
  drainGpu: () => Promise<number[]>;
};

declare global {
  interface Window {
    __perf?: PerfHooks;
    runBenchmark?: (opts: {
      scenario: ScenarioName;
      quality: Quality;
      uncapped: boolean;
      warmupFrames: number;
      measureFrames: number;
      snapshotFrames: number[];
    }) => Promise<{
      scenario: ScenarioName;
      quality: Quality;
      webglRenderer: string;
      canvasSize: [number, number];
      rafDeltasMs: number[];
      cpuDrawMs: number[];
      reflectCpuMs: number[];
      renderCpuMs: number[];
      gpuMs: number[];
      totalCalls: number[];
      totalTris: number[];
      reflectCalls: number[];
      reflectTris: number[];
      mainCalls: number[];
      mainTris: number[];
      effectQuads: number[];
      trailVerts: number[];
      geometries: number;
      textures: number;
      programs: number;
      heapStartMB: number | null;
      heapPeakMB: number | null;
      heapEndMB: number | null;
      sustainedFrameMs: number;
      sustainedFps: number;
      snapshots: { frame: number; pngBase64: string }[];
    }>;
  }
}

function makeRng(seed: number) {
  let s = seed | 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return (s >>> 0) / 4294967296;
  };
}

function heapMB(): number | null {
  const mem = (
    performance as unknown as { memory?: { usedJSHeapSize: number } }
  ).memory;
  return mem ? mem.usedJSHeapSize / (1024 * 1024) : null;
}

function makeUnit(
  g: ReturnType<typeof create>,
  id: number,
  kind: Kind,
  team: 0 | 1,
  x: number,
  z: number,
  submerged = false,
): Unit {
  const base = g.units[0];
  const hp = stats[kind].hp;
  return {
    ...base,
    id,
    kind,
    team,
    x,
    z,
    hp,
    max: hp,
    submerged,
    path: [],
    remaining: stats[kind].speed,
    target: null,
    leader: null,
    station: -1,
    stance: "auto",
    blocked: false,
    crossing: null,
    blockading: false,
    reloadAt: 0,
    xp: 0,
  };
}

function setupNormalPlay(quality: BoardQuality) {
  // Real midgame domination state advanced 10 turns with deterministic AI
  const g = world(178, 37, "computer", { ...defaults, trials: true });
  const m = match(g);
  const d = g.op!.contest!;
  while (g.winner === null && d.round < 10) {
    const r = d.round;
    const cmds = neon(m.view(0));
    if (m.submitPlan(0, r, cmds)._tag !== "Waiting") m.submitPlan(0, r, []);
    m.submitPlan(1, r, []);
  }
  // Ensure deterministic air roll and active movement for the benchmark window
  let dice = 178;
  g.air.roll = () => (dice = (dice * 16807) % 2147483647) / 2147483647;

  // Give units fresh move paths across nearby charted tiles so wakes/sailing run
  const chartTiles = [...g.op.seats[0].intel.chart];
  const seaChart = chartTiles
    .map((id) => g.grid.tiles[id])
    .filter((t) => !t.land);
  let idx = 0;
  for (const u of g.units) {
    if (u.kind !== "armor" && seaChart.length) {
      const dest = seaChart[(idx++ * 17) % seaChart.length];
      order(g, u.id, dest.id, u.team);
    }
  }
  intel(g);

  const view = board(g, quality);
  const anchor =
    g.units.find((u) => u.team === 0) ?? g.grid.tiles[g.cities[0].tile];
  view.center(anchor.x, anchor.z);
  const baseScale = 38;
  view.magnify(baseScale / view.scale);

  return {
    g,
    view,
    step(frame: number, dt: number) {
      const t = frame / 60;
      // Advance simulation every 3 frames (20Hz sim tick = 0.05s)
      if (frame % 3 === 0) {
        view.beforeStep();
        tick(g, 0.05, "turn");
      }
      const targetScale = 38 + 26 * Math.sin(t * 0.9) + 12 * Math.cos(t * 1.7);
      view.magnify(targetScale / view.scale);
      view.recenter(
        anchor.x + 8 * Math.sin(t * 0.65),
        anchor.z + 5 * Math.cos(t * 0.8),
      );
      view.draw(10 + t, dt, g.time, false);
    },
  };
}

function setupLargeFleetCombat(
  quality: BoardQuality,
  dense = false,
  close = false,
) {
  const g = create("domination", 13, {
    ...defaults,
    size: "vast",
    grand: true,
    layout: "canal",
    trials: true,
    rail: "friendly",
    seed: 178,
  });
  const rng = makeRng(4201);
  const tiles = g.grid.tiles;

  // Reveal a huge central battle theater (and keep fog edges outside)
  const center =
    tiles[
      g.grid.id(Math.floor(g.grid.width / 2), Math.floor(g.grid.height / 2))
    ];
  for (const t of tiles) {
    if (Math.hypot(t.x - center.x, t.z - center.z) < 42) {
      g.op.seats[0].intel.chart.add(t.id);
    }
  }

  const seaTiles = tiles.filter(
    (t) =>
      !t.land &&
      Math.hypot(t.x - center.x, t.z - center.z) < 22 &&
      Math.hypot(t.x - center.x, t.z - center.z) > 1,
  );
  const landTiles = tiles.filter(
    (t) =>
      t.land && !t.mountain && Math.hypot(t.x - center.x, t.z - center.z) < 22,
  );

  // Build two large opposing fleets (~80 units total)
  const fleetKinds: Kind[] = [
    "carrier",
    "battleship",
    "battleship",
    "cruiser",
    "cruiser",
    "cruiser",
    "destroyer",
    "destroyer",
    "destroyer",
    "destroyer",
    "frigate",
    "frigate",
    "frigate",
    "submarine",
    "submarine",
    "submarine",
    "supply",
    "landing",
  ];
  const newUnits: Unit[] = [];
  let nextId = 100;
  const usedTiles = new Set<number>();

  for (let team = 0 as 0 | 1; team <= 1; team = (team + 1) as 0 | 1) {
    const sideSea = seaTiles.filter((t) =>
      team === 0 ? t.x < center.x - 1 : t.x > center.x + 1,
    );
    // Each wave adds 18 ships per team.
    for (let wave = 0; wave < (dense ? 6 : 2); wave++) {
      for (const kind of fleetKinds) {
        let tile = sideSea[Math.floor(rng() * sideSea.length)];
        for (let tries = 0; tries < 20 && usedTiles.has(tile.id); tries++) {
          tile = sideSea[Math.floor(rng() * sideSea.length)];
        }
        usedTiles.add(tile.id);
        const subDeep = kind === "submarine" && wave === 1;
        const u = makeUnit(g, nextId++, kind, team, tile.x, tile.z, subDeep);
        // Give some ships initial battle damage so damage plumes mix in
        if (rng() < 0.25) u.hp = Math.round(u.max * (0.45 + 0.35 * rng()));
        newUnits.push(u);
      }
    }
    // Add 4 armor per team on nearby land/embarked = 8 armor -> 80 total units
    for (let i = 0; i < 4; i++) {
      const tile = landTiles.length
        ? landTiles[(team * 7 + i * 3) % landTiles.length]
        : sideSea[i];
      newUnits.push(makeUnit(g, nextId++, "armor", team, tile.x, tile.z));
    }
  }

  g.units = newUnits;
  g.air.fighters = [];
  g.air.rounds = [];
  g.air.flights.clear();

  // Populate 32 airborne aircraft via remote replay planes + flights for strikes/intercepts/releases
  const planeModels: PlaneSample["model"][] = [
    "multirole",
    "interceptor",
    "bomber",
    "awacs",
  ];
  const activePlanes: (PlaneSample & {
    orbitR: number;
    orbitSpeed: number;
    angle0: number;
    cx: number;
    cz: number;
    targetUnit: Unit;
  })[] = [];
  const enemyShips = newUnits.filter((u) => u.team === 1);
  const friendlyShips = newUnits.filter((u) => u.team === 0);

  for (let i = 0; i < (dense ? 64 : 32); i++) {
    const team = (i % 2) as 0 | 1;
    const model = planeModels[i % 4];
    const targetPool = team === 0 ? enemyShips : friendlyShips;
    const targetUnit = targetPool[i % targetPool.length];
    const angle0 = (i * 2.39996) % (Math.PI * 2);
    const orbitR = 5 + (i % 6) * 2.1;
    const cx = center.x + (rng() - 0.5) * 10;
    const cz = center.z + (rng() - 0.5) * 8;
    const sample: PlaneSample & {
      orbitR: number;
      orbitSpeed: number;
      angle0: number;
      cx: number;
      cz: number;
      targetUnit: Unit;
    } = {
      id: 500 + i,
      team,
      model,
      hp: i % 5 === 0 ? Math.round(aircraftHP * 0.45) : aircraftHP,
      x: cx + Math.cos(angle0) * orbitR,
      z: cz + Math.sin(angle0) * orbitR,
      y: model === "awacs" ? 3.5 : model === "bomber" ? 3.2 : 2.6,
      size: model === "awacs" ? 0.92 : 0.72,
      lift: 1,
      orbitR,
      orbitSpeed:
        model === "interceptor" ? 1.45 : model === "awacs" ? 0.45 : 0.95,
      angle0,
      cx,
      cz,
      targetUnit,
    };
    activePlanes.push(sample);
  }

  // Upgrade visible cities near center so ports + beacons + industrial vapor draw
  for (const c of g.cities) {
    if (g.op.seats[0].intel.chart.has(c.tile)) {
      c.team = 0;
      c.level = 3;
      g.op.seats[0].intel.ports.set(c.tile, { team: 0, level: 3 });
    }
  }

  const litSet = new Set(g.op.seats[0].intel.chart);
  g.remote = {
    planes: activePlanes,
    projectiles: [],
    lit: litSet,
    warnings: new Set(),
    detected: new Set(newUnits.map((u) => u.id)),
    echoes: [],
    canBlock: new Set(),
    playbackTime: 0,
  };
  intel(g);

  // Give ships deterministic cruising trajectories around their starting positions
  const shipPaths = newUnits.map((u, idx) => ({
    u,
    x0: u.x,
    z0: u.z,
    phase: idx * 0.71,
    radius: u.kind === "armor" ? 0.4 : 1.8 + (idx % 4) * 0.6,
    speed: u.kind === "armor" ? 0.35 : 0.65 + (idx % 3) * 0.25,
  }));

  const battleships = newUnits.filter((u) => u.kind === "battleship");
  const cruisers = newUnits.filter((u) => u.kind === "cruiser");
  const destroyers = newUnits.filter((u) => u.kind === "destroyer");
  const subs = newUnits.filter((u) => u.kind === "submarine");

  const view = board(g, quality);
  view.center(center.x, center.z);
  view.magnify(42 / view.scale);

  let nextProjId = 1;

  return {
    g,
    view,
    step(frame: number, dt: number) {
      const t = frame / 60;
      g.time = 10 + t;
      g.remote!.playbackTime = g.time;

      view.beforeStep();
      for (const s of shipPaths) {
        const a = s.phase + t * s.speed;
        const nx = s.x0 + Math.cos(a) * s.radius;
        const nz = s.z0 + Math.sin(a) * s.radius * 0.7;
        if (
          s.u.kind === "armor"
            ? g.grid.nearest(nx, nz).land
            : !g.grid.nearest(nx, nz).land
        ) {
          s.u.x = nx;
          s.u.z = nz;
        }
      }

      // Update orbiting aircraft + occasional ordnance releases
      for (const p of activePlanes) {
        const a = p.angle0 + t * p.orbitSpeed;
        p.x = p.cx + Math.cos(a) * p.orbitR;
        p.z = p.cz + Math.sin(a) * p.orbitR * 0.75;
        // High-speed burst for interceptors to trigger SonicPass
        if (p.model === "interceptor") {
          p.x += Math.sin(t * 2.5 + p.id) * 1.4;
        }
        const cycle = (t + (p.id % 7) * 0.35) % 2.4;
        if ((p.model === "bomber" || p.model === "multirole") && cycle < 0.85) {
          p.release = {
            x: p.targetUnit.x,
            z: p.targetUnit.z,
            left: 0.95 - cycle,
          };
        } else {
          delete p.release;
        }
      }

      // Active projectiles: 8 cruiser missiles + 6 torpedoes + 4 coastal shells
      const projs: NonNullable<typeof g.remote>["projectiles"] = [];
      for (let i = 0; i < 8; i++) {
        const shooter = cruisers[i % cruisers.length];
        const victim = (shooter.team === 0 ? enemyShips : friendlyShips)[
          (i * 3) % 10
        ];
        const phase = (t * 0.65 + i * 0.13) % 1;
        const arcY = 0.16 + Math.sin(Math.PI * phase) * 3.1;
        projs.push({
          id: 9000 + i,
          kind: "missile",
          x: shooter.x + (victim.x - shooter.x) * phase,
          y: arcY,
          z: shooter.z + (victim.z - shooter.z) * phase,
          ...(victim.team === 0
            ? { warning: [victim.x, victim.z] as [number, number] }
            : {}),
        });
      }
      for (let i = 0; i < 6; i++) {
        const shooter = subs[i % subs.length];
        const victim = (shooter.team === 0 ? enemyShips : friendlyShips)[
          (i * 2 + 1) % 10
        ];
        const phase = (t * 0.45 + i * 0.17) % 1;
        projs.push({
          id: 9100 + i,
          kind: "torpedo",
          x: shooter.x + (victim.x - shooter.x) * phase,
          y: 0.008,
          z: shooter.z + (victim.z - shooter.z) * phase,
        });
      }
      g.remote!.projectiles = projs;

      // Periodic surface gun shots, railgun lances, and impact bursts
      if (frame % 12 === 0 && destroyers.length) {
        const a = destroyers[(frame / 12) % destroyers.length];
        const b = (a.team === 0 ? enemyShips : friendlyShips)[
          (frame / 12) % 10
        ];
        view.shot(a, b);
      }
      if (frame % 45 === 10 && battleships.length) {
        const bs = battleships[Math.floor(frame / 45) % battleships.length];
        const target = (bs.team === 0 ? enemyShips : friendlyShips)[
          Math.floor(frame / 45) % 8
        ];
        const fromTile = g.grid.nearest(bs.x, bs.z);
        const toTile = g.grid.nearest(target.x, target.z);
        g.flashes = g.flashes ?? [];
        g.flashes.push({
          source: bs.id,
          from: fromTile.id,
          to: toTile.id,
          time: g.time,
          cells: [fromTile.id, toTile.id],
          contacts: [],
          pulse: (frame / 45) % 2 === 0,
        });
        if (g.flashes.length > 6) g.flashes.shift();
      }
      if (frame % 18 === 5) {
        const idx = (nextProjId++ * 5) % newUnits.length;
        const u = newUnits[idx];
        view.burst(u.x, u.z, idx % 4 === 0, idx % 7 === 0);
      }

      // Smooth pan + slight zoom across the battle theater
      const targetScale = close
        ? 140 + 15 * Math.sin(t)
        : dense
          ? 21 + 3 * Math.sin(t * 0.8)
          : 44 + 14 * Math.sin(t * 0.8);
      view.magnify(targetScale / view.scale);
      view.recenter(
        center.x + 7 * Math.sin(t * 0.55),
        center.z + 4.5 * Math.cos(t * 0.7),
      );
      view.draw(g.time, dt, g.time, false);
    },
  };
}

function setupHeavyDamageLosses(quality: BoardQuality) {
  const g = create("domination", 13, {
    ...defaults,
    trials: true,
    rail: "friendly",
    seed: 178,
  });
  const rng = makeRng(9001);
  const tiles = g.grid.tiles;
  const center =
    tiles[
      g.grid.id(Math.floor(g.grid.width / 2), Math.floor(g.grid.height / 2))
    ];
  for (const t of tiles) g.op.seats[0].intel.chart.add(t.id);

  const seaTiles = tiles.filter(
    (t) =>
      !t.land &&
      Math.hypot(t.x - center.x, t.z - center.z) < 12 &&
      Math.hypot(t.x - center.x, t.z - center.z) > 0.5,
  );
  const landTiles = tiles.filter(
    (t) =>
      t.land && !t.mountain && Math.hypot(t.x - center.x, t.z - center.z) < 12,
  );

  // 24 damaged persistent units (including submerged subs + land armor)
  const kinds: Kind[] = [
    "carrier",
    "battleship",
    "cruiser",
    "destroyer",
    "frigate",
    "submarine",
    "supply",
    "landing",
  ];
  const persistentUnits: Unit[] = [];
  let nextId = 200;
  for (let i = 0; i < 20; i++) {
    const tile = seaTiles[(i * 7) % seaTiles.length];
    const kind = kinds[i % kinds.length];
    const deep = kind === "submarine" && i % 2 === 1;
    const u = makeUnit(
      g,
      nextId++,
      kind,
      (i % 2) as 0 | 1,
      tile.x,
      tile.z,
      deep,
    );
    u.hp = Math.max(1, Math.round(u.max * 0.32));
    persistentUnits.push(u);
  }
  for (let i = 0; i < 4; i++) {
    const tile =
      landTiles[(i * 5) % Math.max(1, landTiles.length)] ?? seaTiles[i];
    const u = makeUnit(g, nextId++, "armor", (i % 2) as 0 | 1, tile.x, tile.z);
    u.hp = Math.max(1, Math.round(u.max * 0.3));
    persistentUnits.push(u);
  }

  // 14 damaged persistent aircraft trailing dense smoke + fire
  const models: PlaneSample["model"][] = [
    "multirole",
    "interceptor",
    "bomber",
    "awacs",
  ];
  const persistentPlanes: (PlaneSample & {
    angle0: number;
    r: number;
    spd: number;
  })[] = [];
  for (let i = 0; i < 14; i++) {
    const model = models[i % 4];
    const angle0 = (i * 2.399) % (Math.PI * 2);
    const r = 2.5 + (i % 5) * 1.4;
    persistentPlanes.push({
      id: 700 + i,
      team: (i % 2) as 0 | 1,
      model,
      hp: Math.max(1, Math.round(aircraftHP * 0.35)),
      x: center.x + Math.cos(angle0) * r,
      z: center.z + Math.sin(angle0) * r,
      y: model === "awacs" ? 3.4 : 2.6,
      size: model === "awacs" ? 1.05 : 0.9,
      lift: 1,
      angle0,
      r,
      spd: model === "interceptor" ? 1.3 : model === "awacs" ? 0.55 : 0.95,
    });
  }

  // Staging pool for doomed ships/tanks/planes that enter for 2 frames then die via real casualty path!
  const doomedUnits: { u: Unit; vx: number; vz: number; ageFrames: number }[] =
    [];
  const doomedPlanes: {
    p: PlaneSample;
    vx: number;
    vz: number;
    ageFrames: number;
  }[] = [];

  g.units = [...persistentUnits];
  g.air.fighters = [];
  g.remote = {
    planes: [...persistentPlanes],
    projectiles: [],
    lit: new Set(tiles.map((t) => t.id)),
    warnings: new Set(),
    detected: new Set(),
    echoes: [],
    canBlock: new Set(),
    playbackTime: 0,
  };
  intel(g);

  const view = board(g, quality);
  view.center(center.x, center.z);
  view.magnify(62 / view.scale);

  let lossSeq = 0;

  return {
    g,
    view,
    step(frame: number, dt: number) {
      const t = frame / 60;
      g.time = 10 + t;
      g.remote!.playbackTime = g.time;

      view.beforeStep();

      // Periodically deal fresh hits to persistent units & planes to keep active flames + heat high
      if (frame % 25 === 0) {
        for (const u of persistentUnits) {
          u.hp =
            u.hp > u.max * 0.2
              ? Math.max(1, u.hp - Math.ceil(u.max * 0.08))
              : Math.round(u.max * 0.45);
        }
        for (const p of persistentPlanes) {
          p.hp =
            (p.hp ?? aircraftHP) > 20
              ? (p.hp ?? aircraftHP) - 10
              : Math.round(aircraftHP * 0.5);
        }
      }

      // Move persistent ships gently and orbit persistent planes
      for (let i = 0; i < persistentUnits.length; i++) {
        const u = persistentUnits[i];
        if (u.kind !== "armor") {
          const a = t * 0.7 + i * 1.1;
          const nx = u.x + Math.cos(a) * 0.015;
          const nz = u.z + Math.sin(a) * 0.015;
          if (!g.grid.nearest(nx, nz).land) {
            u.x = nx;
            u.z = nz;
          }
        }
      }
      for (const p of persistentPlanes) {
        const a = p.angle0 + t * p.spd;
        p.x = center.x + Math.cos(a) * p.r;
        p.z = center.z + Math.sin(a) * p.r * 0.72;
      }

      // Spawn a new doomed unit every 14 frames (keeps ~12 overlapping sinkings active!)
      // Includes ships, rising submerged subs, deep subs, and land armor (which exercises armor wreck shaders!)
      if (frame % 14 === 2) {
        const k = lossSeq++;
        const isArmor = k % 5 === 0 && landTiles.length > 0;
        const kind: Kind = isArmor ? "armor" : kinds[k % kinds.length];
        const tile = isArmor
          ? landTiles[k % landTiles.length]
          : seaTiles[(k * 11 + 3) % seaTiles.length];
        const deep = kind === "submarine" && k % 2 === 1;
        const u = makeUnit(
          g,
          nextId++,
          kind,
          (k % 2) as 0 | 1,
          tile.x,
          tile.z,
          deep,
        );
        doomedUnits.push({
          u,
          vx: isArmor ? 0.15 : (k % 3 === 0 ? 0.85 : 0.45) * (k % 2 ? 1 : -1),
          vz: isArmor ? 0 : 0.3 * (rng() - 0.5),
          ageFrames: 0,
        });
      }

      // Spawn a new doomed aircraft every 16 frames (keeps ~10 overlapping crashes active!)
      if (frame % 16 === 4) {
        const k = lossSeq++;
        const model = models[k % 4];
        const overLand = model === "bomber" && landTiles.length > 0;
        const tile = overLand
          ? landTiles[k % landTiles.length]
          : seaTiles[(k * 13 + 5) % seaTiles.length];
        const speed =
          model === "interceptor" ? 5.8 : model === "awacs" ? 2.6 : 4.0;
        const ang = (k * 1.7) % (Math.PI * 2);
        const vx = Math.cos(ang) * speed;
        const vz = Math.sin(ang) * speed;
        doomedPlanes.push({
          p: {
            id: 5000 + k,
            team: (k % 2) as 0 | 1,
            model,
            hp: aircraftHP,
            x: tile.x - vx * 0.35,
            z: tile.z - vz * 0.35,
            y: model === "awacs" ? 3.2 : 2.7,
            size: model === "awacs" ? 1.08 : 0.96,
            lift: 1,
          },
          vx,
          vz,
          ageFrames: 0,
        });
      }

      // Advance doomed units/planes for 3 frames so casualties.sample records real velocity, then kill!
      for (let i = doomedUnits.length - 1; i >= 0; i--) {
        const d = doomedUnits[i];
        d.ageFrames++;
        d.u.x += d.vx * dt;
        d.u.z += d.vz * dt;
        if (d.ageFrames === 3) {
          d.u.hp = 0;
          // Emit explosion burst at loss site too
          view.burst(
            d.u.x,
            d.u.z,
            false,
            d.u.kind === "battleship" || d.u.kind === "carrier",
          );
        }
        if (d.ageFrames >= 4) {
          doomedUnits.splice(i, 1);
        }
      }
      for (let i = doomedPlanes.length - 1; i >= 0; i--) {
        const d = doomedPlanes[i];
        d.ageFrames++;
        d.p.x += d.vx * dt;
        d.p.z += d.vz * dt;
        if (d.ageFrames === 3) {
          d.p.hp = 0;
          view.burst(d.p.x, d.p.z, true, false);
        }
        if (d.ageFrames >= 4) {
          doomedPlanes.splice(i, 1);
        }
      }

      g.units = [...persistentUnits, ...doomedUnits.map((d) => d.u)];
      g.remote!.planes = [...persistentPlanes, ...doomedPlanes.map((d) => d.p)];
      g.remote!.detected = new Set(g.units.map((u) => u.id));

      // Extra overlapping bursts (deep torpedo plumes + heavy hits)
      if (frame % 15 === 8) {
        const tile = seaTiles[(frame * 3) % seaTiles.length];
        view.burst(tile.x, tile.z, false, frame % 30 === 8);
      }

      view.recenter(
        center.x + 2.5 * Math.sin(t * 0.5),
        center.z + 2.0 * Math.cos(t * 0.65),
      );
      view.draw(g.time, dt, g.time, false);
    },
  };
}

function setupPanZoomFog(quality: BoardQuality) {
  const g = create("domination", 13, {
    ...defaults,
    size: "vast",
    grand: true,
    layout: "canal",
    trials: true,
    seed: 178,
  });
  const tiles = g.grid.tiles;
  const center =
    tiles[
      g.grid.id(Math.floor(g.grid.width / 2), Math.floor(g.grid.height / 2))
    ];

  // Reveal ~half the map so fog boundaries, charted islands, and unexplored sea are all visible
  for (const t of tiles) {
    if (t.x < center.x + 12) g.op.seats[0].intel.chart.add(t.id);
  }
  for (const c of g.cities) {
    if (g.op.seats[0].intel.chart.has(c.tile)) {
      c.team = 0;
      c.level = 3;
      g.op.seats[0].intel.ports.set(c.tile, { team: 0, level: 3 });
    }
  }
  intel(g);

  const view = board(g, quality);
  view.center(center.x, center.z);
  view.magnify(22 / view.scale);

  // Tiles just across the fog frontier to progressively reveal during pan/zoom
  const frontier = tiles.filter(
    (t) =>
      t.x >= center.x + 12 &&
      t.x < center.x + 28 &&
      Math.abs(t.z - center.z) < 22,
  );
  let revealIdx = 0;

  return {
    g,
    view,
    step(frame: number, dt: number) {
      const t = frame / 60;
      g.time = 10 + t;

      // Progressively expand chart & bump visionVersion every 6 frames to exercise fog fades + terrain chunk build
      if (frame % 6 === 0 && revealIdx < frontier.length) {
        for (let k = 0; k < 4 && revealIdx < frontier.length; k++) {
          g.op.seats[0].intel.chart.add(frontier[revealIdx++].id);
        }
        g.op!.visionVersion++;
      }

      // Sweep zoom smoothly across mirror threshold (15) and foliage LOD thresholds (14, 35)
      const targetScale = 12 + 48 * (0.5 + 0.5 * Math.sin(t * 1.4));
      view.magnify(targetScale / view.scale);
      view.recenter(
        center.x - 10 + 22 * Math.sin(t * 0.9),
        center.z + 14 * Math.cos(t * 1.1),
      );
      view.draw(g.time, dt, g.time, false);
    },
  };
}

function createScenario(name: ScenarioName, quality: BoardQuality) {
  switch (name) {
    case "normal-play":
      return setupNormalPlay(quality);
    case "close-fleet":
      return setupLargeFleetCombat(quality, false, true);
    case "dense-fleet":
      return setupLargeFleetCombat(quality, true);
    case "large-fleet-combat":
      return setupLargeFleetCombat(quality);
    case "heavy-damage-losses":
      return setupHeavyDamageLosses(quality);
    case "pan-zoom-fog":
      return setupPanZoomFog(quality);
  }
}

window.runBenchmark = async (opts) => {
  const { scenario, quality, warmupFrames, measureFrames, snapshotFrames } =
    opts;
  const snapshotSet = new Set(snapshotFrames);

  // Clean up any previous canvas
  document.querySelectorAll("canvas").forEach((c) => c.remove());

  const traced = quality === "traced" || quality === "terrain";
  const run = createScenario(scenario, traced ? "cinematic" : quality);
  if (traced)
    run.view.setCinematic({
      ...fullCinema,
      trace: true,
      terrainRays: quality === "terrain",
    });
  const perf = window.__perf;
  if (!perf) throw new Error("Benchmark instrumentation hook __perf missing");

  const gl = perf.renderer.getContext();
  // Block until the frame is complete when measuring uncapped throughput.
  // A single pixel is enough to serialize the GPU and the compositor.
  const pixel = opts.uncapped ? new Uint8Array(4) : null;
  const dbg = gl.getExtension("WEBGL_debug_renderer_info");
  const webglRenderer = dbg
    ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
    : String(gl.getParameter(gl.RENDERER));

  const rafDeltasMs: number[] = [];
  const cpuDrawMs: number[] = [];
  const reflectCpuMs: number[] = [];
  const renderCpuMs: number[] = [];
  const gpuMs: number[] = [];
  const totalCalls: number[] = [];
  const totalTris: number[] = [];
  const reflectCalls: number[] = [];
  const reflectTris: number[] = [];
  const mainCalls: number[] = [];
  const mainTris: number[] = [];
  const effectQuads: number[] = [];
  const trailVerts: number[] = [];
  const snapshots: { frame: number; pngBase64: string }[] = [];

  let lastGeometries = 0;
  let lastTextures = 0;
  let lastPrograms = 0;
  let heapStartMB: number | null = null;
  let heapPeakMB: number | null = null;

  const totalFrames = warmupFrames + measureFrames;
  let prevRaf = 0;

  await new Promise<void>((resolve) => {
    let frame = 0;
    function loop(now: number) {
      if (frame === warmupFrames) {
        heapStartMB = heapMB();
        heapPeakMB = heapStartMB;
        prevRaf = now;
      } else if (frame > warmupFrames) {
        rafDeltasMs.push(now - prevRaf);
        prevRaf = now;
      }

      perf!.beginFrame();
      const t0 = performance.now();
      run.step(frame, 1 / 60);
      const drawElapsed = performance.now() - t0;
      const stats = perf!.endFrame();
      if (pixel) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);

      if (frame >= warmupFrames) {
        const mFrame = frame - warmupFrames;
        cpuDrawMs.push(drawElapsed);
        reflectCpuMs.push(stats.reflectCpuMs);
        renderCpuMs.push(stats.renderCpuMs);
        for (const g of stats.gpuMsReady) gpuMs.push(g);
        reflectCalls.push(stats.reflectCalls);
        reflectTris.push(stats.reflectTris);
        mainCalls.push(stats.mainCalls);
        mainTris.push(stats.mainTris);
        totalCalls.push(stats.reflectCalls + stats.mainCalls);
        totalTris.push(stats.reflectTris + stats.mainTris);
        effectQuads.push(perf!.getEffectQuads());
        trailVerts.push(perf!.getTrailVerts());
        lastGeometries = stats.geometries;
        lastTextures = stats.textures;
        lastPrograms = stats.programs;

        const h = heapMB();
        if (h !== null && (heapPeakMB === null || h > heapPeakMB)) {
          heapPeakMB = h;
        }

        if (snapshotSet.has(mFrame)) {
          const pngBase64 = run.view.canvas
            .toDataURL("image/png")
            .split(",")[1];
          snapshots.push({ frame: mFrame, pngBase64 });
        }
      }

      frame++;
      if (frame < totalFrames) {
        requestAnimationFrame(loop);
      } else {
        resolve();
      }
    }
    requestAnimationFrame(loop);
  });

  // Drain remaining async GPU timer queries
  const tailGpu = await perf.drainGpu();
  for (const g of tailGpu) gpuMs.push(g);

  const heapEndMB = heapMB();

  // Sustained unthrottled throughput pass (eliminates GPU idle P-state scaling noise).
  // Runs 15 warmup frames + 45 measured frames back-to-back with gl.finish() bracketing.
  const burstWarmup = 15;
  const burstFrames = 45;
  for (let b = 0; b < burstWarmup; b++) {
    run.step(totalFrames + b, 1 / 60);
  }
  gl.finish();
  const burstStart = performance.now();
  for (let b = 0; b < burstFrames; b++) {
    run.step(totalFrames + burstWarmup + b, 1 / 60);
  }
  gl.finish();
  const burstElapsed = performance.now() - burstStart;
  const sustainedFrameMs = burstElapsed / burstFrames;
  const sustainedFps = sustainedFrameMs > 0 ? 1000 / sustainedFrameMs : 0;

  // Dispose renderer context cleanly
  perf.renderer.dispose();

  return {
    scenario,
    quality,
    webglRenderer,
    canvasSize: [run.view.canvas.width, run.view.canvas.height],
    rafDeltasMs,
    cpuDrawMs,
    reflectCpuMs,
    renderCpuMs,
    gpuMs,
    totalCalls,
    totalTris,
    reflectCalls,
    reflectTris,
    mainCalls,
    mainTris,
    effectQuads,
    trailVerts,
    geometries: lastGeometries,
    textures: lastTextures,
    programs: lastPrograms,
    heapStartMB,
    heapPeakMB,
    heapEndMB,
    sustainedFrameMs,
    sustainedFps,
    snapshots,
  };
};
