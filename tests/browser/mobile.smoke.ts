import assert from "node:assert/strict";
import { chromium, devices } from "playwright";

const origin = process.argv[2] ?? "https://tidefront.localhost";
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const device of ["iPhone 13", "Pixel 7", "iPad Pro 11 landscape"]) {
    assert(devices[device]);
    const p = await browser.newPage({
      ...devices[device],
      permissions: ["clipboard-read", "clipboard-write"],
    });
    p.setDefaultTimeout(7000);
    const sockets: string[] = [];
    p.on("websocket", (ws) => sockets.push(ws.url()));
    for (const path of [
      "/",
      "/?mission=domination",
      "/islands.html?mission=domination&duel#" + "a".repeat(32),
    ]) {
      await p.goto(new URL(path, origin).href);
      await p.getByRole("heading", { name: "Open on desktop" }).waitFor();
      assert.equal(await p.locator("canvas,#lobby,#actions").count(), 0);
      const size = await p.locator("img").evaluate(async (img) => {
        if (!(img instanceof HTMLImageElement)) return 0;
        await img.decode();
        return [img.naturalWidth, img.naturalHeight];
      });
      assert.deepEqual(size, [600, 816]);
    }
    await p.getByRole("button", { name: "Copy link" }).click();
    await p.getByText("Link copied").waitFor();
    assert.equal(
      await p.evaluate(() => navigator.clipboard.readText()),
      p.url(),
    );
    assert.deepEqual(sockets, []);
    await p.close();
  }
  const desktop = await browser.newPage();
  await desktop.goto(origin);
  await desktop.getByText("Play solo", { exact: true }).waitFor();
  console.log(
    "PASS mobile gate on phone and tablet, solo and invite URLs, clipboard, no WebSockets, desktop lobby",
  );
} finally {
  await browser.close();
}
