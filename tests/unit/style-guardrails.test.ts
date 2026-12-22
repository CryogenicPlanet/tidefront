import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { parseSync } from "rolldown/utils";
import { publicPlaceholderViolations } from "../../src/client/prototype-assets";

const root = join(import.meta.dir, "../..");

function collectFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...collectFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry) && !entry.endsWith(".d.ts")) {
      out.push(full);
    }
  }
  return out.sort();
}

type AstNode = {
  readonly type: string;
  readonly start?: number;
  readonly [key: string]: unknown;
};

function isNode(value: unknown): value is AstNode {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof value.type === "string"
  );
}

function lineOf(source: string, offset: number | undefined): number {
  if (offset === undefined || offset <= 0) return 1;
  let line = 1;
  for (let i = 0; i < offset && i < source.length; i++) {
    if (source.charCodeAt(i) === 10) line++;
  }
  return line;
}

function walk(node: unknown, visit: (node: AstNode) => void): void {
  if (!isNode(node)) return;
  visit(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) {
      for (const item of value) walk(item, visit);
    } else {
      walk(value, visit);
    }
  }
}

const mutableConstructors = new Set([
  "Map",
  "Set",
  "WeakMap",
  "WeakSet",
  "Int8Array",
  "Uint8Array",
  "Uint8ClampedArray",
  "Int16Array",
  "Uint16Array",
  "Int32Array",
  "Uint32Array",
  "Float32Array",
  "Float64Array",
  "BigInt64Array",
  "BigUint64Array",
]);

const statefulFactories = new Set([
  "traversalBuffers",
  "flightHistory",
  "simulationScratch",
  "grid",
  "createAir",
  "createContest",
]);

// Inspect top-level initializer values without descending into function bodies.
function findModuleMutableInit(node: AstNode | null): string | undefined {
  if (!node) return;
  switch (node.type) {
    case "ArrowFunctionExpression":
    case "FunctionExpression":
    case "ClassExpression":
      return;
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSNonNullExpression":
    case "ParenthesizedExpression":
      return findModuleMutableInit(
        isNode(node.expression) ? node.expression : null,
      );
    case "NewExpression": {
      const callee = isNode(node.callee) ? node.callee : null;
      if (
        callee?.type === "Identifier" &&
        typeof callee.name === "string" &&
        mutableConstructors.has(callee.name)
      ) {
        return `new ${callee.name}(...)`;
      }
      return;
    }
    case "CallExpression": {
      const callee = isNode(node.callee) ? node.callee : null;
      if (
        callee?.type === "Identifier" &&
        typeof callee.name === "string" &&
        statefulFactories.has(callee.name)
      ) {
        return `${callee.name}(...)`;
      }
      return;
    }
    case "ArrayExpression": {
      const elements = Array.isArray(node.elements) ? node.elements : [];
      for (const el of elements) {
        if (!isNode(el)) continue;
        const hit = findModuleMutableInit(
          el.type === "SpreadElement" && isNode(el.argument) ? el.argument : el,
        );
        if (hit) return hit;
      }
      return;
    }
    case "ObjectExpression": {
      const properties = Array.isArray(node.properties) ? node.properties : [];
      for (const prop of properties) {
        if (!isNode(prop)) continue;
        const child =
          prop.type === "Property"
            ? prop.value
            : prop.type === "SpreadElement"
              ? prop.argument
              : null;
        if (!isNode(child)) continue;
        const hit = findModuleMutableInit(child);
        if (hit) return hit;
      }
      return;
    }
    default:
      return;
  }
}

const auditedFiles = [
  ...collectFiles(join(root, "src/schema")),
  ...collectFiles(join(root, "src/game")),
  ...collectFiles(join(root, "src/multiplayer")),
  ...collectFiles(join(root, "worker")),
  ...collectFiles(join(root, "src/client/analytics")),
  join(root, "src/client/alerts.ts"),
  join(root, "src/client/auto-cinema.ts"),
  join(root, "src/client/combat-camera.ts"),
  join(root, "src/client/drone-order.ts"),
  join(root, "src/client/final-board.ts"),
  join(root, "src/client/game-audio.ts"),
  join(root, "src/client/hangar.ts"),
  join(root, "src/client/islands.ts"),
  join(root, "src/client/minimap.ts"),
  join(root, "src/client/mobile-sheet.ts"),
  join(root, "src/client/music-context.ts"),
  join(root, "src/client/music-engine.ts"),
  join(root, "src/client/music-manifest.ts"),
  join(root, "src/client/playtest-log.ts"),
  join(root, "src/client/preferences.ts"),
  join(root, "src/client/prototype-assets.ts"),
  join(root, "src/client/rangeKey.ts"),
  join(root, "src/client/render/chart-room/fog.ts"),
  join(root, "src/client/render/chart-room/water.ts"),
  join(root, "src/client/sensor-picker.ts"),
  join(root, "src/client/storage.ts"),
  join(root, "src/client/touch-board.ts"),
  join(root, "src/client/turn-recap.ts"),
  join(root, "src/client/Tutorial.tsx"),
  join(root, "src/client/volume.ts"),
];

