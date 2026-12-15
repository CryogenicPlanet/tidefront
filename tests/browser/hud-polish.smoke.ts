// HUD polish regressions: square panels, aligned desktop map info, the
// phone deck heading not repeating the sheet title, and turn-plate labels
// that fit a 320px phone.
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright";

const origin = process.argv[2] ?? "https://tidefront.localhost";
const browser = await chromium.launch({ channel: "chrome", args: ["--mute-audio"] });

async function start(page: Page, touch: boolean) {
  const press = (name: string, role?: "button") => {
    const target = role ? page.getByRole(role, { name }) : page.getByText(name, { exact: true });
    return touch ? target.tap() : target.click();
  };
  await page.goto(origin);
  await press("Play solo");
  await press("Start game", "button");
  const planning = page.getByText("Start planning", { exact: true });
  await planning.waitFor();
  assert(await planning.evaluate((button) => {
    const b = button.getBoundingClientRect();
    const panel = button.closest("#briefing")!.getBoundingClientRect();
    return b.top >= panel.top && b.bottom <= Math.min(innerHeight, panel.bottom);
  }), "Start planning is visible without scrolling");
  await press("Start planning");
}

const select = async (page: Page, query: string) => {
  await page.locator(query).first().dispatchEvent("click");
  await page.waitForTimeout(250);
};

try {
  // Desktop: frames are square, and the range key and flight deck share
  // both edges for a carrier and for a port.
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.setDefaultTimeout(6000);
    await start(page, false);
    await select(page, '.unit.blue[data-name^="Carrier"]');
    const radii = await page.evaluate(() =>
      [".hud-panel", "#unitWindow", "#hangar", "#rangeKey"].flatMap((q) =>
        [...document.querySelectorAll(q)]
          .filter((e) => e.getBoundingClientRect().width)
          .map((e) => q + " " + getComputedStyle(e).borderTopLeftRadius),
      ),
    );
    assert.deepEqual(radii.filter((r) => !r.endsWith(" 0px")), [], "rounded HUD frames");
    for (const query of ['.unit.blue[data-name^="Carrier"]', ".city.blue"]) {
      await select(page, query);
      const [key, deck] = await page.evaluate(() =>
        ["#rangeKey", "#hangar"].map((q) => {
          const r = document.querySelector(q)!.getBoundingClientRect();
          return [Math.round(r.left), Math.round(r.right)];
        }),
      );
      assert.deepEqual(deck, key, query + ": flight deck and range key edges differ");
      const heading = await page.locator("#hangar .baseHeading").evaluate((h) => {
        const name = h.querySelector(".baseName")!;
        return [getComputedStyle(h).fontFamily, getComputedStyle(name).fontFamily, h.textContent];
      });
      assert.equal(heading[1], heading[0], "base name drops out of the heading's face");
      assert.match(heading[2] ?? "", / · /);
    }
    await page.close();
  }

  // Phones: the Planes view names the deck once, and the turn plate's
  // headline is never clipped, at 320, 390 and 430 wide.
  for (const width of [320, 390, 430]) {
    const context = await browser.newContext({
      viewport: { width, height: width * 2 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    await start(page, true);
    for (const query of [
      '.unit.blue[data-name^="Mobile AA"]',
      '.unit.blue[data-name^="Destroyer"]',
      ".city.blue",
      '.unit.blue[data-name^="Carrier"]',
    ]) {
      await select(page, query);
      if (query === ".city.blue") {
        const list = page.locator(".productionItems");
        const overflow = await list.evaluate(el => el.scrollWidth > el.clientWidth + 1);
        if (overflow) {
          await page.locator(".productionItems[data-scroll-right]:not([data-scroll-left])").waitFor();
          await list.evaluate(el => { el.scrollLeft = el.scrollWidth; });
          await page.locator(".productionItems[data-scroll-left]:not([data-scroll-right])").waitFor();
        }
      }
      const clipped = await page.locator("#go").evaluate((go) =>
        [...go.querySelectorAll<HTMLElement>(".goMain, .goKicker")]
          .filter((s) => s.scrollWidth > s.clientWidth + 1)
          .map((s) => s.textContent),
      );
      assert.deepEqual(clipped, [], width + "px " + query + ": turn plate clipped");
      const rail = await page.locator("#actionBar").evaluate((bar) => bar.scrollWidth - bar.clientWidth);
      assert.ok(rail <= 1, width + "px " + query + ": quick orders run " + rail + "px off the sheet");
    }
    await page.locator("#planesButton").tap();
    await page.locator("#hangar .baseHeading").waitFor();
    assert.equal(
      (await page.locator("#hangar .baseHeading").innerText()).trim().toLowerCase(),
      "flight deck",
      width + "px: deck heading repeats the carrier's name",
    );
    await context.close();
  }
  console.log("HUD frames square, map info aligned, deck heading and turn plate fit");
} finally {
  await browser.close();
}
