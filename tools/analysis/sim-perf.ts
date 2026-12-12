// Reproducible simulation performance benchmark for Tidefront.
// Usage:
//   bun tools/analysis/sim-perf.ts
//   bun tools/analysis/sim-perf.ts --root ../tidefront-tutorial
//   bun tools/analysis/sim-perf.ts --compare tutorial=../tidefront-tutorial --compare lab=.
//   bun tools/analysis/sim-perf.ts --seeds 1,2,3,178 --turns 25 --json
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";

type Summary = {
  n: number;
  mean: number;
  p50: number;
  p90: number;
  p95: number;
  p99: number;
  max: number;
  total: number;
};

type SeedDigest = {
  seed: number;
  turns: number;
  winner: number | null;
  points: [number, number];
  units: number;
  peakUnits: number;
  rejected?: number;
};

type ScenarioResult = {
  name: string;
  createMs: Summary;
  turnMs: Summary;
  earlyTurnMs: Summary;
  midLateTurnMs: Summary;
  tickMs?: Summary;
  turnStartTickMs?: Summary;
  viewMs?: Summary;
  digests: SeedDigest[];
};

type PathfindingResult = {
  name: string;
  routeMs: Summary;
  longRouteMs: Summary;
  armorRouteMs: Summary;
  reachableMs: Summary;
  pathChecksum: number;
  trialsStressTurnMs?: Summary;
  stressUnits?: number;
};

type RunReport = {
  label: string;
  root: string;
  hasLabFeatures: boolean;
  seeds: number[];
  maxTurns: number;
  scenarios: ScenarioResult[];
  pathfinding: PathfindingResult[];
};

function summarize(values: number[]): Summary {
  if (!values.length) {
    return { n: 0, mean: 0, p50: 0, p90: 0, p95: 0, p99: 0, max: 0, total: 0 };
  }
  const sorted = values.slice().sort((a, b) => a - b);
  const total = sorted.reduce((a, b) => a + b, 0);
  const q = (p: number) => {
    const idx = Math.min(
      sorted.length - 1,
      Math.floor((sorted.length - 1) * p),
    );
    const hi = Math.min(sorted.length - 1, Math.ceil((sorted.length - 1) * p));
    const frac = (sorted.length - 1) * p - idx;
    return sorted[idx] + (sorted[hi] - sorted[idx]) * frac;
  };
  return {
    n: sorted.length,
    mean: total / sorted.length,
    p50: q(0.5),
    p90: q(0.9),
    p95: q(0.95),
    p99: q(0.99),
    max: sorted[sorted.length - 1],
    total,
  };
}

function fmt(n: number): string {
  if (n >= 100) return n.toFixed(1);
  if (n >= 10) return n.toFixed(2);
  return n.toFixed(3);
}

function pctDelta(base: number, cur: number): string {
  if (base <= 0) return "n/a";
  const pct = ((cur - base) / base) * 100;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

function parseArgs(argv: string[]) {
  const defaultRoot = resolve(import.meta.dir, "../..");
  let root = defaultRoot;
  let label = "lab";
  let explicitLabel = false;
  let seeds = [1, 2, 3, 178];
  let maxTurns = 25;
  let json = false;
  let single = false;
  const compares: { label: string; root: string }[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--root") {
      root = resolve(argv[++i]);
      if (!explicitLabel) label = root.split("/").at(-1) || "target";
    } else if (arg === "--label") {
      label = argv[++i];
      explicitLabel = true;
    } else if (arg === "--seeds") {
      seeds = argv[++i].split(",").map(Number);
    } else if (arg === "--turns") {
      maxTurns = Number(argv[++i]);
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--single") {
      single = true;
    } else if (arg === "--compare") {
      const raw = argv[++i];
      const eq = raw.indexOf("=");
      if (eq > 0) {
        compares.push({
          label: raw.slice(0, eq),
          root: resolve(raw.slice(eq + 1)),
        });
      } else {
        const resolved = resolve(raw);
        compares.push({
          label: resolved.split("/").at(-1) || raw,
          root: resolved,
        });
      }
    }
  }
  return { root, label, seeds, maxTurns, json, single, compares, defaultRoot };
}