test("audited modules contain no module-level mutable state", () => {
  const violations: string[] = [];
  for (const file of auditedFiles) {
    const source = readFileSync(file, "utf8");
    const parsed = parseSync(file, source);
    expect(parsed.errors).toEqual([]);
    const rel = relative(root, file);
    for (const stmt of parsed.program.body) {
      if (!isNode(stmt)) continue;
      const decl =
        stmt.type === "ExportNamedDeclaration" && isNode(stmt.declaration)
          ? stmt.declaration
          : stmt;
      if (decl.type !== "VariableDeclaration") continue;
      if (decl.kind === "let" || decl.kind === "var") {
        violations.push(
          `${rel}:${lineOf(source, decl.start)} module-level ${decl.kind}`,
        );
        continue;
      }
      const declarations = Array.isArray(decl.declarations)
        ? decl.declarations
        : [];
      for (const d of declarations) {
        if (!isNode(d)) continue;
        const hit = findModuleMutableInit(isNode(d.init) ? d.init : null);
        if (hit) {
          violations.push(
            `${rel}:${lineOf(source, d.start)} module-level mutable ${hit}`,
          );
        }
      }
    }
  }
  expect(violations).toEqual([]);
});

test("audited modules contain no raw try/catch statements", () => {
  const violations: string[] = [];
  for (const file of auditedFiles) {
    const source = readFileSync(file, "utf8");
    const parsed = parseSync(file, source);
    expect(parsed.errors).toEqual([]);
    const rel = relative(root, file);
    walk(parsed.program, (node) => {
      if (node.type === "TryStatement") {
        violations.push(`${rel}:${lineOf(source, node.start)} raw try/catch`);
      }
    });
  }
  expect(violations).toEqual([]);
});

test("src/schema is a pure leaf and never imports from game, multiplayer, client, or worker", () => {
  const violations: string[] = [];
  const forbidden = /(?:^|\/)(?:game|multiplayer|client|worker)(?:\/|$)/;
  for (const file of collectFiles(join(root, "src/schema"))) {
    const source = readFileSync(file, "utf8");
    const parsed = parseSync(file, source);
    expect(parsed.errors).toEqual([]);
    const rel = relative(root, file);
    walk(parsed.program, (node) => {
      if (
        (node.type === "ImportDeclaration" ||
          node.type === "ExportNamedDeclaration" ||
          node.type === "ExportAllDeclaration" ||
          node.type === "ImportExpression" ||
          node.type === "TSImportType") &&
        isNode(node.source) &&
        node.source.type === "Literal" &&
        typeof node.source.value === "string" &&
        forbidden.test(node.source.value)
      ) {
        violations.push(
          `${rel}:${lineOf(source, node.start)} forbidden import "${node.source.value}"`,
        );
      }
    });
  }
  expect(violations).toEqual([]);
});

test("src/game never imports from multiplayer, client, or worker", () => {
  const violations: string[] = [];
  const forbidden = /(?:^|\/)(?:multiplayer|client|worker)(?:\/|$)/;
  for (const file of collectFiles(join(root, "src/game"))) {
    const source = readFileSync(file, "utf8");
    const parsed = parseSync(file, source);
    expect(parsed.errors).toEqual([]);
    const rel = relative(root, file);
    const checkSpecifier = (specifier: unknown, offset: number | undefined) => {
      if (typeof specifier === "string" && forbidden.test(specifier)) {
        violations.push(
          `${rel}:${lineOf(source, offset)} forbidden import "${specifier}"`,
        );
      }
    };
    walk(parsed.program, (node) => {
      if (
        (node.type === "ImportDeclaration" ||
          node.type === "ExportNamedDeclaration" ||
          node.type === "ExportAllDeclaration" ||
          node.type === "ImportExpression" ||
          node.type === "TSImportType") &&
        isNode(node.source) &&
        node.source.type === "Literal"
      ) {
        checkSpecifier(node.source.value, node.start);
      }
    });
  }
  expect(violations).toEqual([]);
});

