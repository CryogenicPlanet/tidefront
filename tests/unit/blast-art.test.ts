import { expect, test } from "bun:test";
import {
  blastDetails,
  dustSkirt,
} from "../../src/client/render/chart-room/blast";

function stamps(kind: Parameters<typeof blastDetails>[1], time: number) {
  const rows: number[][] = [];
  blastDetails(
    (...p) => rows.push(p),
    kind,
    11,
    kind === "air" ? 3.1 : 0.3,
    -4,
    time,
    0.74,
    undefined,
  );
  return rows;
}

test("secondary sea flashes light distinct regions, land and air impacts skip them", () => {
  const glints = (t: number) =>
    stamps("heavy", t).filter((s) => s[6] === 7 && s[10] > 0.45);
  expect(glints(0.3)).toHaveLength(0);
  const a = glints(0.44),
    b = glints(0.95);
  expect(a).toHaveLength(1);
  expect(b).toHaveLength(1);
  expect(a[0][0]).not.toEqual(b[0][0]);
  for (const kind of [
    "air",
    "land",
    "heavyLand",
    "water",
    "deep",
    "overhead",
    "breakup",
  ] as const)
    expect(stamps(kind, 0.44).some((s) => s[6] === 7)).toBe(false);
});

test("all supplementary blast elements age out deterministically within their event budget", () => {
  for (const kind of [
    "heavy",
    "air",
    "land",
    "heavyLand",
    "water",
    "deep",
    "overhead",
    "breakup",
  ] as const) {
    for (const t of [0, 0.23, 0.46, 0.91, 1.39, 1.8, 2.26]) {
      const rows = stamps(kind, t);
      expect(rows).toEqual(stamps(kind, t));
      expect(rows.every((row) => row.every(Number.isFinite))).toBeTrue();
      expect(rows.length).toBeLessThan(96);
    }
    expect(stamps(kind, 2.59)).toHaveLength(0);
  }
  const rows: number[][] = [];
  dustSkirt((...args) => rows.push(args), 0, 0, 0.57, 1.15, true);
  expect(rows).toHaveLength(14);
});
