// Reproducible real-browser WebGL2 renderer performance benchmark for Tidefront.
// Usage:
//   bun tools/analysis/render-perf.ts --quality cinematic,traced,terrain --scenarios close-fleet,dense-fleet
//   bun tools/analysis/render-perf.ts
//   bun tools/analysis/render-perf.ts --trials 3 --quality ultra
//   bun tools/analysis/render-perf.ts --quality all --trials 2
//   bun tools/analysis/render-perf.ts --scenarios heavy-damage-losses --trials 5
//   bun tools/analysis/render-perf.ts --save-ref /tmp/tidefront-ref
//   bun tools/analysis/render-perf.ts --check-ref /tmp/tidefront-ref
//   bun tools/analysis/render-perf.ts --uncapped --width 1920 --height 1080 --dpr 1
//   bun tools/analysis/render-perf.ts --json
import { chromium } from "playwright";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { Quality, ScenarioName } from "./render-perf-scene";

type StatSummary = {
  n: number;
  mean: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
};

type TrialResult = {
  trial: number;
  rafFps: number;
  rafMs: StatSummary;
  rafSpikes20: number;
  rafSpikes33: number;
  cpuDrawMs: StatSummary;
  cpuSpikes8: number;
  cpuSpikes16: number;
  reflectCpuP50: number;
  renderCpuP50: number;
  gpuMs: StatSummary;
  estHeadlessFps: number;
  callsMean: number;
  reflectCallsMean: number;
  mainCallsMean: number;
  trisMean: number;
  effectQuadsP50: number;
  effectQuadsMax: number;
  trailVertsP50: number;
  trailVertsMax: number;
  geometries: number;
  textures: number;
  programs: number;
  heapStartMB: number | null;
  heapPeakMB: number | null;
  heapEndMB: number | null;
  sustainedFrameMs: number;
  sustainedFps: number;
};

type ScenarioReport = {
  scenario: ScenarioName;
  quality: Quality;
  uncapped: boolean;
  webglRenderer: string;
  canvasSize: [number, number];
  trials: TrialResult[];
  aggregate: {
    rafFpsMedian: number;
    rafP50Median: number;
    rafP95Median: number;
    rafMaxWorst: number;
    rafSpikes20Total: number;
    rafSpikes33Total: number;
    cpuP50Median: number;
    cpuP95Median: number;
    cpuMaxWorst: number;
    reflectCpuP50Median: number;
    renderCpuP50Median: number;
    gpuP50Median: number;
    gpuP95Median: number;
    gpuMaxWorst: number;
    estHeadlessFpsMedian: number;
    callsMean: number;
    trisMean: number;
    effectQuadsMax: number;
    trailVertsMax: number;
    geometries: number;
    textures: number;
    programs: number;
    heapPeakMB: number | null;
    sustainedFrameMsMedian: number;
    sustainedFpsMedian: number;
  };
  visualDiff?: {
    frame: number;
    mae: number;
    maxDiff: number;
    pctOver2: number;
  }[];
};

const ALL_SCENARIOS: ScenarioName[] = [
  "normal-play",
  "large-fleet-combat",
  "dense-fleet",
  "close-fleet",
  "heavy-damage-losses",
  "pan-zoom-fog",
];