test("src/multiplayer never imports from worker", () => {
  const violations: string[] = [];
  const forbidden = /(?:^|\/)worker(?:\/|$)/;
  for (const file of collectFiles(join(root, "src/multiplayer"))) {
    const source = readFileSync(file, "utf8");
    const parsed = parseSync(file, source);
    expect(parsed.errors).toEqual([]);
    const rel = relative(root, file);
    walk(parsed.program, (node) => {
      if (
        (node.type === "ImportDeclaration" ||
          node.type === "ExportNamedDeclaration" ||
          node.type === "ExportAllDeclaration" ||
          node.type === "ImportExpression" ||
          node.type === "TSImportType") &&
        isNode(node.source) &&
        node.source.type === "Literal" &&
        typeof node.source.value === "string" &&
        forbidden.test(node.source.value)
      ) {
        violations.push(
          `${rel}:${lineOf(source, node.start)} forbidden import "${node.source.value}"`,
        );
      }
    });
  }
  expect(violations).toEqual([]);
});

test("runtime code never imports zod or touches browser storage outside storage.ts", () => {
  const storageFile = join(root, "src/client/storage.ts");
  const violations: string[] = [];
  for (const file of [
    ...collectFiles(join(root, "src")),
    ...collectFiles(join(root, "worker")),
  ]) {
    const source = readFileSync(file, "utf8");
    const parsed = parseSync(file, source);
    expect(parsed.errors).toEqual([]);
    const rel = relative(root, file);
    walk(parsed.program, (node) => {
      if (
        (node.type === "ImportDeclaration" ||
          node.type === "ExportNamedDeclaration" ||
          node.type === "ExportAllDeclaration" ||
          node.type === "ImportExpression" ||
          node.type === "TSImportType") &&
        isNode(node.source) &&
        node.source.type === "Literal" &&
        node.source.value === "zod"
      ) {
        violations.push(
          `${rel}:${lineOf(source, node.start)} forbidden zod import`,
        );
      }
      if (
        file !== storageFile &&
        node.type === "Identifier" &&
        (node.name === "localStorage" || node.name === "sessionStorage")
      ) {
        violations.push(
          `${rel}:${lineOf(source, node.start)} direct ${node.name} access; use src/client/storage.ts`,
        );
      }
    });
  }
  expect(violations).toEqual([]);
});

