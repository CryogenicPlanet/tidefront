import { Effect, Option, Schema } from "effect";
import {
  analyticsApp,
  productionHost,
  ReportSchema,
} from "../src/analytics/events";
import { readBody } from "../src/multiplayer/body";

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(ReportSchema), {
  onExcessProperty: "error",
});

type AnalyticsEnv = {
  POSTHOG_PROJECT_KEY: string;
  ANALYTICS_LIMIT: {
    limit(input: { key: string }): Promise<{ success: boolean }>;
  };
};

const status = (status: number) => new Response(null, { status });

// The caller never waits on reporting. Return the upstream result for diagnostics,
// but never relay request headers, account details, or the upstream response body.
export async function forwardAnalytics(
  request: Request,
  env: AnalyticsEnv,
  send: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  const origin = "https://" + productionHost;
  if (request.method !== "POST") return status(405);
  if (
    new URL(request.url).origin !== origin ||
    request.headers.get("Origin") !== origin
  )
    return status(403);
  if (
    request.headers.get("DNT") === "1" ||
    request.headers.get("Sec-GPC") === "1"
  )
    return status(204);
  if (!/^phc_[A-Za-z0-9_-]+$/.test(env.POSTHOG_PROJECT_KEY)) return status(503);
  if (!request.body) return status(400);
  const budget = await env.ANALYTICS_LIMIT.limit({
    key: request.headers.get("CF-Connecting-IP") ?? "local",
  });
  if (!budget.success) return status(429);
  const data = await Effect.runPromise(
    readBody(request.body, 2048).pipe(Effect.option),
  );
  if (Option.isNone(data)) return status(413);
  const report = decode(data.value);
  if (Option.isNone(report)) return status(400);
  const { uuid, distinct_id, visit_id, input, payload } = report.value;
  const body = JSON.stringify({
    api_key: env.POSTHOG_PROJECT_KEY,
    uuid,
    distinct_id,
    event: payload.event,
    properties: {
      ...payload.properties,
      app: analyticsApp,
      visit_id,
      input,
      schema_version: 1,
      $process_person_profile: false,
      $geoip_disable: true,
      $ip: "0.0.0.0",
    },
  });
  const result = await Effect.runPromise(
    Effect.tryPromise(() =>
      send("https://us.i.posthog.com/i/v0/e/", {
        method: "POST",
        // This Workers compatibility date supports manual redirects. A 3xx fails the ok check.
        redirect: "manual",
        signal: AbortSignal.timeout(5000),
        headers: { "Content-Type": "application/json" },
        body,
      }),
    ).pipe(Effect.option),
  );
  return status(Option.isSome(result) && result.value.ok ? 204 : 502);
}