async function runSingle(
  root: string,
  label: string,
  seeds: number[],
  maxTurns: number,
): Promise<RunReport> {
  const islesMod = await import(
    pathToFileURL(resolve(root, "src/game/isles.ts")).href
  );
  const mapMod = await import(
    pathToFileURL(resolve(root, "src/game/archipelago-map.ts")).href
  );
  const duelMod = await import(
    pathToFileURL(resolve(root, "src/multiplayer/duel.ts")).href
  );
  const neonMod = await import(
    pathToFileURL(resolve(root, "tools/arena/neon-player.ts")).href
  );

  const hasLabFeatures = existsSync(resolve(root, "src/game/experiments.ts"));
  const { create, tick, route, reachable, buy, order } = islesMod;
  const { defaults } = mapMod;
  const { world, match } = duelMod;
  const { plan: neon } = neonMod;

  const makeSolo = (seed: number, extra: Record<string, unknown> = {}) => {
    const g = create(
      "domination",
      13,
      { ...defaults, ...extra, seed },
      "computer",
    );
    let dice = seed;
    g.air.roll = () => (dice = (dice * 16807) % 2147483647) / 2147483647;
    return g;
  };

  // Warmup JIT across map generation, full turns, duel/neon midgame, and pathfinding.
  {
    const wg = makeSolo(178, hasLabFeatures ? { trials: false } : {});
    const wd = wg.op!.contest!;
    for (let t = 0; t < 6 && wg.winner === null; t++) {
      const target = wd.round + 1;
      for (
        let s = 0;
        s < 1200 && wd.round < target && wg.winner === null;
        s++
      ) {
        tick(wg, 0.05, "turn");
      }
    }
    for (const u of wg.units.slice(0, 6)) {
      route(u, wg.cities[Math.floor(wg.cities.length / 2)].tile, wg);
      reachable(wg, u);
    }
    const dg = world(178, 37, "computer", defaults);
    const dm = match(dg);
    for (let r = 0; r < 5 && dg.winner === null; r++) {
      const cmds = neon(dm.view(0));
      if (dm.submit(0, r, cmds) !== "waiting") dm.submit(0, r, []);
      dm.submit(1, r, []);
    }
    if (hasLabFeatures) {
      const tg = makeSolo(178, { trials: true });
      const td = tg.op!.contest!;
      for (let t = 0; t < 4 && tg.winner === null; t++) {
        const target = td.round + 1;
        for (
          let s = 0;
          s < 1200 && td.round < target && tg.winner === null;
          s++
        ) {
          tick(tg, 0.05, "turn");
        }
      }
      const gg = makeSolo(178, { size: "vast", grand: true, layout: "canal" });
      const gd = gg.op!.contest!;
      for (let t = 0; t < 3 && gg.winner === null; t++) {
        const target = gd.round + 1;
        for (
          let s = 0;
          s < 1200 && gd.round < target && gg.winner === null;
          s++
        ) {
          tick(gg, 0.05, "turn");
        }
      }
    }
  }

  function runSoloScenario(
    name: string,
    extra: Record<string, unknown>,
    turns: number,
  ): ScenarioResult {
    const createTimes: number[] = [];
    const turnTimes: number[] = [];
    const earlyTimes: number[] = [];
    const midLateTimes: number[] = [];
    const tickTimes: number[] = [];
    const turnStartTimes: number[] = [];
    const digests: SeedDigest[] = [];

    for (const seed of seeds) {
      const t0 = performance.now();
      const g = makeSolo(seed, extra);
      createTimes.push(performance.now() - t0);

      const d = g.op!.contest!;
      let peakUnits = g.units.length;
      while (g.winner === null && d.round < turns) {
        const nextRound = d.round + 1;
        const turnStart = performance.now();
        let step = 0;
        while (d.round < nextRound && g.winner === null) {
          if (++step > 1200)
            throw Error(`${name} seed=${seed} unsettled turn ${nextRound}`);
          const s0 = performance.now();
          tick(g, 0.05, "turn");
          const elapsed = performance.now() - s0;
          tickTimes.push(elapsed);
          if (step === 1) turnStartTimes.push(elapsed);
        }
        const turnElapsed = performance.now() - turnStart;
        turnTimes.push(turnElapsed);
        if (nextRound <= 10) earlyTimes.push(turnElapsed);
        else midLateTimes.push(turnElapsed);
        if (g.units.length > peakUnits) peakUnits = g.units.length;
      }
      digests.push({
        seed,
        turns: d.round,
        winner: g.winner,
        points: [d.points[0], d.points[1]],
        units: g.units.length,
        peakUnits,
      });
    }

    return {
      name,
      createMs: summarize(createTimes),
      turnMs: summarize(turnTimes),
      earlyTurnMs: summarize(earlyTimes),
      midLateTurnMs: summarize(midLateTimes),
      tickMs: summarize(tickTimes),
      turnStartTickMs: summarize(turnStartTimes),
      digests,
    };
  }

  function runNeonVsAiScenario(
    name: string,
    extra: Record<string, unknown>,
    turns: number,
  ): ScenarioResult {
    const createTimes: number[] = [];
    const turnTimes: number[] = [];
    const earlyTimes: number[] = [];
    const midLateTimes: number[] = [];
    const viewTimes: number[] = [];
    const digests: SeedDigest[] = [];

    for (const seed of seeds) {
      const t0 = performance.now();
      const g = world(seed, 37, "computer", { ...defaults, ...extra });
      const m = match(g);
      createTimes.push(performance.now() - t0);

      const d = g.op!.contest!;
      let rejected = 0;
      let peakUnits = g.units.length;

      while (g.winner === null && d.round < turns) {
        const round = d.round;
        const v0 = performance.now();
        const view = m.view(0);
        viewTimes.push(performance.now() - v0);

        const commands = neon(view);
        const reply = m.submit(0, round, commands);
        if (reply !== "waiting") {
          rejected++;
          m.submit(0, round, []);
        }
        const s0 = performance.now();
        const result = m.submit(1, round, []);
        const turnElapsed = performance.now() - s0;
        if (typeof result === "string") {
          throw Error(`${name} seed=${seed} round=${round}: ${result}`);
        }
        turnTimes.push(turnElapsed);
        if (round + 1 <= 10) earlyTimes.push(turnElapsed);
        else midLateTimes.push(turnElapsed);
        if (g.units.length > peakUnits) peakUnits = g.units.length;
      }

      digests.push({
        seed,
        turns: d.round,
        winner: g.winner,
        points: [d.points[0], d.points[1]],
        units: g.units.length,
        peakUnits,
        rejected,
      });
    }

    return {
      name,
      createMs: summarize(createTimes),
      turnMs: summarize(turnTimes),
      earlyTurnMs: summarize(earlyTimes),
      midLateTurnMs: summarize(midLateTimes),
      viewMs: summarize(viewTimes),
      digests,
    };
  }

  function runHeavyPathfinding(
    name: string,
    extra: Record<string, unknown>,
    closeLock: boolean,
    withTrialsStress: boolean,
  ): PathfindingResult {
    const routeTimes: number[] = [];
    const longRouteTimes: number[] = [];
    const armorRouteTimes: number[] = [];
    const reachableTimes: number[] = [];
    const stressTurnTimes: number[] = [];
    let pathChecksum = 0;
    let stressUnits = 0;

    for (const seed of seeds.slice(0, 3)) {
      const g = world(seed, 37, "computer", { ...defaults, ...extra });
      const m = match(g);
      const d = g.op!.contest!;
      // Advance to a realistic midgame state (turn 18).
      while (g.winner === null && d.round < 18) {
        const round = d.round;
        const cmds = neon(m.view(0));
        if (m.submit(0, round, cmds) !== "waiting") m.submit(0, round, []);
        const res = m.submit(1, round, []);
        if (typeof res === "string") throw Error(res);
      }

      if (closeLock) {
        const lockCity = g.cities.find((c: { canal?: boolean }) => c.canal);
        if (lockCity) lockCity.team = 1; // Closes locks for team 0, forcing cape detours
      }

      const midCity = g.cities[Math.floor(g.cities.length / 2)];
      const farWestCity = g.cities[0];
      const farEastCity = g.cities[g.cities.length - 1];
      const quarterCity = g.cities[Math.floor(g.cities.length / 4)];
      const threeQuarterCity = g.cities[Math.floor((g.cities.length * 3) / 4)];

      const ships = g.units.filter(
        (u: { kind: string; hp: number }) => u.hp > 0 && u.kind !== "armor",
      );
      const armors = g.units.filter(
        (u: { kind: string; hp: number }) => u.hp > 0 && u.kind === "armor",
      );

      for (const u of ships.slice(0, 12)) {
        const targets = [midCity.tile, quarterCity.tile, threeQuarterCity.tile];
        for (const dest of targets) {
          const t0 = performance.now();
          const path = route(u, dest, g);
          routeTimes.push(performance.now() - t0);
          pathChecksum += path.length;
        }
        const farDest = u.team === 0 ? farEastCity.tile : farWestCity.tile;
        const t0 = performance.now();
        const longPath = route(u, farDest, g);
        longRouteTimes.push(performance.now() - t0);
        pathChecksum += longPath.length;
      }

      for (const a of armors.slice(0, 6)) {
        const farDest = a.team === 0 ? farEastCity.tile : farWestCity.tile;
        for (const dest of [midCity.tile, farDest]) {
          const t0 = performance.now();
          const path = route(a, dest, g);
          armorRouteTimes.push(performance.now() - t0);
          pathChecksum += path.length;
        }
      }

      for (const u of g.units.slice(0, 12)) {
        const t0 = performance.now();
        const cells = reachable(g, u);
        reachableTimes.push(performance.now() - t0);
        pathChecksum += cells.length;
      }

      // Optional heavy trials stress: spawn/commission moving supply & landing ships + armor + battleships
      if (withTrialsStress && hasLabFeatures && g.winner === null) {
        g.cash[0] += 500;
        g.cash[1] += 500;
        const westCap = g.cities[0];
        const eastCap = g.cities[g.cities.length - 1];
        if (westCap.team === 0) {
          buy(g, westCap.tile, "supply", 0);
          buy(g, westCap.tile, "landing", 0);
        }
        if (eastCap.team === 1) {
          buy(g, eastCap.tile, "supply", 1);
          buy(g, eastCap.tile, "landing", 1);
        }
        // Advance 2 turns so support ships launch, then issue cross-map move orders and measure 4 full turns
        for (let prep = 0; prep < 2 && g.winner === null; prep++) {
          const targetRound = d.round + 1;
          for (
            let s = 0;
            s < 1200 && d.round < targetRound && g.winner === null;
            s++
          ) {
            tick(g, 0.05, "turn");
          }
        }
        const support = g.units.filter(
          (u: { kind: string }) => u.kind === "supply" || u.kind === "landing",
        );
        for (const u of support) {
          order(g, u.id, midCity.tile, u.team);
        }
        // Also move all team 0 armor & battleships so logisticsAt/rail/supply relay are heavily exercised
        for (const u of g.units) {
          if (
            u.team === 0 &&
            (u.kind === "armor" ||
              u.kind === "battleship" ||
              u.kind === "destroyer")
          ) {
            order(g, u.id, farEastCity.tile, 0);
          }
        }
        stressUnits = Math.max(stressUnits, g.units.length);
        for (let tr = 0; tr < 4 && g.winner === null; tr++) {
          const targetRound = d.round + 1;
          const t0 = performance.now();
          for (
            let s = 0;
            s < 1200 && d.round < targetRound && g.winner === null;
            s++
          ) {
            tick(g, 0.05, "turn");
          }
          stressTurnTimes.push(performance.now() - t0);
        }
      }
    }

    return {
      name,
      routeMs: summarize(routeTimes),
      longRouteMs: summarize(longRouteTimes),
      armorRouteMs: summarize(armorRouteTimes),
      reachableMs: summarize(reachableTimes),
      pathChecksum,
      ...(stressTurnTimes.length
        ? { trialsStressTurnMs: summarize(stressTurnTimes), stressUnits }
        : {}),
    };
  }

  const scenarios: ScenarioResult[] = [];
  const pathfinding: PathfindingResult[] = [];

  scenarios.push(runSoloScenario("solo-standard", {}, maxTurns));
  scenarios.push(
    runNeonVsAiScenario("midgame-neon-vs-ai-standard", {}, maxTurns),
  );
  pathfinding.push(
    runHeavyPathfinding("pathfinding-standard", {}, false, false),
  );

  if (hasLabFeatures) {
    scenarios.push(runSoloScenario("solo-trials", { trials: true }, maxTurns));
    scenarios.push(
      runNeonVsAiScenario(
        "midgame-neon-vs-ai-trials",
        { trials: true },
        maxTurns,
      ),
    );
    scenarios.push(
      runSoloScenario(
        "grand-twin-locks-standard",
        { size: "vast", grand: true, layout: "canal" },
        maxTurns,
      ),
    );
    scenarios.push(
      runSoloScenario(
        "grand-twin-locks-trials",
        { size: "vast", grand: true, layout: "canal", trials: true },
        maxTurns,
      ),
    );
    scenarios.push(
      runNeonVsAiScenario(
        "grand-twin-locks-neon-vs-ai",
        { size: "vast", grand: true, layout: "canal" },
        Math.min(maxTurns, 20),
      ),
    );
    pathfinding.push(
      runHeavyPathfinding(
        "pathfinding-trials-supply-stress",
        { trials: true },
        false,
        true,
      ),
    );
    pathfinding.push(
      runHeavyPathfinding(
        "pathfinding-grand-twin-locks-closed",
        { size: "vast", grand: true, layout: "canal" },
        true,
        false,
      ),
    );
    pathfinding.push(
      runHeavyPathfinding(
        "pathfinding-grand-twin-locks-trials-stress",
        { size: "vast", grand: true, layout: "canal", trials: true },
        true,
        true,
      ),
    );
  }

  return {
    label,
    root,
    hasLabFeatures,
    seeds,
    maxTurns,
    scenarios,
    pathfinding,
  };
}