function summarize(values: number[]): StatSummary {
  if (!values.length) {
    return { n: 0, mean: 0, p50: 0, p95: 0, p99: 0, max: 0 };
  }
  const sorted = values.slice().sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  const q = (p: number) => {
    const pos = (sorted.length - 1) * p;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  };
  return {
    n: sorted.length,
    mean: sum / sorted.length,
    p50: q(0.5),
    p95: q(0.95),
    p99: q(0.99),
    max: sorted[sorted.length - 1],
  };
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = values.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function mean(values: number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

function fmt(n: number, digits = 2): string {
  return n.toFixed(digits);
}

function parseArgs(argv: string[]) {
  const uncapped = argv.includes("--uncapped");
  let trials = 3;
  let warmupFrames = 30;
  let measureFrames = 180;
  let qualities: Quality[] = ["ultra"];
  let scenarios: ScenarioName[] = [...ALL_SCENARIOS];
  let json = false;
  let saveRef: string | null = null;
  let checkRef: string | null = null;
  let outFile: string | null = null;
  let width = 1280;
  let height = 720;
  let dpr = 2;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--trials") trials = Number(argv[++i]);
    else if (a === "--warmup") warmupFrames = Number(argv[++i]);
    else if (a === "--frames") measureFrames = Number(argv[++i]);
    else if (a === "--quality") {
      const q = argv[++i];
      qualities = q === "all" ? ["ultra", "high", "low"] : (q.split(",") as Quality[]);
    } else if (a === "--scenarios") {
      scenarios = argv[++i].split(",") as ScenarioName[];
    } else if (a === "--json") json = true;
    else if (a === "--save-ref") saveRef = resolve(argv[++i]);
    else if (a === "--check-ref") checkRef = resolve(argv[++i]);
    else if (a === "--out") outFile = resolve(argv[++i]);
    else if (a === "--width") width = Number(argv[++i]);
    else if (a === "--height") height = Number(argv[++i]);
    else if (a === "--dpr") dpr = Number(argv[++i]);
  }
  return {
    trials,
    uncapped,
    warmupFrames,
    measureFrames,
    qualities,
    scenarios,
    json,
    saveRef,
    checkRef,
    outFile,
    width,
    height,
    dpr,
  };
}

async function buildBundle() {
  const result = await Bun.build({
    entrypoints: [resolve(import.meta.dir, "render-perf-scene.ts")],
    target: "browser",
    plugins: [
      {
        name: "renderer-perf-instrumentation",
        setup(build) {
          build.onLoad(
            { filter: /src\/client\/render\/archipelago\.ts$/ },
            async ({ path }) => {
              let source = await Bun.file(path).text();

              // 1. Preserve drawing buffer ONLY when taking snapshots isn't needed if we snapshot synchronously right after draw() in rAF.
              //    (In rAF, toDataURL() right after renderer.render() captures the fresh frame before composite!)
              // 2. Hook renderer + scene + cam + particles + ribbons instrumentation cleanly.
              const hookAnchor = "const particles = createEffects(scene, chart?.cinema);";
              if (!source.includes(hookAnchor)) {
                throw new Error("Instrumentation hook anchor not found in archipelago.ts");
              }

              const reflectLine = "chart?.reflect(cam);";
              const renderLine = "renderer.render(scene, cam);";
              if (!source.includes(reflectLine) || !source.includes(renderLine)) {
                throw new Error("Render/reflect hook lines not found in archipelago.ts");
              }

              const setupSnippet = `
  ${hookAnchor}
  {
    const __gl = renderer.getContext();
    const __timer = __gl.getExtension("EXT_disjoint_timer_query_webgl2");
    const __pendingQueries = [];
    let __activeQuery = null;
    let __reflectCalls = 0, __reflectTris = 0, __mainCalls = 0, __mainTris = 0;
    let __reflectCpuMs = 0, __renderCpuMs = 0;
    renderer.info.autoReset = false;
    function __pollQueries() {
      const out = [];
      if (!__timer) return out;
      while (__pendingQueries.length) {
        const q = __pendingQueries[0];
        if (!__gl.getQueryParameter(q, __gl.QUERY_RESULT_AVAILABLE)) break;
        __pendingQueries.shift();
        const disjoint = __gl.getParameter(__timer.GPU_DISJOINT_EXT);
        if (!disjoint) {
          out.push(__gl.getQueryParameter(q, __gl.QUERY_RESULT) / 1e6);
        }
        __gl.deleteQuery(q);
      }
      return out;
    }
    window.__perf = {
      renderer,
      scene,
      cam,
      getEffectQuads: () => particles.batch.geometry.instanceCount ?? 0,
      getTrailVerts: () => ribbons.mesh.geometry.drawRange.count / 6 * 4,
      beginFrame() {
        __reflectCalls = __reflectTris = __mainCalls = __mainTris = 0;
        __reflectCpuMs = __renderCpuMs = 0;
        if (__timer) {
          __activeQuery = __gl.createQuery();
          __gl.beginQuery(__timer.TIME_ELAPSED_EXT, __activeQuery);
        }
      },
      endFrame() {
        if (__timer && __activeQuery) {
          __gl.endQuery(__timer.TIME_ELAPSED_EXT);
          __pendingQueries.push(__activeQuery);
          __activeQuery = null;
        }
        const gpuMsReady = __pollQueries();
        return {
          reflectCalls: __reflectCalls,
          reflectTris: __reflectTris,
          mainCalls: __mainCalls,
          mainTris: __mainTris,
          reflectCpuMs: __reflectCpuMs,
          renderCpuMs: __renderCpuMs,
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
          programs: renderer.info.programs?.length ?? 0,
          gpuMsReady,
        };
      },
      async drainGpu() {
        if (!__timer) return [];
        const out = [];
        for (let attempt = 0; attempt < 30 && __pendingQueries.length; attempt++) {
          for (const v of __pollQueries()) out.push(v);
          if (__pendingQueries.length) await new Promise(r => setTimeout(r, 16));
        }
        return out;
      },
      _recordReflect(ms) {
        __reflectCpuMs = ms;
        __reflectCalls = renderer.info.render.calls;
        __reflectTris = renderer.info.render.triangles;
      },
      _recordMain(ms) {
        __renderCpuMs = ms;
        __mainCalls = renderer.info.render.calls;
        __mainTris = renderer.info.render.triangles;
      },
    };
  }`;

              source = source.replace(hookAnchor, setupSnippet);
              source = source.replace(
                `${reflectLine}\n    ${renderLine}`,
                `renderer.info.reset();
    const __tRef0 = performance.now();
    ${reflectLine}
    window.__perf?._recordReflect?.(performance.now() - __tRef0);
    renderer.info.reset();
    const __tRen0 = performance.now();
    ${renderLine}
    window.__perf?._recordMain?.(performance.now() - __tRen0);`,
              );

              return { loader: "ts", contents: source };
            },
          );
        },
      },
    ],
  });

  if (!result.success) {
    throw new Error("Bundle failed: " + result.logs.map(String).join("\n"));
  }
  return result.outputs[0].text();
}

async function diffPngsInBrowser(
  page: import("playwright").Page,
  refBase64: string,
  curBase64: string,
): Promise<{ mae: number; maxDiff: number; pctOver2: number }> {
  return page.evaluate(
    async ({ a, b }) => {
      const load = (src: string) =>
        new Promise<HTMLImageElement>((res, rej) => {
          const img = new Image();
          img.onload = () => res(img);
          img.onerror = rej;
          img.src = "data:image/png;base64," + src;
        });
      const [imgA, imgB] = await Promise.all([load(a), load(b)]);
      const w = imgA.width,
        h = imgA.height;
      const ca = document.createElement("canvas");
      ca.width = w;
      ca.height = h;
      const cta = ca.getContext("2d")!;
      cta.drawImage(imgA, 0, 0);
      const da = cta.getImageData(0, 0, w, h).data;

      const cb = document.createElement("canvas");
      cb.width = w;
      cb.height = h;
      const ctb = cb.getContext("2d")!;
      ctb.drawImage(imgB, 0, 0);
      const db = ctb.getImageData(0, 0, w, h).data;

      let sum = 0,
        maxDiff = 0,
        over2 = 0;
      const pixels = w * h;
      for (let i = 0; i < da.length; i += 4) {
        const dr = Math.abs(da[i] - db[i]);
        const dg = Math.abs(da[i + 1] - db[i + 1]);
        const db_ = Math.abs(da[i + 2] - db[i + 2]);
        const m = Math.max(dr, dg, db_);
        sum += (dr + dg + db_) / 3;
        if (m > maxDiff) maxDiff = m;
        if (m > 2) over2++;
      }
      return {
        mae: sum / pixels,
        maxDiff,
        pctOver2: (over2 / pixels) * 100,
      };
    },
    { a: refBase64, b: curBase64 },
  );
}

function printReports(reports: ScenarioReport[]) {
  console.log("\n=== Tidefront WebGL2 Renderer Benchmark ===");
  if (reports.length) {
    console.log(
      `GPU: ${reports[0].webglRenderer} | Canvas: ${reports[0].canvasSize[0]}x${reports[0].canvasSize[1]}`,
    );
  }
  console.log(
    "\n" +
      "Scenario".padEnd(22) +
      "Qual".padEnd(6) +
      "rAF FPS".padStart(8) +
      "rAF p50".padStart(8) +
      "rAF p95".padStart(8) +
      "Spk>20".padStart(7) +
      "CPU p50".padStart(8) +
      "CPU p95".padStart(8) +
      "CPU max".padStart(8) +
      "Sust ms".padStart(8) +
      "SustFPS".padStart(8) +
      "Calls".padStart(7) +
      "Tris(k)".padStart(8) +
      "Quads".padStart(7) +
      "HeapMB".padStart(8),
  );
  for (const r of reports) {
    const a = r.aggregate;
    console.log(
      r.scenario.padEnd(22) +
        r.quality.padEnd(6) +
        fmt(a.rafFpsMedian, 1).padStart(8) +
        fmt(a.rafP50Median, 2).padStart(8) +
        fmt(a.rafP95Median, 2).padStart(8) +
        String(a.rafSpikes20Total).padStart(7) +
        fmt(a.cpuP50Median, 2).padStart(8) +
        fmt(a.cpuP95Median, 2).padStart(8) +
        fmt(a.cpuMaxWorst, 2).padStart(8) +
        fmt(a.sustainedFrameMsMedian, 2).padStart(8) +
        fmt(a.sustainedFpsMedian, 1).padStart(8) +
        fmt(a.callsMean, 0).padStart(7) +
        fmt(a.trisMean / 1000, 1).padStart(8) +
        String(a.effectQuadsMax).padStart(7) +
        (a.heapPeakMB !== null ? fmt(a.heapPeakMB, 1) : "-").padStart(8),
    );
    if (r.visualDiff?.length) {
      for (const vd of r.visualDiff) {
        console.log(
          `   [visual f=${vd.frame}] MAE=${vd.mae.toFixed(3)}/255  maxDiff=${vd.maxDiff}  px>2=${vd.pctOver2.toFixed(3)}%`,
        );
      }
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const scriptContent = await buildBundle();
  if (args.saveRef) await mkdir(args.saveRef, { recursive: true });

  const position = process.argv.find((a) => /^--window-position=-?\d+,-?\d+$/.test(a));
  const browser = await chromium.launch({
    headless: !position,
    channel: "chrome",
    args: [
      "--enable-precise-memory-info",
      ...(position ? [position] : []),
      ...(args.uncapped ? ["--disable-frame-rate-limit", "--disable-gpu-vsync"] : []),
    ],
  });

  const reports: ScenarioReport[] = [];
  const snapshotFrames =
    args.saveRef || args.checkRef
      ? [
          Math.floor(args.measureFrames * 0.25),
          Math.floor(args.measureFrames * 0.6),
          Math.floor(args.measureFrames * 0.9),
        ]
      : [];

  try {
    for (const quality of args.qualities) {
      for (const scenario of args.scenarios) {
        const trialResults: TrialResult[] = [];
        let webglRenderer = "";
        let canvasSize: [number, number] = [0, 0];
        let capturedSnapshots: { frame: number; pngBase64: string }[] = [];

        // Synchronous PNG readback stalls rAF. Capture in a separate, untimed run.
        for (let trial = snapshotFrames.length ? 0 : 1; trial <= args.trials; trial++) {
          const page = await browser.newPage({
            viewport: { width: args.width, height: args.height },
            deviceScaleFactor: args.dpr,
          });
          const errors: string[] = [];
          page.on("pageerror", (e) => errors.push(e.message));
          page.on("console", (m) => { if (m.type() === "error" || /GL_INVALID|WebGL: INVALID/.test(m.text())) errors.push(m.text()); });
          await page.setContent(
            `<style>html,body{margin:0;overflow:hidden;background:#0a1929}</style>`,
          );
          await page.addScriptTag({ content: scriptContent, type: "module" });
          await page.waitForFunction(() => typeof window.runBenchmark === "function", undefined, {
            timeout: 15000,
          });

          const raw = await page.evaluate(
            (o) => window.runBenchmark!(o),
            {
              scenario,
              quality,
              uncapped: args.uncapped,
              warmupFrames: args.warmupFrames,
              measureFrames: args.measureFrames,
              snapshotFrames: trial === 0 ? snapshotFrames : [],
            },
          );

          if (errors.length) {
            throw new Error(`Page error in ${scenario}/${quality}: ${errors.join("; ")}`);
          }

          webglRenderer = raw.webglRenderer;
          canvasSize = raw.canvasSize;
          if (trial === 0) {
            capturedSnapshots = raw.snapshots;
            await page.close();
            continue;
          }

          const rafStat = summarize(raw.rafDeltasMs);
          const cpuStat = summarize(raw.cpuDrawMs);
          const gpuStat = summarize(raw.gpuMs);
          const rafFps = rafStat.mean > 0 ? 1000 / rafStat.mean : 0;
          const bottleneckMs = Math.max(cpuStat.p50, gpuStat.p50, 0.01);
          const estHeadlessFps = 1000 / bottleneckMs;

          trialResults.push({
            trial,
            rafFps,
            rafMs: rafStat,
            rafSpikes20: raw.rafDeltasMs.filter((x) => x > 20).length,
            rafSpikes33: raw.rafDeltasMs.filter((x) => x > 33.3).length,
            cpuDrawMs: cpuStat,
            cpuSpikes8: raw.cpuDrawMs.filter((x) => x > 8).length,
            cpuSpikes16: raw.cpuDrawMs.filter((x) => x > 16.7).length,
            reflectCpuP50: summarize(raw.reflectCpuMs).p50,
            renderCpuP50: summarize(raw.renderCpuMs).p50,
            gpuMs: gpuStat,
            estHeadlessFps,
            callsMean: mean(raw.totalCalls),
            reflectCallsMean: mean(raw.reflectCalls),
            mainCallsMean: mean(raw.mainCalls),
            trisMean: mean(raw.totalTris),
            effectQuadsP50: summarize(raw.effectQuads).p50,
            effectQuadsMax: Math.max(0, ...raw.effectQuads),
            trailVertsP50: summarize(raw.trailVerts).p50,
            trailVertsMax: Math.max(0, ...raw.trailVerts),
            geometries: raw.geometries,
            textures: raw.textures,
            programs: raw.programs,
            heapStartMB: raw.heapStartMB,
            heapPeakMB: raw.heapPeakMB,
            heapEndMB: raw.heapEndMB,
            sustainedFrameMs: raw.sustainedFrameMs,
            sustainedFps: raw.sustainedFps,
          });

          await page.close();
        }

        const report: ScenarioReport = {
          scenario,
          quality,
          uncapped: args.uncapped,
          webglRenderer,
          canvasSize,
          trials: trialResults,
          aggregate: {
            rafFpsMedian: median(trialResults.map((t) => t.rafFps)),
            rafP50Median: median(trialResults.map((t) => t.rafMs.p50)),
            rafP95Median: median(trialResults.map((t) => t.rafMs.p95)),
            rafMaxWorst: Math.max(...trialResults.map((t) => t.rafMs.max)),
            rafSpikes20Total: trialResults.reduce((a, t) => a + t.rafSpikes20, 0),
            rafSpikes33Total: trialResults.reduce((a, t) => a + t.rafSpikes33, 0),
            cpuP50Median: median(trialResults.map((t) => t.cpuDrawMs.p50)),
            cpuP95Median: median(trialResults.map((t) => t.cpuDrawMs.p95)),
            cpuMaxWorst: Math.max(...trialResults.map((t) => t.cpuDrawMs.max)),
            reflectCpuP50Median: median(trialResults.map((t) => t.reflectCpuP50)),
            renderCpuP50Median: median(trialResults.map((t) => t.renderCpuP50)),
            gpuP50Median: median(trialResults.map((t) => t.gpuMs.p50)),
            gpuP95Median: median(trialResults.map((t) => t.gpuMs.p95)),
            gpuMaxWorst: Math.max(...trialResults.map((t) => t.gpuMs.max)),
            estHeadlessFpsMedian: median(trialResults.map((t) => t.estHeadlessFps)),
            callsMean: mean(trialResults.map((t) => t.callsMean)),
            trisMean: mean(trialResults.map((t) => t.trisMean)),
            effectQuadsMax: Math.max(...trialResults.map((t) => t.effectQuadsMax)),
            trailVertsMax: Math.max(...trialResults.map((t) => t.trailVertsMax)),
            geometries: trialResults[0]?.geometries ?? 0,
            textures: trialResults[0]?.textures ?? 0,
            programs: trialResults[0]?.programs ?? 0,
            heapPeakMB:
              trialResults[0]?.heapPeakMB !== null
                ? Math.max(...trialResults.map((t) => t.heapPeakMB ?? 0))
                : null,
            sustainedFrameMsMedian: median(
              trialResults.map((t) => t.sustainedFrameMs),
            ),
            sustainedFpsMedian: median(
              trialResults.map((t) => t.sustainedFps),
            ),
          },
        };

        if (args.saveRef && capturedSnapshots.length) {
          for (const snap of capturedSnapshots) {
            const fname = `${scenario}-${quality}-f${snap.frame}.png`;
            await writeFile(
              resolve(args.saveRef, fname),
              Buffer.from(snap.pngBase64, "base64"),
            );
          }
        }

        if (args.checkRef && capturedSnapshots.length) {
          const diffPage = await browser.newPage();
          report.visualDiff = [];
          for (const snap of capturedSnapshots) {
            const fname = `${scenario}-${quality}-f${snap.frame}.png`;
            const refPath = resolve(args.checkRef, fname);
            if (!existsSync(refPath)) continue;
            const refBuf = await readFile(refPath);
            const diff = await diffPngsInBrowser(
              diffPage,
              refBuf.toString("base64"),
              snap.pngBase64,
            );
            report.visualDiff.push({ frame: snap.frame, ...diff });
          }
          await diffPage.close();
        }

        reports.push(report);
      }
    }
  } finally {
    await browser.close();
  }

  if (args.outFile) {
    await writeFile(args.outFile, JSON.stringify(reports, null, 2));
  }
  if (args.json) {
    console.log(JSON.stringify(reports, null, 2));
  } else {
    if (args.uncapped) console.log("Uncapped rAF with synchronous 1px GPU readback per frame");
    printReports(reports);
  }
}

await main();
