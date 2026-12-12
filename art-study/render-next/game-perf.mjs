// Build the real islands entry, UI, shaders and rules in memory. All resource
// requests are fulfilled by Playwright. No test server or gameplay hooks.
import { buildGame } from "./game-build.mjs";
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const cwd = import.meta.dirname,
  root = resolve(cwd, "../..");
const [tag = "main"] = process.argv.slice(2);
const out = join(cwd, "images", tag);
await mkdir(out, { recursive: true });
const profile = process.env.PROFILE === "1";
const candidate = process.env.STUDY === "1";
const assets = new Map();
const result = await buildGame({ candidate, profile });
const modules = new Set();
const hash = createHash("sha256");
for (const output of [result].flat())
  for (const item of output.output) {
    const body = Buffer.from(item.type === "asset" ? item.source : item.code);
    hash.update(body);
    assets.set("/" + item.fileName, body);
    if (item.type === "chunk")
      for (const key of Object.keys(item.modules)) modules.add(key);
  }
const renderer = [...modules].find((k) => k.endsWith("/render/archipelago.ts"));
assert.equal(
  renderer,
  join(candidate ? cwd : root, "src/client/render/archipelago.ts"),
);
assert([...modules].some((k) => k.endsWith("/chart-room/sailing.ts")));
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-webgl", "--ignore-gpu-blocklist"],
});
const report = {
  renderer,
  hash: hash.digest("hex"),
  dpr: Number(process.env.DPR ?? 1),
  scenarios: {},
};
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: report.dpr,
  });
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on("console", (e) => {
    if (e.type() === "error") console.error(e.text().slice(0, 300));
  });
  await page.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = assets.get(path);
    if (!body) return route.abort();
    const contentType = path.endsWith(".html")
      ? "text/html"
      : path.endsWith(".js")
        ? "text/javascript"
        : path.endsWith(".css")
          ? "text/css"
          : "font/woff2";
    return route.fulfill({ contentType, body });
  });
  await page.addInitScript((trace) => {
    // Optional diagnostic runs count work rather than using wall time to
    // infer which GL operations were removed.
    let counters;
    if (trace) {
      const gl = WebGL2RenderingContext.prototype;
      for (const name of [
        "useProgram",
        "drawElements",
        "drawArrays",
        "drawElementsInstanced",
        "drawArraysInstanced",
        "compileShader",
        "texSubImage2D",
      ]) {
        const original = gl[name];
        gl[name] = function (...args) {
          if (counters) {
            if (name === "texSubImage2D") {
              if (typeof args[4] === "number" && typeof args[5] === "number") {
                const [w, h] = [args[4], args[5]];
                if (w === 2048 && h === 2048) counters.fullMaps++;
                if (w === 65 && h === 65) counters.patches++;
              }
            } else if (name.startsWith("draw")) counters.draws++;
            else counters[name]++;
          }
          return original.apply(this, args);
        };
      }
    }
    // Time browser callbacks and the GL commands in each game frame without
    // intercepting the board implementation. Query results are read later.
    const raf = requestAnimationFrame.bind(window);
    let last = 0,
      lastStart = 0;
    const rows = [];
    let gl, ext;
    window.requestAnimationFrame = (callback) =>
      raf((stamp) => {
        if (!gl) {
          gl = document
            .querySelector("canvas[data-chart-room]")
            ?.getContext("webgl2");
          ext = gl?.getExtension("EXT_disjoint_timer_query_webgl2");
        }
        if (!gl || stamp === last) return callback(stamp);
        if (trace)
          counters = {
            draws: 0,
            useProgram: 0,
            compileShader: 0,
            fullMaps: 0,
            patches: 0,
          };
        const q = ext ? gl.createQuery() : null;
        const frame = stamp - last;
        last = stamp;
        if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
        const start = performance.now();
        const wall = start - lastStart;
        lastStart = start;
        try {
          callback(stamp);
        } finally {
          const js = performance.now() - start;
          if (q) gl.endQuery(ext.TIME_ELAPSED_EXT);
          rows.push({ frame, wall, js, q, counters });
          counters = undefined;
        }
      });
    let turnStart;
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.shiftKey && event.key === "Enter") turnStart = rows.length;
      },
      true,
    );
    window.sample = async (n) => {
      if (ext) gl.getParameter(ext.GPU_DISJOINT_EXT);
      const offset = turnStart ?? rows.length;
      turnStart = undefined;
      while (rows.length < offset + n + 5) await new Promise(raf);
      const data = rows.slice(offset, offset + n);
      const stats = (values) => {
        const a = values.sort((a, b) => a - b);
        const p = (x) => Number(a[Math.floor(a.length * x)]?.toFixed(3));
        return { n: a.length, median: p(0.5), p95: p(0.95), max: a.at(-1) };
      };
      const gpu =
        !ext || gl.getParameter(ext.GPU_DISJOINT_EXT)
          ? []
          : data
              .filter(({ q }) =>
                gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE),
              )
              .map(({ q }) => gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      for (const { q } of rows.splice(0, offset + n)) if (q) gl.deleteQuery(q);
      return {
        ...(trace
          ? {
              gl: Object.fromEntries(
                Object.keys(data[0].counters).map((key) => {
                  const values = data.map((v) => v.counters[key]);
                  return [
                    key,
                    {
                      ...stats(values),
                      total: values.reduce((a, b) => a + b, 0),
                    },
                  ];
                }),
              ),
            }
          : {}),
        interval: stats(data.map((v) => v.frame)),
        callbackInterval: stats(data.map((v) => v.wall)),
        longCallbacks: data.filter((v) => v.js > 1000 / 60).length,
        callbackGapsOver25ms: data.filter((v) => v.wall > 25).length,
        js: stats(data.map((v) => v.js)),
        gpu: stats(gpu),
      };
    };
  }, process.env.TRACE_GL === "1");
  console.log(report.renderer, report.hash);
  await page.goto(
    "https://tidefront.invalid/islands.html?mission=domination&quality=" +
      (process.env.QUALITY ?? "ultra"),
  );
  await page.locator("canvas[data-chart-room]").waitFor();
  await page.locator(".city.blue").first().waitFor();
  report.navigationToHudMs = await page.evaluate(() => performance.now());
  await page.waitForTimeout(600);
  if (await page.locator("#briefing:popover-open").count())
    await page.keyboard.press("Escape");
  report.screen = await page.evaluate(() => {
    const c = document.querySelector("canvas[data-chart-room]");
    const gl = c.getContext("webgl2"),
      info = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      quality: c.dataset.chartRoom,
      width: c.width,
      height: c.height,
      gpu: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown",
    };
  });
  console.log(report.screen);
  const phase = () =>
    page.locator("#phase").evaluate((el) => el.firstChild?.textContent?.trim());
  assert.equal(await phase(), "Planning");
  const measure = async (name, frames = 120) => {
    const result = await page.evaluate((n) => window.sample(n), frames);
    report.scenarios[name] = result;
    console.log(name, JSON.stringify(result));
    await page.screenshot({ path: join(out, name + ".png") });
  };
  await measure("planning");
  await page.locator('.unit.blue[data-name^="Destroyer"]').first().click();
  await page.locator("[data-movement]").first().waitFor({ state: "attached" });
  await measure("selected");
  const dest = await page
    .locator("[data-movement]")
    .first()
    .evaluate((el) => {
      const positions = el
        .getAttribute("d")
        .split("M")
        .slice(1)
        .map((ring) => {
          const xy = ring
            .slice(0, -1)
            .split("L")
            .map((pt) => pt.split(",").map(Number));
          return [0, 1].map(
            (i) => xy.reduce((v, a) => v + a[i], 0) / xy.length,
          );
        });
      return positions
        .filter(
          ([x, y]) =>
            x > 200 &&
            y > 95 &&
            x < 1220 &&
            y < 740 &&
            document.elementFromPoint(x, y) ===
              document.querySelector("canvas[data-chart-room]"),
        )
        .sort(([a], [b]) => b - a)[0];
    });
  assert(dest);
  if (process.env.INPUT === "1") {
    await page.mouse.move(...dest);
    await measure("hover", 90);
    await page.keyboard.down("ArrowRight");
    await measure("pan", 60);
    await page.keyboard.up("ArrowRight");
    await page.keyboard.press("Home");
    await page.waitForTimeout(400);
    // The home animation may change projected coordinates. Use the
    // selected unit's current movement overlay to verify the destination.
    assert(
      await page
        .locator("[data-movement]")
        .first()
        .evaluate((el, [x, y]) => el.isPointInFill(new DOMPoint(x, y)), dest),
    );
  }
  await page.mouse.click(...dest);
  const cdp = profile ? await page.context().newCDPSession(page) : null;
  if (cdp) {
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
    await cdp.send("Profiler.start");
  }
  await page.keyboard.press("Shift+Enter");
  assert.equal(
    await phase(),
    "Resolving",
    "Expected actual solo turn playback",
  );
  await measure("turn", 150);
  if (cdp) {
    const { profile } = await cdp.send("Profiler.stop");
    const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
    const inclusive = new Map(),
      self = new Map();
    function add(map, name, v) {
      map.set(name, (map.get(name) || 0) + v);
    }
    const stack = new Set();
    function visit(id) {
      const node = nodes.get(id),
        frame = node.callFrame;
      const name = frame.functionName;
      const key =
        name +
        "@" +
        frame.url.split("/").pop() +
        ":" +
        (frame.lineNumber + 1) +
        ":" +
        (frame.columnNumber + 1);
      const first = !stack.has(key);
      stack.add(key);
      let hits = node.hitCount;
      for (const child of node.children ?? []) hits += visit(child);
      if (name && !name.startsWith("(")) {
        if (first) add(inclusive, key, hits);
        add(self, key, node.hitCount);
      }
      if (first) stack.delete(key);
      return hits;
    }
    const totalSamples = visit(profile.nodes[0].id);
    const top = (map) => [...map].sort((a, b) => b[1] - a[1]).slice(0, 30);
    report.profile = {
      totalSamples,
      inclusive: top(inclusive),
      self: top(self),
    };
    console.log(JSON.stringify(report.profile));
    await cdp.detach();
  }
  if (process.env.DEPTH === "1") {
    await page.locator("#phase").filter({ hasText: "Planning" }).waitFor();
    const sub = page.locator('.unit.blue[data-name^="Submarine"]').first();
    await sub.click();
    const bounds = await sub.boundingBox();
    assert(bounds);
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y - 22);
    await page.mouse.wheel(0, -960);
    await page.waitForTimeout(350);
    const dive = page.getByRole("button", { name: /^Dive/ });
    const surface = page.getByRole("button", { name: /^Surface/ });
    await dive.click();
    await surface.waitFor();
    await measure("dive", 96);
    await surface.click();
    await dive.waitFor();
    await measure("surface", 96);
    await page.keyboard.press("Escape");
  }
  await page.mouse.move(700, 390);
  await page.mouse.wheel(0, 2600);
  await page.waitForTimeout(350);
  await measure("overview");
  assert.deepEqual(errors, []);
  await writeFile(join(out, "game.json"), JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
