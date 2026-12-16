import { expect, test } from "bun:test";
import { Effect } from "effect";
import { dashboard, insights } from "../../tools/analytics/insights";
import {
  PostHogError,
  syncDashboard,
  type Request,
} from "../../tools/analytics/setup-dashboard";

type Item = { id: number; name: string };
const nameOf = (body: unknown) =>
  typeof body === "object" &&
  body !== null &&
  "name" in body &&
  typeof body.name === "string"
    ? body.name
    : "";

function fakeProject(failQuery = false) {
  const items = { dashboards: [] as Item[], insights: [] as Item[] };
  const writes: string[] = [];
  const request: Request = (method, path, body) => {
    if (path === "query/")
      return failQuery
        ? Effect.fail(new PostHogError({ message: "bad query" }))
        : Effect.succeed({ results: [] });
    const kind = path.startsWith("dashboards") ? "dashboards" : "insights";
    if (method === "GET") {
      // Serve one row per page to exercise paging.
      const offset = Number(/offset=(\d+)/.exec(path)?.[1]) / 100;
      const next = offset + 1 < items[kind].length ? "more" : null;
      return Effect.succeed({
        next,
        results: items[kind].slice(offset, offset + 1),
      });
    }
    writes.push(method + " " + path);
    if (method === "PATCH")
      return Effect.succeed({
        id: Number(/\d+/.exec(path)?.[0]),
        name: nameOf(body),
      });
    const item = { id: items[kind].length + 1, name: nameOf(body) };
    items[kind].push(item);
    return Effect.succeed(item);
  };
  return { items, writes, request };
}

test("all event scans are scoped to Tidefront in a shared project", () => {
  for (const { sql } of insights) {
    const scans = sql.match(/\b(?:FROM|JOIN) events\b/gi) ?? [];
    expect(scans.length).toBeGreaterThan(0);
    expect(
      sql.match(/WHERE (?:e\.)?properties\.app = 'tidefront' AND /g),
    ).toHaveLength(scans.length);
  }
});

test("running the dashboard setup twice updates instead of duplicating", async () => {
  const { items, writes, request } = fakeProject();
  await Effect.runPromise(syncDashboard(request));
  expect(items.dashboards.map((d) => d.name)).toEqual([dashboard.name]);
  expect(items.insights.map((i) => i.name)).toEqual(
    insights.map((i) => i.name),
  );
  writes.length = 0;
  const again = await Effect.runPromise(syncDashboard(request));
  expect(writes.every((write) => write.startsWith("PATCH "))).toBeTrue();
  expect(again.changes).toHaveLength(insights.length);
  expect(items.insights).toHaveLength(insights.length);
});

test("a rejected query or an ambiguous name writes nothing", async () => {
  const bad = fakeProject(true);
  expect(
    await Effect.runPromise(Effect.flip(syncDashboard(bad.request))),
  ).toBeInstanceOf(PostHogError);
  expect(bad.writes).toEqual([]);

  const copied = fakeProject();
  copied.items.dashboards.push(
    { id: 1, name: dashboard.name },
    { id: 2, name: dashboard.name },
  );
  const error = await Effect.runPromise(
    Effect.flip(syncDashboard(copied.request)),
  );
  expect(error.message).toContain("Found 2");
  expect(copied.writes).toEqual([]);
});
