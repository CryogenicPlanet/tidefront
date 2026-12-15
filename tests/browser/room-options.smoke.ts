import { chromium, type Page } from "playwright";
import assert from "node:assert/strict";
import type { Reply, View } from "../../src/multiplayer/duel";
import { submit, turn } from "./shared.smoke";
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const [format, title, layout, shape] of [
    ["domination", "Archipelago Domination", "classic", ""],
    ["crown", "Crown Island", "fjords", "Fjords"],
    ["trade", "Trading League", "atolls", "Atolls"],
    ["annihilation", "Annihilation", "canal", "Twin Locks canal"],
    ["expedition", "Expedition", "atolls", ""],
  ] as const) {
    const host = await browser.newPage({
        viewport: { width: 390, height: 844 },
      }),
      guest = await browser.newPage();
    const pages = [host, guest],
      views = new Map<Page, View>(),
      errors: string[] = [];
    for (const p of pages) {
      p.setDefaultTimeout(20000);
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("websocket", (ws) =>
        ws.on("framereceived", (f) => {
          const message: Reply = JSON.parse(String(f.payload));
          if (message.type === "state") views.set(p, message.view);
        }),
      );
    }
    await host.addInitScript(() =>
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text: string) => {
            document.body.dataset.copied = text;
          },
        },
      }),
    );
    await host.goto(process.env.TIDEFRONT_URL ?? "https://tidefront.localhost");
    await host.getByText("Play with a friend (beta)", { exact: true }).click();
    if (format !== "domination")
      await host.getByRole("radio", { name: new RegExp(title) }).check();
    if (shape) {
      await host.getByRole("combobox", { name: "Island shape" }).click();
      await host.getByRole("option", { name: shape }).click();
    }
    const rail = host.getByRole("combobox", { name: "Railgun effect" });
    assert.match(await rail.innerText(), /Enemies only/);
    if (format !== "expedition") {
      const fleet = host.getByRole("checkbox", { name: /Fleet trials/ });
      assert(await fleet.isChecked());
      if (format === "trade") await fleet.click();
    }
    if (format === "crown") {
      await rail.click();
      await host.getByRole("option", { name: "Friendly fire" }).click();
    }
    await host.getByText("Host private match").click();
    const invite = await host.locator("#invite").inputValue();
    await host.getByText("Copy invite").click();
    await host.getByText(/Link copied/).waitFor();
    assert.equal(
      await host.locator("body").getAttribute("data-copied"),
      invite,
    );
    assert(
      await host
        .locator("#invite")
        .evaluate(
          (el) =>
            document.activeElement !== el &&
            el.getBoundingClientRect().right <= innerWidth,
        ),
    );
    await guest.goto(invite);
    await guest.getByText("Join private match").click();
    for (const p of pages) {
      await p.locator("#briefing:popover-open").waitFor();
      const v = views.get(p)!;
      console.log(format, v.format, v.layout, v.trials, v.rail);
      assert.equal(v.format, format);
      assert.equal(v.layout ?? "classic", layout);
      assert.equal(v.trials, format !== "trade");
      assert.equal(v.rail, format === "crown" ? "friendly" : "standard");
      if (format !== "expedition")
        assert.equal(
          v.units.some((u) => u.kind === "frigate" && u.team === v.team),
          v.trials,
        );
      await p.keyboard.press("Escape");
    }
    await host.setViewportSize({ width: 1280, height: 800 });
    await Promise.all(pages.map(submit));
    await Promise.all(pages.map((p) => turn(p, 2)));
    assert.deepEqual(errors, []);
    await Promise.all(pages.map((p) => p.context().close()));
    console.log("PASS", format);
  }
} finally {
  await browser.close();
}
