// Run after bun run build:worker. Measure the full game, including DOM and minimap.
// --uncapped is a throughput experiment only. It does not measure display refresh.
import { chromium } from "playwright";
import { resolve, sep } from "node:path";

const uncapped = process.argv.includes("--uncapped");
const position = process.argv.find((a) =>
  /^--window-position=-?\d+,-?\d+$/.test(a),
);
const browser = await chromium.launch({
  headless: !position,
  channel: "chrome",
  args: [
    ...(position ? [position] : []),
    ...(uncapped ? ["--disable-frame-rate-limit", "--disable-gpu-vsync"] : []),
  ],
});
const root = resolve("service/dist");
try {
  for (const height of [1080, 1440, 2160]) {
    const viewport =
      height === 2160
        ? { width: 1920, height: 1080 }
        : { width: 1280, height: 720 };
    const page = await browser.newPage({
      viewport,
      deviceScaleFactor: 2,
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      const path = resolve(
        root,
        "." + (url.pathname === "/" ? "/index.html" : url.pathname),
      );
      if (url.origin !== "https://lab.invalid" || !path.startsWith(root + sep))
        return route.abort();
      return route.fulfill({ path });
    });
    await page.goto(
      "https://lab.invalid/?mission=domination&guided=1&size=vast&ports=35&markers=1&seed=234&quality=ultra",
    );
    await page
      .getByRole("button", { name: "Start planning", exact: true })
      .click();
    await page.locator("canvas[data-chart-room]").waitFor();

    if (height !== 2160) {
      await page.locator('button[popovertarget="gameMenu"]').click();
      await page.locator("#renderLimit").selectOption(String(height));
      await page.keyboard.press("Escape");
    }
    const result = await page.evaluate(async (syncGpu) => {
      const canvas = document.querySelector<HTMLCanvasElement>(
        "canvas[data-chart-room]",
      )!;
      const gl = canvas.getContext("webgl2")!;
      const samplePixel = new Uint8Array(4);
      const stamps: number[] = [];
      await new Promise<void>((done) => {
        const start = performance.now();
        // Pan back across the starting fleet instead of ending in empty fog.
        let key = "";
        function sample() {
          const next =
            Math.floor((performance.now() - start) / 800) % 2
              ? "ArrowLeft"
              : "ArrowRight";
          if (next !== key) {
            if (key) window.dispatchEvent(new KeyboardEvent("keyup", { key }));
            key = next;
            window.dispatchEvent(new KeyboardEvent("keydown", { key }));
          }
          // Chrome can queue work faster than the GPU presents it. Require
          // a completed WebGL frame before counting an uncapped sample.
          if (syncGpu)
            gl.readPixels(
              canvas.width >> 1,
              canvas.height >> 1,
              1,
              1,
              gl.RGBA,
              gl.UNSIGNED_BYTE,
              samplePixel,
            );
          const now = performance.now();
          if (now - start > 800) stamps.push(now);
          if (now - start < 4800) requestAnimationFrame(sample);
          else {
            window.dispatchEvent(new KeyboardEvent("keyup", { key }));
            done();
          }
        }
        requestAnimationFrame(sample);
      });
      const ms = stamps
        .slice(1)
        .map((t, i) => t - stamps[i])
        .sort((a, b) => a - b);
      return {
        width: canvas.width,
        height: canvas.height,
        frames: ms.length,
        fps: Math.round(
          (1000 * ms.length) / (stamps[stamps.length - 1] - stamps[0]),
        ),
        p95ms: +ms[Math.floor(ms.length * 0.95)].toFixed(2),
        over20ms: ms.filter((v) => v > 20).length,
      };
    }, uncapped);

    if (errors.length) throw new Error(errors.join("\n"));
    if (result.width !== (height * 16) / 9 || result.height !== height)
      throw new Error("Unexpected canvas size " + JSON.stringify(result));
    console.log({ uncapped, ...result });
    await page.close();
  }
} finally {
  await browser.close();
}