function printReport(report: RunReport) {
  console.log(`\n=== ${report.label} (${report.root}) ===`);
  console.log(
    `Seeds: [${report.seeds.join(", ")}] | Max turns: ${report.maxTurns} | Lab features: ${report.hasLabFeatures}`,
  );
  console.log("\n-- Full-Turn Scenarios (ms) --");
  console.log(
    "Scenario".padEnd(32) +
      "create p50".padStart(11) +
      "turn p50".padStart(10) +
      "turn p95".padStart(10) +
      "turn p99".padStart(10) +
      "turn max".padStart(10) +
      "mid+ p50".padStart(10) +
      "mid+ p95".padStart(10) +
      "t0 p95".padStart(10) +
      "peakU".padStart(7),
  );
  for (const s of report.scenarios) {
    const peakU = Math.max(...s.digests.map((d) => d.peakUnits));
    console.log(
      s.name.padEnd(32) +
        fmt(s.createMs.p50).padStart(11) +
        fmt(s.turnMs.p50).padStart(10) +
        fmt(s.turnMs.p95).padStart(10) +
        fmt(s.turnMs.p99).padStart(10) +
        fmt(s.turnMs.max).padStart(10) +
        fmt(s.midLateTurnMs.p50).padStart(10) +
        fmt(s.midLateTurnMs.p95).padStart(10) +
        (s.turnStartTickMs ? fmt(s.turnStartTickMs.p95) : "-").padStart(10) +
        String(peakU).padStart(7),
    );
  }

  console.log("\n-- Heavy Midgame & Pathfinding (ms) --");
  console.log(
    "Benchmark".padEnd(42) +
      "route p50".padStart(10) +
      "route p95".padStart(10) +
      "long p50".padStart(10) +
      "long max".padStart(10) +
      "armor p50".padStart(10) +
      "reach p50".padStart(10) +
      "stress p50".padStart(11) +
      "stress max".padStart(11) +
      "chk".padStart(7),
  );
  for (const p of report.pathfinding) {
    console.log(
      p.name.padEnd(42) +
        fmt(p.routeMs.p50).padStart(10) +
        fmt(p.routeMs.p95).padStart(10) +
        fmt(p.longRouteMs.p50).padStart(10) +
        fmt(p.longRouteMs.max).padStart(10) +
        fmt(p.armorRouteMs.p50).padStart(10) +
        fmt(p.reachableMs.p50).padStart(10) +
        (p.trialsStressTurnMs ? fmt(p.trialsStressTurnMs.p50) : "-").padStart(
          11,
        ) +
        (p.trialsStressTurnMs ? fmt(p.trialsStressTurnMs.max) : "-").padStart(
          11,
        ) +
        String(p.pathChecksum).padStart(7),
    );
  }
}

