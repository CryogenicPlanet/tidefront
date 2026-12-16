import { expect, test } from "bun:test";
import { forwardAnalytics } from "../../worker/analytics";

const origin = "https://tidefront.slop.cryo.wtf";
const report = {
  uuid: crypto.randomUUID(),
  distinct_id: crypto.randomUUID(),
  visit_id: crypto.randomUUID(),
  input: "touch",
  payload: { event: "visit_started", properties: { returning: true } },
};
const env = {
  POSTHOG_PROJECT_KEY: "phc_test",
  ANALYTICS_LIMIT: { limit: async () => ({ success: true }) },
};
function request(body: unknown = report, headers = {}) {
  return new Request(origin + "/api/analytics", {
    method: "POST",
    headers: {
      origin,
      cookie: "private",
      "CF-Connecting-IP": "192.0.2.1",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

test("only approved fields and the configured project reach PostHog", async () => {
  const sent: Request[] = [];
  const response = await forwardAnalytics(request(), env, async (url, init) => {
    sent.push(new Request(url, init));
    return new Response("private");
  });
  expect(response.status).toBe(204);
  expect(await response.text()).toBe("");
  expect(sent).toHaveLength(1);
  expect(sent[0].url).toBe("https://us.i.posthog.com/i/v0/e/");
  expect(sent[0].redirect).toBe("manual");
  expect([...sent[0].headers]).toEqual([["content-type", "application/json"]]);
  expect(await sent[0].json()).toEqual({
    api_key: "phc_test",
    uuid: report.uuid,
    distinct_id: report.distinct_id,
    event: "visit_started",
    properties: {
      app: "tidefront",
      visit_id: report.visit_id,
      input: "touch",
      returning: true,
      schema_version: 1,
      $geoip_disable: true,
      $ip: "0.0.0.0",
      $process_person_profile: false,
    },
  });
});

test("malformed, private and untrusted requests don't reach PostHog", async () => {
  let calls = 0;
  const send = async () => {
    calls++;
    return new Response();
  };
  for (const body of [
    { ...report, api_key: "phc_wrong" },
    { ...report, distinct_id: "real name" },
    { ...report, payload: { event: "other", properties: {} } },
    {
      ...report,
      payload: {
        ...report.payload,
        properties: { returning: true, invite: "private" },
      },
    },
  ])
    expect((await forwardAnalytics(request(body), env, send)).status).toBe(400);
  for (const headers of [{ DNT: "1" }, { "Sec-GPC": "1" }])
    expect(
      (await forwardAnalytics(request(report, headers), env, send)).status,
    ).toBe(204);
  expect(
    (
      await forwardAnalytics(
        request(report, { origin: "https://other.example" }),
        env,
        send,
      )
    ).status,
  ).toBe(403);
  expect(
    (await forwardAnalytics(request("x".repeat(2048)), env, send)).status,
  ).toBe(413);
  expect(
    (
      await forwardAnalytics(
        request(),
        { ...env, POSTHOG_PROJECT_KEY: "phx_private" },
        send,
      )
    ).status,
  ).toBe(503);
  expect(
    (
      await forwardAnalytics(
        request(),
        {
          ...env,
          ANALYTICS_LIMIT: { limit: async () => ({ success: false }) },
        },
        send,
      )
    ).status,
  ).toBe(429);
  expect(calls).toBe(0);
});

test("an upstream failure is contained without a second delivery", async () => {
  let calls = 0;
  const result = await forwardAnalytics(request(), env, async () => {
    calls++;
    throw new Error("offline");
  });
  expect(result.status).toBe(502);
  expect(calls).toBe(1);
});