test("aircraft and drone UI/validation avoid hardcoded 100 HP literals and client tables bind to PlayableKind", () => {
  const violations: string[] = [];
  for (const rel of [
    "src/client/unit-audio.ts",
    "src/client/render/unit-presentation.ts",
    "src/client/render/chart-room/damage.ts",
    "src/multiplayer/FieldGuide.tsx",
  ]) {
    const source = readFileSync(join(root, rel), "utf8");
    if (!source.includes("PlayableKind")) {
      violations.push(`${rel} must bind its table to PlayableKind`);
    }
  }
  for (const rel of [
    "src/game/planner.ts",
    "src/multiplayer/duel.ts",
    "src/multiplayer/seat-orders.ts",
    "src/multiplayer/admiral/orders.ts",
    "src/multiplayer/agent-api.ts",
  ]) {
    const source = readFileSync(join(root, rel), "utf8");
    if (!/from\s+["'](?:\.\.|\.\.\/\.\.)\/schema["']/.test(source)) {
      violations.push(
        `${rel} must consume shared schemas/rules from src/schema`,
      );
    }
  }
  const sessionSource = readFileSync(
    join(root, "src/multiplayer/session.ts"),
    "utf8",
  );
  if (!sessionSource.includes("hasReplayActivity")) {
    violations.push(
      "src/multiplayer/session.ts must use hasReplayActivity from turn-replay.ts",
    );
  }
  for (const rel of ["src/client/hangar.ts", "src/multiplayer/duel.ts"]) {
    const source = readFileSync(join(root, rel), "utf8");
    const matches = [
      ...source.matchAll(/\b(?:f\.)?hp\s*(?:>=|<)\s*100\b|\b100\s*-\s*hp\b/g),
    ];
    for (const m of matches) {
      violations.push(
        `${rel}:${lineOf(source, m.index)} hardcoded 100 HP literal; use aircraftHP or droneSpec.hp`,
      );
    }
  }
  expect(violations).toEqual([]);
});

test("treasury debits go through debitGold in src/game/production.ts and no public unit ships with an unresolved placeholder", () => {
  const productionFile = join(root, "src/game/production.ts");
  const violations: string[] = [];
  for (const file of [
    ...collectFiles(join(root, "src/game")),
    ...collectFiles(join(root, "src/multiplayer")),
    ...collectFiles(join(root, "src/client")),
  ]) {
    if (file === productionFile) continue;
    const source = readFileSync(file, "utf8");
    const parsed = parseSync(file, source);
    expect(parsed.errors).toEqual([]);
    const rel = relative(root, file);
    walk(parsed.program, (node) => {
      if (
        node.type === "AssignmentExpression" &&
        node.operator === "-=" &&
        isNode(node.left) &&
        node.left.type === "MemberExpression" &&
        isNode(node.left.object) &&
        node.left.object.type === "MemberExpression" &&
        isNode(node.left.object.property) &&
        node.left.object.property.type === "Identifier" &&
        node.left.object.property.name === "cash"
      ) {
        violations.push(
          `${rel}:${lineOf(source, node.start)} direct cash debit; use debitGold() from src/game/production.ts`,
        );
      }
    });
  }
  expect(violations).toEqual([]);
  expect(publicPlaceholderViolations()).toEqual([]);
});

// Ratchet on literal unit-kind, air-model, and format comparisons outside
// registries, rendering, audio tables, and tutorial. Counts may only decrease.
const literalComparisonCaps: Readonly<Record<string, number>> = {
  "src/client/islands.ts": 182,
  "src/multiplayer/admiral/player.ts": 87,
  "src/game/air.ts": 59,
  "src/game/isles.ts": 32,
  "src/game/computer-ai.ts": 30,
  "src/game/domination.ts": 29,
  "src/client/GameHud.tsx": 21,
  "src/game/missions.ts": 11,
  "src/game/pathfinding.ts": 19,
  "src/game/supply.ts": 15,
  "src/client/hangar.ts": 14,
  "src/game/production.ts": 14,
  "src/multiplayer/duel.ts": 14,
  "src/multiplayer/lobby.tsx": 13,
  "src/game/matchups.ts": 9,
  "src/game/flights.ts": 1,
  "src/game/vision.ts": 7,
  "src/game/intel.ts": 1,
  "src/game/units.ts": 6,
  "src/game/salvo.ts": 5,
  "src/game/ornithopter.ts": 3,
  "src/game/planner.ts": 7,
  "src/client/unit-audio.ts": 6,
  "src/game/archipelago-map.ts": 6,
  "src/multiplayer/agent-brief.ts": 6,
  "src/client/turn-recap.ts": 5,
  "src/multiplayer/flight-replay.ts": 5,
  "src/game/logistics.ts": 4,
  "src/game/survival.ts": 4,
  "src/game/fleet.ts": 3,
  "src/game/rail.ts": 3,
  "src/schema/catalog.ts": 3,
  "src/client/music-context.ts": 2,
  "src/game/emissions.ts": 2,
  "src/game/submarine-search.ts": 2,
  "src/multiplayer/seat-state.ts": 2,
  "src/client/alerts.ts": 1,
  "src/client/App.tsx": 1,
  "src/client/engine-audio.ts": 1,
  "src/client/final-board.ts": 1,
  "src/client/minimap.ts": 1,
  "src/client/playtest-log.ts": 1,
  "src/client/rangeKey.ts": 1,
  "src/client/sensor-picker.ts": 1,
  "src/game/capture.ts": 1,
  "src/game/damage-log.ts": 1,
  "src/game/free-for-all.ts": 1,
  "src/game/tactics.ts": 1,
  "src/multiplayer/room-core.ts": 1,
  "src/multiplayer/seat-orders.ts": 1,
  "src/schema/orders.ts": 1,
};

const literalComparisonPattern =
  /(?:===|!==)\s*"(?:armor|destroyer|frigate|battleship|carrier|submarine|cruiser|supply|landing|multirole|interceptor|bomber|awacs|drone|domination|trade|annihilation|crown|expedition|survival)"/g;

test("unit-kind, air-model, and format literal comparisons do not grow past the ratchet", () => {
  const violations: string[] = [];
  for (const file of collectFiles(join(root, "src"))) {
    const rel = relative(root, file).replaceAll("\\", "/");
    if (
      rel.startsWith("src/client/render/") ||
      rel.endsWith("/tutorial.ts") ||
      rel.endsWith("/unit-spec.ts") ||
      rel.endsWith("/experiments.ts") ||
      rel.endsWith("/glossary.ts") ||
      rel.endsWith("/FieldGuide.tsx") ||
      rel.endsWith("/sound.ts") ||
      rel.endsWith("/sound-bank.ts")
    )
      continue;
    const source = readFileSync(file, "utf8");
    const count = (source.match(literalComparisonPattern) ?? []).length;
    const cap = literalComparisonCaps[rel] ?? 0;
    if (count > cap) {
      violations.push(
        `${rel} has ${count} unit-kind/model/format literal comparisons (cap ${cap}); read capabilities from unit-spec.ts / experiments.ts instead`,
      );
    }
  }
  expect(violations).toEqual([]);
});

test("city-base ID arithmetic stays inside src/game/flights.ts (use cityBase / cityTileOfBase)", () => {
  const allowed = new Set([
    "src/game/flights.ts",
    "src/game/port-combat.ts",
    // Negative mesh/ribbon map keys for fighter visuals (-1 - f.id), not city bases.
    "src/client/render/archipelago.ts",
    "src/client/render/chart-room/damage.ts",
    // Geometry index math (-1 - i) for vessel symmetry, not city bases.
    "src/client/render/chart-room/vessels.ts",
  ]);
  const isLit = (node: unknown, n: number) =>
    isNode(node) && node.type === "Literal" && node.value === n;
  const isNeg = (node: unknown, inner: (arg: unknown) => boolean) =>
    isNode(node) &&
    node.type === "UnaryExpression" &&
    node.operator === "-" &&
    inner(node.argument);
  const isRef = (node: unknown) =>
    isNode(node) &&
    (node.type === "Identifier" || node.type === "MemberExpression");
  const violations: string[] = [];
  for (const file of collectFiles(join(root, "src"))) {
    const rel = relative(root, file).replaceAll("\\", "/");
    if (allowed.has(rel)) continue;
    const source = readFileSync(file, "utf8");
    const parsed = parseSync(file, source);
    expect(parsed.errors).toEqual([]);
    walk(parsed.program, (node) => {
      if (node.type !== "BinaryExpression" || node.operator !== "-") return;
      const negOneMinusRef =
        isNeg(node.left, (arg) => isLit(arg, 1)) && isRef(node.right);
      const negRefMinusOne = isNeg(node.left, isRef) && isLit(node.right, 1);
      if (negOneMinusRef || negRefMinusOne) {
        violations.push(
          `${rel}:${lineOf(source, node.start)} raw city-base arithmetic; use cityBase() / cityTileOfBase()`,
        );
      }
    });
  }
  expect(violations).toEqual([]);
});

test("src/game leaf modules have zero internal deps and no module sits in a value-import cycle", () => {
  const gameDir = join(root, "src/game");
  const files = collectFiles(gameDir);
  const fileSet = new Set(files);
  const adj = new Map<string, string[]>();
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    const parsed = parseSync(file, source);
    expect(parsed.errors).toEqual([]);
    const deps: string[] = [];
    for (const stmt of parsed.program.body) {
      if (!isNode(stmt)) continue;
      if (
        (stmt.type === "ImportDeclaration" ||
          stmt.type === "ExportNamedDeclaration" ||
          stmt.type === "ExportAllDeclaration") &&
        stmt.importKind !== "type" &&
        stmt.exportKind !== "type" &&
        isNode(stmt.source) &&
        stmt.source.type === "Literal" &&
        typeof stmt.source.value === "string" &&
        stmt.source.value.startsWith("./")
      ) {
        const target = join(gameDir, `${stmt.source.value.slice(2)}.ts`);
        if (fileSet.has(target)) deps.push(target);
      }
    }
    adj.set(file, deps);
  }
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  let inCycles = 0;
  function strongConnect(v: string) {
    indices.set(v, index);
    lowlink.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);
    for (const w of adj.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }
    if (lowlink.get(v) === indices.get(v)) {
      const scc: string[] = [];
      let w = "";
      while (w !== v) {
        w = stack.pop()!;
        onStack.delete(w);
        scc.push(w);
      }
      if (scc.length > 1) inCycles += scc.length;
    }
  }
  for (const file of files) {
    if (!indices.has(file)) strongConnect(file);
  }
  for (const leaf of ["mode-rules.ts", "hex.ts", "unit-spec.ts"]) {
    expect(adj.get(join(gameDir, leaf))).toEqual([]);
  }
  expect(inCycles).toBe(0);
});
