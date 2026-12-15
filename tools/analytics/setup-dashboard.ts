// Creates or updates the Tidefront dashboard in PostHog. Safe to run again.
//
//   bun tools/analytics/setup-dashboard.ts           # print the plan
//   bun tools/analytics/setup-dashboard.ts --apply   # check queries, then write
//
// --apply needs POSTHOG_PROJECT_ID and POSTHOG_PERSONAL_API_KEY with the scopes
// dashboard:write, insight:write and query:read. Set POSTHOG_APP_HOST for EU.
import { Data, Effect, Schema } from "effect";
import { dashboard, insights, type Insight } from "./insights";

export class PostHogError extends Data.TaggedError("PostHogError")<{
  readonly message: string;
}> {}

/** One call to the project API. `path` is relative to the project. */
export type Request = (
  method: "GET" | "POST" | "PATCH",
  path: string,
  body?: unknown,
) => Effect.Effect<unknown, PostHogError>;

const Row = Schema.Struct({
  id: Schema.Int,
  name: Schema.NullOr(Schema.String),
});
const decodeRow = Schema.decodeUnknownEffect(Row);
const decodePage = Schema.decodeUnknownEffect(
  Schema.Struct({
    next: Schema.optional(Schema.NullOr(Schema.String)),
    results: Schema.Array(Row),
  }),
);
const unexpected = (path: string) => () =>
  new PostHogError({ message: "Unexpected PostHog reply from " + path });

const pageSize = 100;
const list = Effect.fn("PostHog.list")(function* (
  request: Request,
  path: string,
) {
  const rows: (typeof Row.Type)[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const reply = yield* request(
      "GET",
      `${path}&limit=${pageSize}&offset=${offset}`,
    );
    const page = yield* decodePage(reply).pipe(
      Effect.mapError(unexpected(path)),
    );
    rows.push(...page.results);
    if (!page.next) return rows;
  }
});

// Two rows with our name means someone copied one. Never guess which to edit.
const findOnly = Effect.fn("PostHog.findOnly")(function* (
  rows: readonly (typeof Row.Type)[],
  name: string,
) {
  const found = rows.filter((row) => row.name === name);
  if (found.length > 1)
    return yield* new PostHogError({
      message: `Found ${found.length} items named "${name}". Rename the copies, then run again.`,
    });
  return found[0];
});

export function insightQuery({ sql, lines }: Insight) {
  return {
    kind: "DataVisualizationNode",
    source: { kind: "HogQLQuery", query: sql.trim() },
    ...(lines
      ? {
          display: "ActionsLineGraph",
          chartSettings: {
            xAxis: { column: lines[0] },
            yAxis: lines.slice(1).map((column) => ({ column })),
          },
        }
      : { display: "ActionsTable" }),
  };
}

export const syncDashboard = Effect.fn("PostHog.syncDashboard")(function* (
  request: Request,
) {
  // Run every query first, so a bad one leaves the project untouched.
  for (const insight of insights)
    yield* request("POST", "query/", {
      query: { kind: "HogQLQuery", query: insight.sql.trim() },
    }).pipe(
      Effect.mapError(
        (error) =>
          new PostHogError({ message: `${insight.name}: ${error.message}` }),
      ),
    );

  const boards = yield* list(
    request,
    "dashboards/?search=" + encodeURIComponent(dashboard.name),
  );
  const board = yield* findOnly(boards, dashboard.name);
  const saved = yield* request(
    board ? "PATCH" : "POST",
    board ? `dashboards/${board.id}/` : "dashboards/",
    dashboard,
  );
  const { id } = yield* decodeRow(saved).pipe(
    Effect.mapError(unexpected("dashboards/")),
  );

  const existing = board
    ? yield* list(request, `insights/?basic=true&dashboards=[${id}]`)
    : [];
  const changes: string[] = [];
  for (const insight of insights) {
    const found = yield* findOnly(existing, insight.name);
    const content = {
      name: insight.name,
      description: insight.description,
      query: insightQuery(insight),
    };
    yield* found
      ? request("PATCH", `insights/${found.id}/`, content)
      : request("POST", "insights/", {
          ...content,
          saved: true,
          dashboards: [id],
        });
    changes.push((found ? "Updated " : "Created ") + insight.name);
  }
  return { id, changes };
});

const ConfigSchema = Schema.Struct({
  key: Schema.String.check(Schema.isPattern(/^ph[a-z]_\S+$/)),
  project: Schema.String.check(Schema.isPattern(/^\d+$/)),
  host: Schema.Literals(["https://us.posthog.com", "https://eu.posthog.com"]),
});

function projectApi(config: typeof ConfigSchema.Type): Request {
  return (method, path, body) =>
    Effect.tryPromise({
      try: async () => {
        const response = await fetch(
          `${config.host}/api/projects/${config.project}/${path}`,
          {
            method,
            headers: {
              Authorization: "Bearer " + config.key,
              "Content-Type": "application/json",
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          },
        );
        const text = await response.text();
        return { ok: response.ok, status: response.status, text };
      },
      catch: () => new PostHogError({ message: "Could not reach PostHog" }),
    }).pipe(
      Effect.flatMap(({ ok, status, text }) =>
        ok
          ? Effect.try({
              try: (): unknown => JSON.parse(text),
              catch: unexpected(path),
            })
          : Effect.fail(
              new PostHogError({
                message: `${method} ${path} returned ${status}: ${text.slice(0, 300)}`,
              }),
            ),
      ),
    );
}

const main = Effect.gen(function* () {
  if (!process.argv.includes("--apply")) {
    console.log(`${dashboard.name}\n${dashboard.description}`);
    for (const { name, description, sql } of insights)
      console.log(`\n## ${name}\n${description}\n${sql.trim()}`);
    console.log("\nNothing was sent. Add --apply to write this to PostHog.");
    return;
  }
  const config = yield* Schema.decodeUnknownEffect(ConfigSchema)({
    key: process.env.POSTHOG_PERSONAL_API_KEY,
    project: process.env.POSTHOG_PROJECT_ID,
    host: process.env.POSTHOG_APP_HOST || "https://us.posthog.com",
  }).pipe(
    Effect.mapError(
      () =>
        new PostHogError({
          message:
            "Set POSTHOG_PERSONAL_API_KEY, a numeric POSTHOG_PROJECT_ID and, for EU, POSTHOG_APP_HOST.",
        }),
    ),
  );
  const { id, changes } = yield* syncDashboard(projectApi(config));
  console.log(changes.join("\n"));
  console.log(`${config.host}/project/${config.project}/dashboard/${id}`);
});

if (import.meta.main)
  await Effect.runPromise(
    main.pipe(
      Effect.catchTag("PostHogError", (error) =>
        Effect.sync(() => {
          console.error(error.message);
          process.exitCode = 1;
        }),
      ),
    ),
  );
