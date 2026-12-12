// Repeat in separate Chrome processes so neither build shares a GL context
// or runs alongside its comparator. Alternate which build goes first.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { benchmarkBundle } from "./game-build.mjs";

const cwd = import.meta.dirname;
const repeat = [1, 2, 3];
const audio = process.argv.includes("--audio");
const fill = process.argv.includes("--8k");
assert(!(fill && audio), "Run the audio and 8K comparisons separately");
const tests = fill
  ? { fill: { INPUT: "1", WIDTH: "3840", HEIGHT: "2160" } }
  : audio
    ? { audio: { AUDIO_PROBE: "1" } }
    : {
        native: { INPUT: "1" },
        stress: { INPUT: "1", CPU: "6" },
        retina: { INPUT: "1", WIDTH: "2560", HEIGHT: "1440" },
      };
const builds = audio ? ["onDemand", "prepared"] : ["main", "study"];
const result = {};
const verified = new Map();
const tag = (test, study, i) => "cadence-" + test + "-" + study + "-" + i;
if (process.argv.includes("--run")) {
  for (const i of repeat)
    for (const [test, params] of Object.entries(tests))
      for (const study of i % 2 ? [0, 1] : [1, 0]) {
        execFileSync(process.execPath, ["game-perf.mjs", tag(test, study, i)], {
          cwd,
          stdio: "inherit",
          env: {
            ...process.env,
            PROFILE: "0",
            TRACE_GL: "0",
            INPUT: "0",
            CPU: "",
            TURN_ONLY: "0",
            DEPTH: "0",
            WIDTH: "1440",
            HEIGHT: "900",
            QUALITY: "ultra",
            FPS: "1",
            DPR: "2",
            STUDY: audio ? "0" : String(study),
            AUDIO_PROBE: "0",
            AUDIO_PREPARE: audio ? String(study) : "0",
            ...params,
          },
        });
      }
}
function median(values) {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}
for (const test of Object.keys(tests)) {
  const rows = [];
  result[test] = {};
  for (const [study, build] of builds.entries()) {
    const data = repeat.map((i) =>
      JSON.parse(
        readFileSync(join(cwd, "images", tag(test, study, i), "game.json")),
      ),
    );
    const { hash, screen, chrome } = data[0];
    if (!verified.has(build)) {
      const current = await benchmarkBundle({
        candidate: build === "study",
        prepareAudio: build === "prepared",
      });
      verified.set(build, current.hash);
    }
    assert.equal(
      hash,
      verified.get(build),
      build + " has changed since the trials. Rerun the suite with --run.",
    );
    for (const run of data) {
      assert.equal(run.hash, hash, "Bundle changed between trials");
      assert.equal(
        run.renderer.includes("/render-next/"),
        !audio && study === 1,
      );
      assert.equal(run.fps, true);
      assert.equal(run.turnOnly, false);
      assert(run.scenarios.firstInput && run.scenarios.selected);
      if (!audio) assert(run.scenarios.pan && run.scenarios.overview);
      assert.deepEqual(run.screen, screen);
      assert.equal(run.chrome, chrome);
      assert.equal(run.cpuSlowdown ?? 1, test === "stress" ? 6 : 1);
      assert.equal(run.prepareAudio ?? false, audio && !!study);
      if (audio) assert.equal(run.audioState, "running");
      assert.equal(run.screen.quality, "ultra");
      assert.deepEqual(
        run.screen.drawingBuffer,
        fill ? [7680, 4320] : test === "retina" ? [5120, 2880] : [2880, 1800],
      );
    }
    for (const run of data) {
      assert.deepEqual(
        Object.keys(run.scenarios),
        Object.keys(data[0].scenarios),
      );
      assert(
        run.scenarios.firstInput.ms >= 950 && run.scenarios.selected.ms >= 1950,
      );
    }
    const scenarios = {};
    for (const name of Object.keys(data[0].scenarios)) {
      if (audio && name !== "firstInput" && name !== "selected") continue;
      const cases = data.map((r) => r.scenarios[name]);
      const presentations = cases.map((r) => r.presented);
      const summary = {
        fps: median(presentations.map((r) => r.fps)),
        low: median(presentations.map((r) => r.onePercentLow)),
        p95: median(presentations.map((r) => r.p95)),
        peak: median(presentations.map((r) => r.max)),
        gapsOver25: presentations.reduce((s, r) => s + r.over25, 0),
        gapsOver50: presentations.reduce((s, r) => s + r.over50, 0),
        js: median(cases.map((r) => r.jsMean)),
        boardFps: median(cases.map((r) => r.fps)),
      };
      scenarios[name] = {
        ...summary,
        trialFps: presentations.map((r) => r.fps),
        trialMax: presentations.map((r) => r.max),
      };
      rows.push({
        build,
        name,
        ...Object.fromEntries(
          Object.entries(summary).map(([k, v]) => [k, +v.toFixed(2)]),
        ),
      });
    }
    result[test][build] = { hash, chrome, screen, scenarios };
    if (audio) {
      const timing = data.map((run) => {
        const events = Object.fromEntries(run.firstInput);
        assert(events.click >= events.pointerdown);
        return {
          hudMs: run.navigationToHudMs,
          clickMs: events.click - events.pointerdown,
          constructorMs: events["audio-end"] - events["audio-start"],
        };
      });
      result[test][build].timing = timing;
      console.table(timing);
    }
  }
  const [a, b] = Object.values(result[test]);
  assert.deepEqual(a.screen, b.screen);
  assert.equal(a.chrome, b.chrome);
  if (!audio && a.hash === b.hash)
    console.warn(
      "Both builds match. Check if the patch is already integrated.",
    );
  console.log(test);
  console.table(rows);
}
if (!audio && !fill)
  for (const build of builds) {
    assert.equal(result.native[build].hash, result.retina[build].hash);
    assert.equal(
      result.native[build].hash,
      result.stress[build].hash,
      "Bundle changed between normal and stress runs",
    );
  }
writeFileSync(
  join(
    cwd,
    fill
      ? "images/fill-summary.json"
      : audio
        ? "images/audio-summary.json"
        : "images/fps-summary.json",
  ),
  JSON.stringify(result, null, 2) + "\n",
);