function printComparison(reports: RunReport[]) {
  const base = reports[0];
  console.log(`\n=== Comparison vs ${base.label} ===`);
  for (const other of reports.slice(1)) {
    console.log(`\n--- ${other.label} vs ${base.label} ---`);
    for (const s of other.scenarios) {
      const b = base.scenarios.find((x) => x.name === s.name);
      if (!b) continue;
      console.log(
        `${s.name.padEnd(32)} ` +
          `turn p50: ${fmt(b.turnMs.p50)} -> ${fmt(s.turnMs.p50)} (${pctDelta(b.turnMs.p50, s.turnMs.p50)}) | ` +
          `p95: ${fmt(b.turnMs.p95)} -> ${fmt(s.turnMs.p95)} (${pctDelta(b.turnMs.p95, s.turnMs.p95)}) | ` +
          `max: ${fmt(b.turnMs.max)} -> ${fmt(s.turnMs.max)} (${pctDelta(b.turnMs.max, s.turnMs.max)}) | ` +
          `mid+ p50: ${fmt(b.midLateTurnMs.p50)} -> ${fmt(s.midLateTurnMs.p50)} (${pctDelta(b.midLateTurnMs.p50, s.midLateTurnMs.p50)})`,
      );
    }
    for (const p of other.pathfinding) {
      const b = base.pathfinding.find((x) => x.name === p.name);
      if (!b) continue;
      console.log(
        `${p.name.padEnd(42)} ` +
          `route p50: ${fmt(b.routeMs.p50)} -> ${fmt(p.routeMs.p50)} (${pctDelta(b.routeMs.p50, p.routeMs.p50)}) | ` +
          `long p50: ${fmt(b.longRouteMs.p50)} -> ${fmt(p.longRouteMs.p50)} (${pctDelta(b.longRouteMs.p50, p.longRouteMs.p50)}) | ` +
          `chk: ${b.pathChecksum} -> ${p.pathChecksum}` +
          (b.trialsStressTurnMs && p.trialsStressTurnMs
            ? ` | stress p50: ${fmt(b.trialsStressTurnMs.p50)} -> ${fmt(p.trialsStressTurnMs.p50)} (${pctDelta(b.trialsStressTurnMs.p50, p.trialsStressTurnMs.p50)})`
            : ""),
      );
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.single || !args.compares.length) {
    // Default behavior when run with no flags: if ../tidefront-tutorial exists, compare tutorial vs current repo in isolated child processes!
    const tutorialDir = resolve(args.defaultRoot, "../tidefront-tutorial");
    if (
      !args.single &&
      !args.compares.length &&
      args.root === args.defaultRoot &&
      existsSync(tutorialDir)
    ) {
      args.compares.push(
        { label: "tutorial", root: tutorialDir },
        { label: "lab", root: args.defaultRoot },
      );
    } else {
      const report = await runSingle(
        args.root,
        args.label,
        args.seeds,
        args.maxTurns,
      );
      if (args.json) console.log(JSON.stringify(report, null, 2));
      else printReport(report);
      return;
    }
  }

  const reports: RunReport[] = [];
  for (const target of args.compares) {
    const proc = Bun.spawnSync([
      process.execPath,
      import.meta.filename,
      "--single",
      "--json",
      "--label",
      target.label,
      "--root",
      target.root,
      "--seeds",
      args.seeds.join(","),
      "--turns",
      String(args.maxTurns),
    ]);
    if (proc.exitCode !== 0) {
      throw Error(
        `Benchmark failed for ${target.label} (${target.root}):\n${proc.stderr.toString()}`,
      );
    }
    reports.push(JSON.parse(proc.stdout.toString()) as RunReport);
  }

  if (args.json) {
    console.log(JSON.stringify(reports, null, 2));
  } else {
    for (const r of reports) printReport(r);
    if (reports.length > 1) printComparison(reports);
  }
}

await main();
