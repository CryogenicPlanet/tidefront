// Build the React entry, UI, shaders and rules in memory. All resource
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
const prepareAudio = process.env.AUDIO_PREPARE === "1";
const result = await buildGame({ candidate, profile, prepareAudio });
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
const fps = process.env.FPS === "1";
if (fps && process.env.TRACE_GL === "1")
  throw Error("Use separate FPS and TRACE_GL runs");
const turnOnly = fps && process.env.TURN_ONLY === "1";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-webgl", "--ignore-gpu-blocklist"],
});
const report = {
  renderer,
  hash: hash.digest("hex"),
  dpr: Number(process.env.DPR ?? 1),
  scenarios: {},
  fps,
  turnOnly,
  prepareAudio,
  chrome: browser.version(),
};
try {
  const page = await browser.newPage({
    viewport: {
      width: Number(process.env.WIDTH ?? 1440),
      height: Number(process.env.HEIGHT ?? 900),
    },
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
  if (process.env.AUDIO_PROBE === "1") {
    // Diagnostic only. Pass every constructor argument through unchanged.
    await page.addInitScript(() => {
      window.firstInput = [];
      const mark = (name) => window.firstInput.push([name, performance.now()]);
      window.addEventListener("pointerdown", () => mark("pointerdown"), {
        capture: true,
        once: true,
      });
      window.addEventListener("click", () => mark("click"), {
        capture: true,
        once: true,
      });
      window.AudioContext = new Proxy(window.AudioContext, {
        construct(Target, args, newTarget) {
          mark("audio-start");
          const ctx = Reflect.construct(Target, args, newTarget);
          mark("audio-end");
          window.probeAudio = ctx;
          ctx.addEventListener("statechange", () => mark(ctx.state));
          return ctx;
        },
      });
    });
  }
  const session = fps ? await page.context().newCDPSession(page) : null;
  const timeline = [];
  if (session && process.env.CPU) {
    report.cpuSlowdown = Number(process.env.CPU);
    await session.send("Emulation.setCPUThrottlingRate", {
      rate: report.cpuSlowdown,
    });
  }
  session?.on("Tracing.dataCollected", ({ value }) => {
    for (const event of value)
      if (
        event.name === "Display::FrameDisplayed" ||
        event.name.startsWith("start-") ||
        event.name.startsWith("end-")
      )
        timeline.push(event);
  });
  await page.addInitScript(
    ({ trace, fps }) => {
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
          "bufferData",
          "texSubImage2D",
        ]) {
          const original = gl[name];
          gl[name] = function (...args) {
            if (counters) {
              if (name === "bufferData")
                counters.bufferBytes +=
                  typeof args[1] === "number"
                    ? args[1]
                    : (args[1]?.byteLength ?? 0);
              else if (name === "texSubImage2D") {
                if (
                  typeof args[4] === "number" &&
                  typeof args[5] === "number"
                ) {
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
      if (fps) {
        // Only count a callback that actually issued WebGL work on the board.
        // One frame can contain several clears (shadow, reflection and color).
        const proto = WebGL2RenderingContext.prototype,
          clear = proto.clear;
        let rendered = false,
          previous = 0;
        proto.clear = function (mask) {
          if (this.canvas.dataset?.chartRoom) rendered = true;
          return clear.call(this, mask);
        };
        window.requestAnimationFrame = (cb) =>
          raf((stamp) => {
            rendered = false;
            const start = performance.now();
            cb(stamp);
            if (rendered && last !== stamp) {
              const now = performance.now();
              if (previous)
                rows.push({
                  wall: now - previous,
                  frame: stamp - last,
                  js: now - start,
                  at: now,
                });
              previous = now;
              last = stamp;
            }
          });
        let turnAt;
        window.addEventListener(
          "pointerdown",
          () => performance.mark("start-input"),
          { capture: true, once: true },
        );
        window.addEventListener(
          "keydown",
          (e) => {
            if (e.shiftKey && e.key === "Enter") {
              turnAt = rows.length;
              performance.mark("start-turn");
            }
          },
          true,
        );
        window.sample = async (n, name) => {
          const offset = turnAt ?? rows.length;
          const timeout = performance.now() + 12000;
          if (turnAt === undefined) performance.mark("start-" + name);
          turnAt = undefined;
          const base = rows[offset - 1]?.at ?? performance.now();
          while (
            rows.length <= offset ||
            rows.at(-1).at - base < (n * 1000) / 60
          ) {
            if (performance.now() > timeout)
              throw Error("Missing WebGL frames during " + name);
            await new Promise(raf);
          }
          performance.mark("end-" + name);
          const data = rows.slice(offset),
            ms = data.map((r) => r.wall);
          rows.splice(0, Math.max(0, rows.length - 1));
          const sorted = [...ms].sort((a, b) => b - a);
          const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
          const slow = sorted.slice(0, Math.ceil(ms.length * 0.01));
          return {
            n: ms.length,
            ms: ms.length * mean(ms),
            fps: 1000 / mean(ms),
            onePercentLow: 1000 / mean(slow),
            p95: sorted[Math.floor(ms.length * 0.05)],
            p99: sorted[Math.floor(ms.length * 0.01)],
            max: sorted[0],
            over25: ms.filter((m) => m > 25).length,
            over50: ms.filter((m) => m > 50).length,
            jsMean: mean(data.map((r) => r.js)),
            msPerFrame: ms.map((m) => +m.toFixed(3)),
          };
        };
        return;
      }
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
              bufferBytes: 0,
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
        for (const { q } of rows.splice(0, offset + n))
          if (q) gl.deleteQuery(q);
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
    },
    { trace: process.env.TRACE_GL === "1", fps },
  );
  console.log(report.renderer, report.hash);
  await page.goto(
    "https://tidefront.invalid/index.html?mission=domination&quality=" +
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
      drawingBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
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
    const result = await page.evaluate(
      ([n, name]) => window.sample(n, name),
      [frames, name],
    );
    report.scenarios[name] = result;
    console.log(name, JSON.stringify({ ...result, msPerFrame: undefined }));
    if (!fps) await page.screenshot({ path: join(out, name + ".png") });
  };
  await session?.send("Tracing.start", {
    categories: "blink.user_timing,disabled-by-default-display.framedisplayed",
    transferMode: "ReportEvents",
  });
  if (session) await page.waitForTimeout(240);
  if (!turnOnly) await measure("planning");
  await page.locator('.unit.blue[data-name^="Destroyer"]').first().click();
  await page.locator("[data-movement]").first().waitFor({ state: "attached" });

  if (turnOnly) await page.waitForTimeout(450);
  else await measure("selected");
  if (process.env.AUDIO_PROBE === "1") {
    report.firstInput = await page.evaluate(() => window.firstInput);
    report.audioState = await page.evaluate(() => window.probeAudio?.state);
    console.log("First input", report.firstInput, report.audioState);
  }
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
            x < innerWidth - 220 &&
            y < innerHeight - 160 &&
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
  const turnProfile = cdp ? (await cdp.send("Profiler.stop")).profile : null;
  await cdp?.detach();
  function summarizeProfile(profile) {
    const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
    const inclusive = new Map(),
      self = new Map();
    function add(map, name, v) {
      map.set(name, (map.get(name) || 0) + v);
    }
    // Separate the synchronous order-resolution spike from the rest of playback.
    const openingHits = new Map(),
      openingInclusive = new Map();
    // Profiler startup can take longer than the hitch. Use the trace's
    // monotonic key timestamp, in microseconds on the same Chrome clock.
    const keyTime = timeline.find((e) => e.name === "start-turn")?.ts;
    let timestamp = profile.startTime;
    for (const [index, id] of (profile.samples ?? []).entries()) {
      if (keyTime === undefined) break;
      timestamp += profile.timeDeltas[index];
      if (timestamp < keyTime) continue;
      if (timestamp > keyTime + 120000) break;
      add(openingHits, id, 1);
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
      let opening = openingHits.get(id) ?? 0;
      for (const child of node.children ?? []) {
        const counts = visit(child);
        hits += counts.hits;
        opening += counts.opening;
      }
      if (name && !name.startsWith("(")) {
        if (first) {
          add(inclusive, key, hits);
          if (opening) add(openingInclusive, key, opening);
        }
        add(self, key, node.hitCount);
      }
      if (first) stack.delete(key);
      return { hits, opening };
    }
    const { hits: totalSamples, opening: openingSamples } = visit(
      profile.nodes[0].id,
    );
    const top = (map) => [...map].sort((a, b) => b[1] - a[1]).slice(0, 30);
    report.profile = {
      totalSamples,
      ...(keyTime === undefined
        ? {}
        : { openingSamples, opening120ms: top(openingInclusive) }),
      inclusive: top(inclusive),
      self: top(self),
    };
    console.log(JSON.stringify(report.profile));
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
  if (!turnOnly) {
    await page.mouse.move(700, 390);
    await page.mouse.wheel(0, 2600);
    await page.waitForTimeout(350);
    await measure("overview");
  }
  if (session) {
    await page.waitForTimeout(160);
    const done = new Promise((resolve) =>
      session.once("Tracing.tracingComplete", resolve),
    );
    await session.send("Tracing.end");
    await done;
    const shown = timeline
      .filter((e) => e.name === "Display::FrameDisplayed")
      .map((e) => e.ts)
      .sort((a, b) => a - b);
    assert(shown.length > 1, "Chrome did not emit presentation feedback");
    for (const [name, scenario] of Object.entries(report.scenarios)) {
      const from = timeline.find(
        (e) => e.name === "start-" + (name === "selected" ? "input" : name),
      )?.ts;
      const to = timeline.find((e) => e.name === "end-" + name)?.ts;
      assert(to > from, name);
      // Include the presentation interval spanning the key press so a
      // slow first frame cannot disappear before the first pair of events.
      const first = shown.findIndex((t) => t >= from);
      assert(first > 0, "Missing presentation before " + name);
      const times = shown.slice(first - 1).filter((t) => t < to);
      const gaps = times.slice(1).map((t, i) => (t - times[i]) / 1000);
      assert(gaps.length > 1, name);
      const slow = [...gaps].sort((a, b) => b - a);
      const low = slow.slice(0, Math.ceil(gaps.length * 0.01));
      scenario.presented = {
        n: gaps.length,
        fps: (gaps.length * 1e6) / (times.at(-1) - times[0]),
        onePercentLow: (1000 * low.length) / low.reduce((s, x) => s + x, 0),
        p95: slow[Math.floor(gaps.length * 0.05)],
        p99: slow[Math.floor(gaps.length * 0.01)],
        max: slow[0],
        over25: gaps.filter((m) => m > 25).length,
        over50: gaps.filter((m) => m > 50).length,
        msPerFrame: gaps,
      };
      console.log(
        "PRESENTED",
        name,
        JSON.stringify({ ...scenario.presented, msPerFrame: undefined }),
      );
    }
    await writeFile(join(out, "display.json"), JSON.stringify(timeline));
    await session.detach();
  }
  if (turnProfile) summarizeProfile(turnProfile);
  assert.deepEqual(errors, []);
  await writeFile(join(out, "game.json"), JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
