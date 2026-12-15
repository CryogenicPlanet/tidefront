import assert from "node:assert/strict";
import { chromium, devices } from "playwright";

const origin = process.argv[2] ?? "https://tidefront.localhost";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--mute-audio"],
});
try {
  for (const config of [
    { viewport: { width: 1440, height: 900 } },
    devices["iPhone SE"],
  ]) {
    const p = await browser.newPage(config);
    p.setDefaultTimeout(10000);
    const errors: string[] = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => {
      if (m.text().includes("Could not play")) errors.push(m.text());
    });
    await p.addInitScript(() => {
      const sources = AudioBufferSourceNode.prototype,
        start = sources.start;
      const calls: string[] = [];
      const urls = new WeakMap<ArrayBuffer, string>(),
        names = new WeakMap<AudioBuffer, string>();
      const read = Response.prototype.arrayBuffer,
        decode = AudioContext.prototype.decodeAudioData;
      Response.prototype.arrayBuffer = async function () {
        const data = await read.call(this);
        urls.set(data, this.url.split("/").pop()!);
        return data;
      };
      AudioContext.prototype.decodeAudioData = async function (data, ...args) {
        const buffer = await decode.call(this, data, ...args);
        names.set(buffer, urls.get(data)!);
        return buffer;
      };
      sources.start = function (...args) {
        if (this.buffer) calls.push(names.get(this.buffer)!);
        start.apply(this, args);
      };
      // Sample the final mix, downstream of volume controls and compression.
      const compressor = AudioContext.prototype.createDynamicsCompressor;
      AudioContext.prototype.createDynamicsCompressor = function () {
        const output = compressor.call(this);
        const meter = this.createAnalyser();
        output.connect(meter);
        Object.assign(window, { meter });
        return output;
      };
      Object.assign(window, { calls });
    });
    await p.goto(origin + "/?mission=domination&seed=22&guided=0");
    await p.getByText("Start planning", { exact: true }).click();
    await p.waitForFunction(() => {
      const meter = Reflect.get(window, "meter") as AnalyserNode;
      if (!meter) return false;
      const data = new Float32Array(2048);
      meter.getFloatTimeDomainData(data);
      return data.some((n) => Math.abs(n) > 0.001);
    });
    await p.locator("#logo").click();
    const camera = p.locator("#battleCamera");
    const lighting = p.locator("#visualStyle");
    await lighting.selectOption("standard");
    assert.equal(await camera.inputValue(), "manual");
    await lighting.selectOption("cinematic");
    assert.equal(await camera.inputValue(), "follow");
    await camera.selectOption("manual");
    await lighting.selectOption("standard");
    await lighting.selectOption("cinematic");
    assert.equal(await camera.inputValue(), "manual");
    for (const channel of [
      "Ocean",
      "Engines",
      "Combat",
      "Interface",
      "Music",
    ]) {
      await p.locator("#volume-" + channel).fill("27");
    }
    await p.reload();
    await p.locator("#logo").waitFor();
    const start = p.getByText("Start planning", { exact: true });
    if (await start.isVisible()) await start.click();
    await p.locator("#logo").click();
    assert.equal(await camera.inputValue(), "manual");
    assert.equal(await lighting.inputValue(), "cinematic");
    for (const channel of ["Ocean", "Engines", "Combat", "Interface", "Music"])
      assert.equal(await p.locator("#volume-" + channel).inputValue(), "27");
    await p.waitForFunction(() =>
      ["ocean-bed.mp3", "peaceful.mp3"].every((name) =>
        Reflect.get(window, "calls").includes(name),
      ),
    );
    await p.locator("#cinemaOptions").waitFor();
    const overflow = await p
      .locator("#gameMenu")
      .evaluate((menu) =>
        [menu, ...menu.querySelectorAll("button,select,label")]
          .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.id || el.textContent),
      );
    assert.deepEqual(overflow, []);
    await p.locator("#audio").click();
    await p.waitForFunction(
      () => Reflect.get(window, "meter").context.state === "suspended",
    );
    await p.locator("#audio").click();
    await p.waitForFunction(
      () => Reflect.get(window, "meter").context.state === "running",
    );
    const loops = await p.evaluate(
      () => Reflect.get(window, "calls") as string[],
    );
    assert.equal(loops.filter((c) => c === "ocean-bed.mp3").length, 1);
    assert(!loops.includes("awacs.mp3"), "parked AWACS must be silent");
    assert(
      !loops.includes("battle-1.mp3") && !loops.includes("climax-1.mp3"),
      "Turn 1 opening must stay peaceful",
    );
    await p
      .getByLabel("Choose music")
      .setInputFiles("social/assets/sfx/sea.mp3");
    await p.locator('[aria-label="Close game menu"]').click();
    await p.waitForFunction(() => {
      const a = document.querySelector("audio");
      return (
        a && a.volume === 0.27 && a.loop && !a.paused && a.currentTime > 0.2
      );
    });
    if (!("isMobile" in config && config.isMobile)) {
      await p.goto(origin + "/?mission=domination&tutorial=5");
      // This scenario begins with AWACS already on patrol near two ships.
      await p.locator("[data-awacs]").first().waitFor();
      await p.keyboard.press("=");
      await p.waitForFunction(() =>
        ["awacs", "engine-capital", "engine-escort"].every((name) =>
          Reflect.get(window, "calls").includes(name + ".mp3"),
        ),
      );
      for (let i = 0; i < 8; i++) {
        const heading = p.locator("#training h2");
        const title = await heading.innerText();
        if (
          title === "Watch the turn unfold" ||
          (await p.locator(".lesson-next").count())
        )
          break;
        await p.locator("[data-guide], #lesson-target:visible").first().click();
        await p.waitForFunction(
          (prev) =>
            document.querySelector("#training h2")?.textContent !== prev,
          title,
        );
      }
      await p.locator(".lesson-next").waitFor({ timeout: 20000 });
      const calls = await p.evaluate(
        () => Reflect.get(window, "calls") as string[],
      );
      console.log(calls);
      for (const sound of ["catapult", "air-missile", "aa"])
        assert(calls.includes(sound + ".mp3"), "Missing " + sound);
      assert(calls.includes("impact.mp3") || calls.includes("heavy.mp3"));
    }
    assert.deepEqual(errors, []);
    await p.close();
  }
} finally {
  await browser.close();
}
