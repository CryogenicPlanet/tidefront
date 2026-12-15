import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.argv[2] ?? "https://tidefront.localhost";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--mute-audio"],
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  // This coast places a submarine in shallow water, producing the longer title.
  await page.goto(origin + "/?mission=domination&seed=22&guided=0");
  await page.getByText("Start planning", { exact: true }).click();
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [850, 660],
    [650, 640],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    for (const name of [
      "Submarine",
      "Carrier",
      "Destroyer",
      "Cruiser",
      "Mobile AA",
    ]) {
      await page
        .locator(".unit.blue")
        .filter({ hasText: name })
        .first()
        .dispatchEvent("click");
      await page.locator(".unitOverview").filter({ hasText: name }).waitFor();
      for (const stats of [false, true]) {
        if (stats) await page.locator(".cmd-details").click();
        await page.waitForTimeout(100);
        const problems = await page.locator("#unitWindow").evaluate((win) => {
          const issues: string[] = [];
          const title = document.createRange();
          title.selectNodeContents(
            win.querySelector(".unitOverview > div")!.firstChild!,
          );
          const boxes = [
            title.getBoundingClientRect(),
            ...Array.from(
              win.querySelectorAll(
                ".unitOverview > div > span, [role=meter], #emissionMode, .stancePicker button",
              ),
              (e) => e.getBoundingClientRect(),
            ),
          ];
          for (const [i, a] of boxes.entries()) {
            if (a.left < 0 || a.right > innerWidth + 1)
              issues.push("outside viewport " + i);
            for (const b of boxes.slice(i + 1)) {
              if (
                Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
                Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
              )
                issues.push("overlap " + i);
            }
          }
          for (const el of win.querySelectorAll<HTMLElement>(
            "button,.unitOverview,#selection,#actions",
          )) {
            if (el.clientWidth && el.scrollWidth > el.clientWidth + 2)
              issues.push("overflow " + el.innerText);
          }
          return issues;
        });
        assert.deepEqual(
          problems,
          [],
          [width, name, stats, problems].join(" "),
        );
        if (name === "Submarine")
          assert.match(await page.locator("#selection").innerText(), /Shallow/);
        if (stats) await page.locator(".cmd-details").click();
      }
    }
  }
} finally {
  await browser.close();
}
