// Local Chrome, no network. A single WASM thread, one complete board per forward pass.
import { chromium } from "playwright";
import { resolve } from "node:path";
const [dist, ...models] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const model of models) {
    const page = await browser.newPage();
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "https://bench.invalid") return route.abort();
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<script src="/ort.wasm.min.js"></script>',
        });
      if (url.pathname === "/model")
        return route.fulfill({ path: resolve(model) });
      if (!/^\/ort[.\w-]+$/.test(url.pathname)) return route.abort();
      return route.fulfill({
        path: resolve(dist, url.pathname.slice(1)),
        contentType: url.pathname.endsWith(".wasm")
          ? "application/wasm"
          : "text/javascript",
      });
    });
    await page.goto("https://bench.invalid/");
    const fixture: number[][] = await Bun.file(
      model.replace(/\.onnx$/, ".json"),
    ).json();
    const result = await page.evaluate(async ([state, pairs, ...expected]) => {
      type Tensor = { data: Float32Array };
      const ort = Reflect.get(window, "ort") as {
        env: { wasm: { numThreads: number } };
        Tensor: new (
          type: string,
          values: Float32Array | Uint8Array,
          dims: number[],
        ) => Tensor;
        InferenceSession: {
          create: (
            url: string,
            opts: { executionProviders: string[] },
          ) => Promise<{
            run: (
              inputs: Record<string, Tensor>,
            ) => Promise<Record<string, Tensor>>;
          }>;
        };
      };
      ort.env.wasm.numThreads = 1;
      const session = await ort.InferenceSession.create("/model", {
        executionProviders: ["wasm"],
      });
      const inputs = {
        state: new ort.Tensor("float32", Float32Array.from(state), [1, 12]),
        pairs: new ort.Tensor(
          "float32",
          Float32Array.from(pairs),
          [1, 8, 13, 18],
        ),
        mask: new ort.Tensor("bool", new Uint8Array(104).fill(1), [1, 8, 13]),
      };
      const output = await session.run(inputs);
      const errors = ["scores", "value", "forecast"].map((key, i) =>
        Math.max(
          ...expected[i].map((x, j) => Math.abs(x - output[key].data[j])),
        ),
      );
      if (!errors.every((e) => e < 0.001))
        throw Error("Torch/WASM mismatch " + errors);
      const ms: number[] = [];
      for (let i = 0; i < 115; i++) {
        const start = performance.now();
        await session.run(inputs);
        if (i >= 15) ms.push(performance.now() - start);
      }
      ms.sort((a, b) => a - b);
      return { p50: ms[49], p95: ms[94], errors };
    }, fixture);
    console.log(
      JSON.stringify({ model, size: Bun.file(model).size, ...result }),
    );
    await page.close();
  }
} finally {
  await browser.close();
}
